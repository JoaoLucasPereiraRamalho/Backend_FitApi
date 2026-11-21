import type { TransactionContext, UnitOfWork } from '../../../platform/database/index.js';
import type { AuthenticatedUser } from '../../../shared-kernel/auth/index.js';
import type { FileQueries, SignedMedia } from '../../files/index.js';
import { ExercisesService } from '../exercises.service.js';
import { exercise, InMemoryLibrary } from './in-memory-library.js';

const DELETED_AT = new Date('2026-11-01T00:00:00Z');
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
  const media = new Map<string, SignedMedia>();
  const uow = {
    run: <T>(work: (tx: TransactionContext) => Promise<T>) => work({} as TransactionContext),
  } as unknown as UnitOfWork;
  const files = {
    signedMedia: (ids: string[]) =>
      Promise.resolve(new Map([...media].filter(([id]) => ids.includes(id)))),
  } as unknown as FileQueries;
  const service = new ExercisesService(uow, db.exercisesRepository, files, {
    activeTrainerOf: (studentId) => Promise.resolve(trainerOf.get(studentId) ?? null),
  });
  return { db, service, trainerOf, media };
}

const page = { limit: 20, scope: 'ALL' } as const;
const names = (items: { name: string }[]) => items.map((item) => item.name);

describe('ExercisesService.list', () => {
  it('mostra os base e os próprios, nunca os de outro treinador nem os excluídos', async () => {
    const { db, service } = setup();
    db.exercises = [
      exercise('Supino reto'),
      exercise('Crucifixo do João', { ownerId: trainer.id }),
      exercise('Remada da Ana', { ownerId: otherTrainer.id }),
      exercise('Antigo', { ownerId: trainer.id, deletedAt: DELETED_AT }),
    ];

    const all = await service.list(trainer, page);

    expect(names(all.data)).toEqual(['Crucifixo do João', 'Supino reto']);
    expect(all.data.map((item) => item.scope)).toEqual(['CUSTOM', 'BASE']);
    expect(names((await service.list(otherTrainer, page)).data)).toEqual([
      'Remada da Ana',
      'Supino reto',
    ]);
  });

  it('filtra por escopo, busca (sem diferenciar maiúsculas), grupamento e equipamento', async () => {
    const { db, service } = setup();
    db.exercises = [
      exercise('Supino reto', { equipmentKey: 'BARBELL' }),
      exercise('Supino com halteres', { equipmentKey: 'DUMBBELL' }),
      exercise('Agachamento', { muscleGroupKey: 'LEGS' }),
      exercise('Supino do João', { ownerId: trainer.id, equipmentKey: 'MACHINE' }),
    ];

    expect(names((await service.list(trainer, { ...page, scope: 'BASE' })).data)).toEqual([
      'Agachamento',
      'Supino com halteres',
      'Supino reto',
    ]);
    expect(names((await service.list(trainer, { ...page, scope: 'CUSTOM' })).data)).toEqual([
      'Supino do João',
    ]);
    expect(names((await service.list(trainer, { ...page, search: 'SUPINO' })).data)).toHaveLength(
      3,
    );
    expect(names((await service.list(trainer, { ...page, muscleGroup: 'LEGS' })).data)).toEqual([
      'Agachamento',
    ]);
    expect(
      names(
        (await service.list(trainer, { ...page, search: 'supino', equipment: 'DUMBBELL' })).data,
      ),
    ).toEqual(['Supino com halteres']);
  });

  it('pagina por cursor sem repetir nem pular', async () => {
    const { db, service } = setup();
    db.exercises = ['E', 'A', 'D', 'B', 'C'].map((name) => exercise(name));

    const first = await service.list(trainer, { ...page, limit: 2 });
    const second = await service.list(trainer, {
      ...page,
      limit: 2,
      cursor: first.page.nextCursor ?? undefined,
    });
    const third = await service.list(trainer, {
      ...page,
      limit: 2,
      cursor: second.page.nextCursor ?? undefined,
    });

    expect([...names(first.data), ...names(second.data), ...names(third.data)]).toEqual([
      'A',
      'B',
      'C',
      'D',
      'E',
    ]);
    expect(third.page).toMatchObject({ hasMore: false, nextCursor: null });
  });

  it('assina a mídia enviada; imagem também vira miniatura', async () => {
    const { db, service, media } = setup();
    db.exercises = [exercise('Supino reto', { mediaFileId: 'f1', videoUrl: 'https://youtu.be/x' })];
    media.set('f1', { url: 'https://armazenamento.teste/f1', contentType: 'image/png' });

    const [item] = (await service.list(trainer, page)).data;

    expect(item).toMatchObject({
      mediaUrl: 'https://armazenamento.teste/f1',
      thumbnailUrl: 'https://armazenamento.teste/f1',
      mediaType: 'image/png',
      videoUrl: 'https://youtu.be/x',
      inUse: false,
    });
  });
});

describe('ExercisesService.detail', () => {
  it('traz instruções, badge e as alternativas da base e as aprovadas pelo treinador', async () => {
    const { db, service } = setup();
    const bench = exercise('Supino reto', { badgeKey: 'BENCH_PRESS' });
    const dumbbell = exercise('Supino com halteres');
    const machine = exercise('Supino máquina');
    const foreign = exercise('Supino da Ana', { ownerId: otherTrainer.id });
    db.exercises = [bench, dumbbell, machine, foreign];
    db.addAlternative(bench.id, dumbbell.id);
    db.addAlternative(bench.id, machine.id, trainer.id);
    db.addAlternative(bench.id, foreign.id, otherTrainer.id);

    const detail = await service.detail(trainer, bench.id);

    expect(detail).toMatchObject({ name: 'Supino reto', badgeKey: 'BENCH_PRESS', scope: 'BASE' });
    expect(names(detail.alternatives)).toEqual(['Supino com halteres', 'Supino máquina']);
    expect(names((await service.detail(otherTrainer, bench.id)).alternatives)).toEqual([
      'Supino com halteres',
      'Supino da Ana',
    ]);
  });

  it('personalizado: o dono e os alunos dele veem; outros recebem 404', async () => {
    const { db, service, trainerOf } = setup();
    const custom = exercise('Crucifixo do João', { ownerId: trainer.id });
    db.exercises = [custom];

    await expect(service.detail(trainer, custom.id)).resolves.toMatchObject({ scope: 'CUSTOM' });
    await expect(service.detail(otherTrainer, custom.id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(service.detail(student, custom.id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    trainerOf.set(student.id, trainer.id);
    await expect(service.detail(student, custom.id)).resolves.toMatchObject({
      name: 'Crucifixo do João',
    });
  });

  it('excluído ou inexistente é 404', async () => {
    const { db, service } = setup();
    const removed = exercise('Antigo', { deletedAt: DELETED_AT });
    db.exercises = [removed];

    await expect(service.detail(trainer, removed.id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});
