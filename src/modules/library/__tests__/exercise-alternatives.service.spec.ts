import { FixedClock, SequentialIdGenerator } from '../../../platform/clock-and-ids/index.js';
import type { TransactionContext, UnitOfWork } from '../../../platform/database/index.js';
import type { AuthenticatedUser } from '../../../shared-kernel/auth/index.js';
import type { FileQueries } from '../../files/index.js';
import { ExerciseAlternativesService } from '../exercise-alternatives.service.js';
import { ExercisesService } from '../exercises.service.js';
import { exercise, InMemoryLibrary } from './in-memory-library.js';

const trainer: AuthenticatedUser = {
  id: '00000000-0000-7000-8000-00000000000a',
  role: 'TRAINER',
  sessionId: 's1',
};
const otherTrainer: AuthenticatedUser = { ...trainer, id: '00000000-0000-7000-8000-00000000000b' };

function setup() {
  const db = new InMemoryLibrary();
  const uow = {
    run: <T>(work: (tx: TransactionContext) => Promise<T>) => work({} as TransactionContext),
  } as unknown as UnitOfWork;
  const files = { signedMedia: () => Promise.resolve(new Map()) } as unknown as FileQueries;
  const reads = new ExercisesService(uow, db.exercisesRepository, files, {
    activeTrainerOf: () => Promise.resolve(null),
  });
  const service = new ExerciseAlternativesService(
    uow,
    db.exercisesRepository,
    reads,
    new FixedClock(new Date('2026-11-21T12:00:00Z')),
    new SequentialIdGenerator(
      Array.from(
        { length: 20 },
        (_, i) => `00000000-0000-7000-8000-${String(i).padStart(12, '0')}`,
      ),
    ),
  );
  const bench = exercise('Supino reto');
  const dumbbell = exercise('Supino com halteres');
  const machine = exercise('Supino máquina');
  const own = exercise('Supino do João', { ownerId: trainer.id });
  const foreign = exercise('Supino da Ana', { ownerId: otherTrainer.id });
  db.exercises = [bench, dumbbell, machine, own, foreign];
  db.addAlternative(bench.id, dumbbell.id);
  return { db, service, bench, dumbbell, machine, own, foreign };
}

const names = (items: { name: string }[]) => items.map((item) => item.name);

describe('ExerciseAlternativesService', () => {
  it('define a lista do treinador na ordem enviada, mantendo as da base', async () => {
    const { service, bench, machine, own } = setup();

    const mine = await service.replace(trainer, bench.id, [own.id, machine.id]);

    expect(names(mine)).toEqual(['Supino do João', 'Supino máquina']);
    expect(names(await service.list(trainer, bench.id))).toEqual([
      'Supino com halteres',
      'Supino do João',
      'Supino máquina',
    ]);
    expect(names(await service.list(otherTrainer, bench.id))).toEqual(['Supino com halteres']);
  });

  it('trocar de novo substitui; lista vazia remove as do treinador', async () => {
    const { service, bench, machine, own } = setup();
    await service.replace(trainer, bench.id, [own.id, machine.id]);

    expect(names(await service.replace(trainer, bench.id, [machine.id]))).toEqual([
      'Supino máquina',
    ]);
    expect(await service.replace(trainer, bench.id, [])).toEqual([]);
  });

  it('o exercício não pode ser alternativa de si mesmo', async () => {
    const { service, bench } = setup();

    await expect(service.replace(trainer, bench.id, [bench.id])).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
      details: [expect.objectContaining({ field: 'exerciseIds', rule: 'self' })],
    });
  });

  it('só aceita exercícios visíveis ao treinador; o de outro dono é 422 no item', async () => {
    const { service, bench, machine, foreign } = setup();

    await expect(
      service.replace(trainer, bench.id, [machine.id, foreign.id]),
    ).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
      details: [expect.objectContaining({ field: 'exerciseIds[1]', rule: 'visible' })],
    });
  });

  it('exercício alvo de outro treinador é 404', async () => {
    const { service, foreign, machine } = setup();

    await expect(service.replace(trainer, foreign.id, [machine.id])).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });
});
