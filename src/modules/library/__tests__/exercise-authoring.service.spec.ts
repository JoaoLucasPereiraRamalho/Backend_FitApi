import { FixedClock, SequentialIdGenerator } from '../../../platform/clock-and-ids/index.js';
import type { TransactionContext, UnitOfWork } from '../../../platform/database/index.js';
import type { AuthenticatedUser } from '../../../shared-kernel/auth/index.js';
import type { FileQueries } from '../../files/index.js';
import { ExerciseAuthoringService } from '../exercise-authoring.service.js';
import type { ActiveExerciseUsage } from '../library.ports.js';
import { exercise, InMemoryLibrary } from './in-memory-library.js';

const NOW = new Date('2026-11-21T12:00:00Z');
const trainer: AuthenticatedUser = {
  id: '00000000-0000-7000-8000-00000000000a',
  role: 'TRAINER',
  sessionId: 's1',
};
const otherTrainer: AuthenticatedUser = { ...trainer, id: '00000000-0000-7000-8000-00000000000b' };
const student: AuthenticatedUser = {
  ...trainer,
  id: '00000000-0000-7000-8000-00000000000c',
  role: 'STUDENT',
};

function setup() {
  const db = new InMemoryLibrary();
  const trainerOf = new Map<string, string>();
  const readyMedia = new Set<string>();
  const usages: ActiveExerciseUsage[] = [];
  const uow = {
    run: <T>(work: (tx: TransactionContext) => Promise<T>) => work({} as TransactionContext),
  } as unknown as UnitOfWork;
  const files = {
    isUsableExerciseMedia: (fileId: string, ownerId: string) =>
      Promise.resolve(readyMedia.has(`${ownerId}:${fileId}`)),
    signedMedia: (ids: string[]) =>
      Promise.resolve(
        new Map(
          ids.map((id) => [id, { url: `https://arquivos.teste/${id}`, contentType: 'video/mp4' }]),
        ),
      ),
  } as unknown as FileQueries;
  const service = new ExerciseAuthoringService(
    uow,
    db.exercisesRepository,
    db.catalogRepository,
    files,
    { activeTrainerOf: (id) => Promise.resolve(trainerOf.get(id) ?? null) },
    { activeUsages: () => Promise.resolve(usages) },
    new FixedClock(NOW),
    new SequentialIdGenerator(
      Array.from({ length: 10 }, (_, i) => `00000000-0000-7000-8000-0000000000e${i}`),
    ),
  );
  return { db, service, trainerOf, readyMedia, usages };
}

const input = {
  name: 'Remada no TRX',
  muscleGroupKey: 'BACK',
  equipmentKey: 'MACHINE',
  instructions: ['Segure as alças.', 'Puxe o peito até as mãos.'],
};

describe('ExerciseAuthoringService', () => {
  it('cria personalizado do treinador, sem badgeKey, com a mídia confirmada', async () => {
    const { service, db, readyMedia } = setup();
    readyMedia.add(`${trainer.id}:f1`);

    const created = await service.create(trainer, { ...input, mediaFileId: 'f1' });

    expect(created).toMatchObject({
      name: 'Remada no TRX',
      scope: 'CUSTOM',
      badgeKey: null,
      mediaUrl: 'https://arquivos.teste/f1',
      muscleGroup: { key: 'BACK', label: 'Costas' },
    });
    expect(db.exercises[0]).toMatchObject({ ownerId: trainer.id, createdAt: NOW });
  });

  it('recusa mídia que não foi confirmada ou é de outro usuário (422)', async () => {
    const { service, readyMedia } = setup();
    readyMedia.add(`${otherTrainer.id}:f1`);

    await expect(service.create(trainer, { ...input, mediaFileId: 'f1' })).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
      details: [expect.objectContaining({ field: 'mediaFileId' })],
    });
  });

  it('recusa grupamento ou equipamento fora do catálogo (422 por campo)', async () => {
    const { service } = setup();

    await expect(
      service.create(trainer, { ...input, muscleGroupKey: 'NECK', equipmentKey: 'ROPE' }),
    ).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
      details: [
        expect.objectContaining({ field: 'muscleGroupKey' }),
        expect.objectContaining({ field: 'equipmentKey' }),
      ],
    });
  });

  it('nome repetido na biblioteca do mesmo dono é 409; de outro dono pode', async () => {
    const { service } = setup();
    await service.create(trainer, input);

    await expect(
      service.create(trainer, { ...input, name: 'remada no trx' }),
    ).rejects.toMatchObject({ code: 'EXERCISE_NAME_TAKEN' });
    await expect(service.create(otherTrainer, input)).resolves.toBeDefined();
  });

  it('aluno autônomo cria; aluno com treinador não (403)', async () => {
    const { service, trainerOf } = setup();

    await expect(service.create(student, input)).resolves.toMatchObject({ scope: 'CUSTOM' });
    trainerOf.set(student.id, trainer.id);
    await expect(service.create(student, { ...input, name: 'Outro' })).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
  });

  it('edita só o próprio: base é somente leitura (403) e de outro dono é 404', async () => {
    const { service, db } = setup();
    const base = exercise('Supino reto', { badgeKey: 'BENCH_PRESS' });
    const own = exercise('Meu supino', { ownerId: trainer.id });
    db.exercises = [base, own];

    await expect(
      service.update(trainer, own.id, { name: 'Supino do João' }),
    ).resolves.toMatchObject({
      name: 'Supino do João',
    });
    await expect(service.update(trainer, base.id, { name: 'X' })).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    await expect(service.update(otherTrainer, own.id, { name: 'X' })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  it('arquiva (exclusão lógica); some da listagem e o detalhe vira 404', async () => {
    const { service, db } = setup();
    const own = exercise('Meu supino', { ownerId: trainer.id });
    db.exercises = [own];

    await service.archive(trainer, own.id);

    expect(db.exercises[0]?.deletedAt).toEqual(NOW);
    await expect(service.archive(trainer, own.id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('em ficha ativa não arquiva: 409 com as fichas', async () => {
    const { service, db, usages } = setup();
    const own = exercise('Meu supino', { ownerId: trainer.id });
    db.exercises = [own];
    usages.push({
      mesocycleId: 'm1',
      mesocycleName: 'Hipertrofia 8 semanas',
      studentName: 'Carlos',
    });

    await expect(service.archive(trainer, own.id)).rejects.toMatchObject({
      code: 'EXERCISE_IN_USE',
      details: [
        { mesocycleId: 'm1', mesocycleName: 'Hipertrofia 8 semanas', studentName: 'Carlos' },
      ],
    });
    expect(db.exercises[0]?.deletedAt).toBeNull();
  });
});
