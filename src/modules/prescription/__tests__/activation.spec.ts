import type { TransactionContext } from '../../../platform/database/index.js';
import type { DomainEvent, OutboxWriter } from '../../../platform/outbox/index.js';
import { ActivateMesocycleUseCase } from '../application/activate-mesocycle.use-case.js';
import { ArchiveMesocycleUseCase } from '../application/archive-mesocycle.use-case.js';
import { CreateMesocycleUseCase } from '../application/create-mesocycle.use-case.js';
import { MESOCYCLE_ACTIVATED } from '../domain/events.js';
import {
  BASE_EXERCISE,
  input,
  otherTrainer,
  prescriptionWorld,
  student,
  trainer,
} from './use-case-setup.js';

function setup() {
  const world = prescriptionWorld();
  const { uow, mesocycles, access, views, clock, ids } = world;
  const events: DomainEvent[] = [];
  const outbox = {
    append: (_tx: TransactionContext, event: DomainEvent) =>
      Promise.resolve(void events.push(event)),
  } as unknown as OutboxWriter;
  const calendar = { timezoneOf: () => Promise.resolve('America/Sao_Paulo') };
  return {
    ...world,
    events,
    create: new CreateMesocycleUseCase(uow, mesocycles, access, views, clock, ids),
    activate: new ActivateMesocycleUseCase(uow, mesocycles, access, views, outbox, calendar, clock),
    archive: new ArchiveMesocycleUseCase(uow, mesocycles, access, views, clock),
  };
}

const forStudent = () => ({ ...input(), startsOn: null, endsOn: null, studentId: student.id });

describe('ativar e arquivar', () => {
  it('ativa com início em hoje no fuso do aluno e grava MesocycleActivated', async () => {
    const { create, activate, events } = setup();
    const draft = await create.execute(trainer, forStudent());

    const active = await activate.execute(trainer, draft.id);

    // 12:00 UTC de 21/11 é 09:00 em São Paulo: mesmo dia local.
    expect(active).toMatchObject({ status: 'ACTIVE', startsOn: '2026-11-21' });
    expect(events).toEqual([
      {
        type: MESOCYCLE_ACTIVATED,
        payload: {
          mesocycleId: draft.id,
          studentId: student.id,
          ownerId: trainer.id,
          archivedMesocycleId: null,
        },
      },
    ]);
  });

  it('ativar outra arquiva a anterior na mesma operação; sempre um ativo por aluno', async () => {
    const { create, activate, mesocycles, events } = setup();
    const first = await activate.execute(trainer, (await create.execute(trainer, forStudent())).id);
    const second = await create.execute(trainer, forStudent());

    await activate.execute(trainer, second.id);

    expect(mesocycles.rows.get(first.id)?.status).toBe('ARCHIVED');
    expect(mesocycles.rows.get(second.id)?.status).toBe('ACTIVE');
    expect([...mesocycles.rows.values()].filter((row) => row.status === 'ACTIVE')).toHaveLength(1);
    expect(events[1]?.payload).toMatchObject({
      mesocycleId: second.id,
      archivedMesocycleId: first.id,
    });
  });

  it('ativar de novo é idempotente: nada muda e não sai outro evento', async () => {
    const { create, activate, events } = setup();
    const draft = await create.execute(trainer, forStudent());
    await activate.execute(trainer, draft.id);

    await expect(activate.execute(trainer, draft.id)).resolves.toMatchObject({ status: 'ACTIVE' });
    expect(events).toHaveLength(1);
  });

  it('ficha incompleta não ativa (422) e a ativa anterior continua', async () => {
    const { create, activate, mesocycles } = setup();
    const current = await activate.execute(
      trainer,
      (await create.execute(trainer, forStudent())).id,
    );
    const incomplete = await create.execute(trainer, {
      ...input([{ name: 'A', exerciseIds: [] }]),
      studentId: student.id,
    });

    await expect(activate.execute(trainer, incomplete.id)).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
    });
    expect(mesocycles.rows.get(current.id)?.status).toBe('ACTIVE');
  });

  it('arquiva a ativa (o aluno fica sem treino); rascunho não arquiva; outro treinador é 404', async () => {
    const { create, activate, archive } = setup();
    const draft = await create.execute(trainer, {
      ...input([{ name: 'A', exerciseIds: [BASE_EXERCISE] }]),
      studentId: student.id,
    });

    await expect(archive.execute(trainer, draft.id)).rejects.toMatchObject({
      code: 'MESOCYCLE_INVALID_TRANSITION',
    });
    await activate.execute(trainer, draft.id);
    await expect(archive.execute(otherTrainer, draft.id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(archive.execute(trainer, draft.id)).resolves.toMatchObject({ status: 'ARCHIVED' });
    await expect(archive.execute(trainer, draft.id)).resolves.toMatchObject({ status: 'ARCHIVED' });
  });
});
