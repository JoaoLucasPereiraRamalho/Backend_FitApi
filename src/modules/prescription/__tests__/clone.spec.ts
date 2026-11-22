import { ActivateMesocycleUseCase } from '../application/activate-mesocycle.use-case.js';
import { CloneMesocycleUseCase } from '../application/clone-mesocycle.use-case.js';
import { CreateMesocycleUseCase } from '../application/create-mesocycle.use-case.js';
import type { OutboxWriter } from '../../../platform/outbox/index.js';
import {
  ARCHIVED_EXERCISE,
  BASE_EXERCISE,
  input,
  loneStudent,
  OWN_EXERCISE,
  otherTrainer,
  prescriptionWorld,
  student,
  trainer,
} from './use-case-setup.js';

const SECOND_STUDENT = '00000000-0000-7000-8000-000000000005';

function setup() {
  const world = prescriptionWorld();
  world.links.set(SECOND_STUDENT, trainer.id);
  const { uow, mesocycles, access, views, clock, ids, exercises } = world;
  const outbox = { append: () => Promise.resolve('ev') } as unknown as OutboxWriter;
  return {
    ...world,
    create: new CreateMesocycleUseCase(uow, mesocycles, access, views, clock, ids),
    activate: new ActivateMesocycleUseCase(
      uow,
      mesocycles,
      access,
      views,
      outbox,
      {
        timezoneOf: () => Promise.resolve('America/Sao_Paulo'),
      },
      clock,
    ),
    clone: new CloneMesocycleUseCase(uow, mesocycles, access, exercises, views, clock, ids),
  };
}

describe('clonar ficha', () => {
  it('mesmo aluno: rascunho novo com ids novos e referência de origem; a ativa não muda', async () => {
    const { create, activate, clone, mesocycles } = setup();
    const source = await activate.execute(
      trainer,
      (await create.execute(trainer, { ...input(), studentId: student.id })).id,
    );

    const copy = await clone.execute(trainer, source.id, {});

    expect(copy).toMatchObject({
      status: 'DRAFT',
      studentId: student.id,
      clonedFromId: source.id,
      name: source.name,
    });
    expect(copy.id).not.toBe(source.id);
    const sourceIds = source.sessions.flatMap((s) => [
      s.prescribedSessionId,
      ...s.items.map((i) => i.prescribedItemId),
    ]);
    const copyIds = copy.sessions.flatMap((s) => [
      s.prescribedSessionId,
      ...s.items.map((i) => i.prescribedItemId),
    ]);
    expect(copyIds.some((id) => sourceIds.includes(id))).toBe(false);
    expect(copy.sessions.map((s) => s.items.map((i) => i.exerciseId))).toEqual(
      source.sessions.map((s) => s.items.map((i) => i.exerciseId)),
    );
    expect(mesocycles.rows.get(source.id)?.status).toBe('ACTIVE');
    expect(copy.removedItems).toEqual([]);
  });

  it('para outro aluno do treinador, com nome novo', async () => {
    const { create, clone } = setup();
    const source = await create.execute(trainer, { ...input(), studentId: student.id });

    await expect(
      clone.execute(trainer, source.id, { studentId: SECOND_STUDENT, name: 'Para o Bruno' }),
    ).resolves.toMatchObject({
      studentId: SECOND_STUDENT,
      ownerId: trainer.id,
      name: 'Para o Bruno',
      clonedFromId: source.id,
    });
  });

  it('aluno de outro treinador ou ficha de outro dono: 404', async () => {
    const { create, clone } = setup();
    const source = await create.execute(trainer, { ...input(), studentId: student.id });

    await expect(
      clone.execute(trainer, source.id, { studentId: loneStudent.id }),
    ).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(clone.execute(otherTrainer, source.id, {})).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  it('exercício que não pode mais ser usado sai da cópia e é informado', async () => {
    const { create, clone, mesocycles } = setup();
    const source = await create.execute(trainer, {
      ...input([{ name: 'Treino A', exerciseIds: [BASE_EXERCISE, OWN_EXERCISE] }]),
      studentId: student.id,
    });
    // O exercício foi arquivado na biblioteca depois de a ficha ser montada.
    const row = mesocycles.rows.get(source.id)!;
    row.sessions[0]!.items[1]!.exerciseId = ARCHIVED_EXERCISE;

    const copy = await clone.execute(trainer, source.id, {});

    expect(copy.sessions[0]?.items.map((i) => [i.exerciseId, i.order])).toEqual([
      [BASE_EXERCISE, 1],
    ]);
    expect(copy.removedItems).toEqual([
      { sessionName: 'Treino A', exerciseId: ARCHIVED_EXERCISE, exerciseName: 'Antigo' },
    ]);
  });
});
