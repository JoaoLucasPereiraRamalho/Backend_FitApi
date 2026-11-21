import 'dotenv/config';
import { AnamnesisRepository } from '../../src/modules/students/anamnesis.repository.js';
import { FixedClock, UuidV7Generator } from '../../src/platform/clock-and-ids/index.js';
import { loadConfig } from '../../src/platform/config/index.js';
import { PrismaService } from '../../src/platform/database/index.js';

const NOW = new Date('2026-11-21T12:00:00Z');
const ids = new UuidV7Generator(new FixedClock(NOW));

describe('anamnese versionada (PostgreSQL)', () => {
  let prisma: PrismaService;
  const repository = new AnamnesisRepository();
  const studentId = ids.next();

  const save = (content: object) =>
    prisma.$transaction((tx) =>
      repository.addVersion(tx, {
        anamnesisId: ids.next(),
        versionId: ids.next(),
        studentId,
        authorId: studentId,
        content,
        now: NOW,
      }),
    );

  beforeAll(async () => {
    prisma = new PrismaService(loadConfig(process.env));
    await prisma.onModuleInit();
    await prisma.user.create({
      data: {
        id: studentId,
        name: 'Aluno anamnese',
        email: `${studentId}@teste.local`,
        role: 'STUDENT',
        timezone: 'America/Sao_Paulo',
        createdAt: NOW,
        updatedAt: NOW,
      },
    });
  });

  afterAll(async () => {
    await prisma.anamnesis.deleteMany({ where: { studentId } });
    await prisma.user.delete({ where: { id: studentId } });
    await prisma.onModuleDestroy();
  });

  it('cada gravação vira a versão seguinte; a atual é a última e as anteriores ficam', async () => {
    await save({ objective: { goal: 'Hipertrofia' } });
    await save({ objective: { goal: 'Força' } });

    const current = await prisma.$transaction((tx) => repository.findCurrent(tx, studentId));

    expect(current).toMatchObject({ number: 2, content: { objective: { goal: 'Força' } } });
    expect(await prisma.anamnesisVersion.count({ where: { anamnesis: { studentId } } })).toBe(2);
    expect(await prisma.anamnesis.count({ where: { studentId } })).toBe(1);
  });
});
