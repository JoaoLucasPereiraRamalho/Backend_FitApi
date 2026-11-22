import type { OutboxWriter } from '../../../platform/outbox/index.js';
import { ActivateMesocycleUseCase } from '../application/activate-mesocycle.use-case.js';
import { CloneMesocycleUseCase } from '../application/clone-mesocycle.use-case.js';
import { CreateMesocycleUseCase } from '../application/create-mesocycle.use-case.js';
import { ListVersionsQuery } from '../application/list-versions.query.js';
import { UpdateMesocycleUseCase } from '../application/update-mesocycle.use-case.js';
import { lineageOf } from '../domain/lineage.js';
import { input, otherTrainer, prescriptionWorld, student, trainer } from './use-case-setup.js';

const SECOND_STUDENT = '00000000-0000-7000-8000-000000000005';

function setup() {
  const world = prescriptionWorld();
  world.links.set(SECOND_STUDENT, trainer.id);
  const { uow, mesocycles, access, views, clock, ids, exercises } = world;
  const outbox = { append: () => Promise.resolve('ev') } as unknown as OutboxWriter;
  const calendar = { timezoneOf: () => Promise.resolve('America/Sao_Paulo') };
  return {
    ...world,
    create: new CreateMesocycleUseCase(uow, mesocycles, access, views, clock, ids),
    update: new UpdateMesocycleUseCase(uow, mesocycles, access, views, clock, ids),
    activate: new ActivateMesocycleUseCase(uow, mesocycles, access, views, outbox, calendar, clock),
    clone: new CloneMesocycleUseCase(uow, mesocycles, access, exercises, views, clock, ids),
    versions: new ListVersionsQuery(uow, mesocycles, access),
  };
}

describe('versionar ficha ativa', () => {
  it('editar a ativa é recusado e aponta a nova versão; a nova versão ativa arquiva a anterior sem mexer nela', async () => {
    const { create, update, activate, clone, mesocycles } = setup();
    const v1 = await activate.execute(
      trainer,
      (await create.execute(trainer, { ...input(), studentId: student.id })).id,
    );
    const executedSessionIds = v1.sessions.map((s) => s.prescribedSessionId);

    await expect(
      update.execute(trainer, v1.id, { ...input(), version: v1.version }),
    ).rejects.toMatchObject({
      code: 'MESOCYCLE_NOT_EDITABLE',
      details: [expect.objectContaining({ newVersion: 'POST /mesocycles/{id}/clone' })],
    });

    const v2 = await clone.execute(trainer, v1.id, {});
    await update.execute(trainer, v2.id, {
      ...input([
        { name: 'Full body', exerciseIds: v1.sessions[0]!.items.map((i) => i.exerciseId) },
      ]),
      version: 1,
    });
    await activate.execute(trainer, v2.id);

    const archived = mesocycles.rows.get(v1.id)!;
    expect(archived.status).toBe('ARCHIVED');
    // As sessões que o aluno executou na v1 continuam existindo, com os mesmos ids.
    expect(archived.sessions.map((s) => s.id)).toEqual(executedSessionIds);
    expect(mesocycles.rows.get(v2.id)?.sessions.map((s) => s.name)).toEqual(['Full body']);
  });

  it('lista as versões da primeira à mais nova; clone para outro aluno não entra', async () => {
    const { create, activate, clone, versions } = setup();
    const v1 = await activate.execute(
      trainer,
      (await create.execute(trainer, { ...input(), studentId: student.id })).id,
    );
    const v2 = await clone.execute(trainer, v1.id, { name: 'Versão 2' });
    await clone.execute(trainer, v1.id, { studentId: SECOND_STUDENT });
    const v3 = await clone.execute(trainer, v2.id, { name: 'Versão 3' });

    const list = await versions.execute(trainer, v2.id);

    expect(list.map((v) => [v.versionNumber, v.id, v.isCurrent])).toEqual([
      [1, v1.id, false],
      [2, v2.id, true],
      [3, v3.id, false],
    ]);
    await expect(versions.execute(student, v1.id)).resolves.toHaveLength(3);
    await expect(versions.execute(otherTrainer, v1.id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });
});

describe('linhagem', () => {
  const node = (id: string, clonedFromId: string | null, studentId = 's1', day = 1) => ({
    id,
    clonedFromId,
    studentId,
    createdAt: new Date(`2026-11-${String(day).padStart(2, '0')}T12:00:00Z`),
  });

  it('acha anteriores e posteriores do mesmo aluno, em ordem de criação', () => {
    const nodes = [
      node('a', null, 's1', 1),
      node('b', 'a', 's1', 2),
      node('c', 'b', 's1', 3),
      node('d', 'a', 's2', 4),
      node('e', null, 's1', 5),
    ];

    expect(lineageOf('c', nodes).map((n) => n.id)).toEqual(['a', 'b', 'c']);
    expect(lineageOf('a', nodes).map((n) => n.id)).toEqual(['a', 'b', 'c']);
    expect(lineageOf('e', nodes).map((n) => n.id)).toEqual(['e']);
    expect(lineageOf('x', nodes)).toEqual([]);
  });
});
