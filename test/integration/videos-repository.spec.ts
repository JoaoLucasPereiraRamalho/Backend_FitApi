import 'dotenv/config';
import type { AthleteVideo } from '../../src/generated/prisma/client.js';
import { FixedClock, UuidV7Generator } from '../../src/platform/clock-and-ids/index.js';
import { loadConfig } from '../../src/platform/config/index.js';
import { PrismaService, type TransactionContext } from '../../src/platform/database/index.js';
import { VideosRepository } from '../../src/modules/videos/videos.repository.js';

const NOW = new Date('2026-12-06T12:00:00Z');

describe('vídeos na tabela particionada (PostgreSQL)', () => {
  let prisma: PrismaService;
  let tx: TransactionContext;
  const repository = new VideosRepository();
  const users: string[] = [];
  let student: string;
  let trainer: string;
  let exerciseId: string;

  const idAt = (at: Date) => new UuidV7Generator(new FixedClock(at)).next();

  const createUser = async (role: 'TRAINER' | 'STUDENT') => {
    const id = idAt(NOW);
    users.push(id);
    await prisma.user.create({
      data: {
        id,
        name: `Vídeo ${role}`,
        email: `${id}@teste.local`,
        role,
        timezone: 'America/Sao_Paulo',
        createdAt: NOW,
        updatedAt: NOW,
      },
    });
    return id;
  };

  const create = (at: string, extra: Partial<AthleteVideo> = {}) => {
    const createdAt = new Date(at);
    const id = idAt(createdAt);
    return repository.create(tx, {
      id,
      createdAt,
      studentId: student,
      trainerId: trainer,
      exerciseId,
      note: null,
      contentType: 'video/mp4',
      sizeBytes: 1000,
      durationSeconds: 30,
      storageKey: `videos/test/${id}.mp4`,
      multipartUpload: 'envio',
      ...extra,
    });
  };

  const partitionOf = async (id: string) =>
    (
      await prisma.$queryRaw<{ partition: string }[]>`
        SELECT tableoid::regclass::text AS partition FROM athlete_videos WHERE id = ${id}::uuid`
    )[0]?.partition;

  beforeAll(async () => {
    prisma = new PrismaService(loadConfig(process.env));
    await prisma.onModuleInit();
    tx = prisma;
    student = await createUser('STUDENT');
    trainer = await createUser('TRAINER');
    exerciseId = idAt(NOW);
    await prisma.exercise.create({
      data: {
        id: exerciseId,
        name: `Agachamento ${exerciseId}`,
        muscleGroupKey: 'LEGS',
        equipmentKey: 'BARBELL',
        ownerId: trainer,
        instructions: [],
        createdAt: NOW,
        updatedAt: NOW,
      },
    });
    await repository.ensurePartitions(tx, new Date('2026-12-01T00:00:00Z'), 2);
  });

  afterAll(async () => {
    await prisma.athleteVideo.deleteMany({ where: { studentId: student } });
    await prisma.exercise.deleteMany({ where: { id: exerciseId } });
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await prisma.onModuleDestroy();
  });

  it('cada vídeo cai na partição do mês; fora das criadas, na DEFAULT', async () => {
    const december = await create('2026-12-06T12:00:00Z');
    const january = await create('2027-01-10T08:00:00Z');
    const far = await create('2031-05-01T00:00:00Z');

    expect(await partitionOf(december.id)).toBe('athlete_videos_2026_12');
    expect(await partitionOf(january.id)).toBe('athlete_videos_2027_01');
    expect(await partitionOf(far.id)).toBe('athlete_videos_default');
    await repository.delete(tx, far);
  });

  it('busca por id, fecha o envio e revisa pela chave composta', async () => {
    const video = await create('2026-12-31T23:30:00Z');

    const found = await repository.findById(tx, video.id);
    expect(found?.createdAt.toISOString()).toBe('2026-12-31T23:30:00.000Z');

    const submitted = await repository.markSubmitted(tx, found!, 900, NOW);
    expect(submitted).toMatchObject({
      status: 'PENDING_REVIEW',
      multipartUpload: null,
      sizeBytes: 900,
    });
    const reviewed = await repository.markReviewed(tx, submitted, 'Desça mais.', NOW);
    expect(reviewed).toMatchObject({ status: 'REVIEWED', feedback: 'Desça mais.' });

    await repository.delete(tx, reviewed);
    expect(await repository.findById(tx, video.id)).toBeNull();
  });

  it('lista por cursor entre partições e filtra pelo mês', async () => {
    const all = await repository.list(tx, { studentId: student, limit: 10 });
    expect(all.map((video) => video.createdAt.toISOString())).toEqual([
      '2027-01-10T08:00:00.000Z',
      '2026-12-06T12:00:00.000Z',
    ]);

    const page = await repository.list(tx, {
      studentId: student,
      after: { createdAt: all[0]!.createdAt, id: all[0]!.id },
      limit: 10,
    });
    expect(page.map((video) => video.id)).toEqual([all[1]!.id]);

    const january = await repository.list(tx, {
      studentId: student,
      createdAt: { gte: new Date('2027-01-01T00:00:00Z'), lt: new Date('2027-02-01T00:00:00Z') },
      limit: 10,
    });
    expect(january.map((video) => video.id)).toEqual([all[0]!.id]);

    expect(
      await repository.createdSince(tx, student, new Date('2027-01-01T00:00:00Z')),
    ).toHaveLength(1);
    expect(await repository.staleUploads(tx, new Date('2030-01-01T00:00:00Z'), 10)).toHaveLength(2);
  });
});
