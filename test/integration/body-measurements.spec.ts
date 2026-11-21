import 'dotenv/config';
import { toBodyMeasurementResponse } from '../../src/modules/students/body-measurement.mapper.js';
import { BodyMeasurementsRepository } from '../../src/modules/students/body-measurements.repository.js';
import { FixedClock, UuidV7Generator } from '../../src/platform/clock-and-ids/index.js';
import { loadConfig } from '../../src/platform/config/index.js';
import { PrismaService } from '../../src/platform/database/index.js';

const NOW = new Date('2026-11-21T12:00:00Z');
const ids = new UuidV7Generator(new FixedClock(NOW));

describe('medidas corporais (PostgreSQL)', () => {
  let prisma: PrismaService;
  const repository = new BodyMeasurementsRepository();
  const studentId = ids.next();
  const day = (n: number) => new Date(`2026-11-${String(n).padStart(2, '0')}T08:00:00Z`);

  const create = (n: number, weightKg: number, extra: { bodyFatPercent?: number } = {}) =>
    prisma.$transaction((tx) =>
      repository.create(tx, {
        id: ids.next(),
        studentId,
        measuredAt: day(n),
        weightKg,
        bodyFatPercent: extra.bodyFatPercent ?? null,
        waistCm: null,
        armCm: null,
        thighCm: null,
        createdAt: NOW,
      }),
    );

  beforeAll(async () => {
    prisma = new PrismaService(loadConfig(process.env));
    await prisma.onModuleInit();
    await prisma.user.create({
      data: {
        id: studentId,
        name: 'Aluno medidas',
        email: `${studentId}@teste.local`,
        role: 'STUDENT',
        timezone: 'America/Sao_Paulo',
        createdAt: NOW,
        updatedAt: NOW,
      },
    });
  });

  afterAll(async () => {
    await prisma.bodyMeasurement.deleteMany({ where: { studentId } });
    await prisma.user.delete({ where: { id: studentId } });
    await prisma.onModuleDestroy();
  });

  it('guarda decimais sem perda, filtra o período e a mais recente é a última medida', async () => {
    await create(1, 82.45, { bodyFatPercent: 14.5 });
    await create(10, 81.9);
    await create(20, 80.2);

    const period = await prisma.$transaction((tx) =>
      repository.list(tx, studentId, { from: day(5), to: day(20), limit: 10 }),
    );
    const latest = await prisma.$transaction((tx) => repository.findLatest(tx, studentId));
    const first = (
      await prisma.$transaction((tx) => repository.list(tx, studentId, { limit: 10 }))
    ).at(-1);

    expect(period.map((row) => toBodyMeasurementResponse(row).weightKg)).toEqual([80.2, 81.9]);
    expect(latest && toBodyMeasurementResponse(latest).weightKg).toBe(80.2);
    expect(first && toBodyMeasurementResponse(first)).toMatchObject({
      weightKg: 82.45,
      bodyFatPercent: 14.5,
    });
  });

  it('o banco recusa peso fora de 20 a 400 kg', async () => {
    await expect(create(2, 500)).rejects.toThrow(/body_measurements_weight/);
  });
});
