import 'dotenv/config';
import type { HealthDataConsents, IdentityQueries } from '../../src/modules/identity/index.js';
import { AnamnesisRepository } from '../../src/modules/students/anamnesis.repository.js';
import type { LinkingQueries } from '../../src/modules/linking/index.js';
import { AnamnesisService } from '../../src/modules/students/anamnesis.service.js';
import { HealthDataAccessRepository } from '../../src/modules/students/health-data-access.repository.js';
import { HealthDataAudit } from '../../src/modules/students/health-data-audit.js';
import { anamnesisContentSchema } from '../../src/modules/students/schemas/anamnesis.schema.js';
import { AesGcmFieldCipher } from '../../src/platform/crypto/index.js';
import { FixedClock, UuidV7Generator } from '../../src/platform/clock-and-ids/index.js';
import { loadConfig } from '../../src/platform/config/index.js';
import { PrismaService, UnitOfWork } from '../../src/platform/database/index.js';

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

  it('a coluna guarda os dados de saúde cifrados e o serviço devolve o original', async () => {
    const config = loadConfig(process.env);
    const service = new AnamnesisService(
      new UnitOfWork(prisma),
      repository,
      { hasActive: () => Promise.resolve(true) } as unknown as HealthDataConsents,
      { getUserSummaries: () => Promise.resolve(new Map()) } as unknown as IdentityQueries,
      new FixedClock(NOW),
      ids,
      new AesGcmFieldCipher(config.fieldEncryption.keys, config.fieldEncryption.activeKeyId),
      {} as LinkingQueries,
      new HealthDataAudit(new HealthDataAccessRepository(), new FixedClock(NOW), ids),
    );
    const content = anamnesisContentSchema.parse({
      health: { conditions: ['Hipertensão leve'], medications: ['Losartana'] },
    });

    await service.save({ id: studentId, role: 'STUDENT', sessionId: ids.next() }, content);
    const [row] = await prisma.$queryRaw<{ content: string }[]>`
      SELECT v.content::text AS content
      FROM anamnesis_versions v JOIN anamneses a ON a.id = v.anamnesis_id
      WHERE a.student_id = ${studentId}::uuid
      ORDER BY v.number DESC LIMIT 1`;

    expect(row?.content).not.toContain('Hipertensão');
    expect(row?.content).not.toContain('Losartana');
    expect(row?.content).toContain('fc1.');
    await expect(service.current(studentId)).resolves.toMatchObject({
      health: { conditions: ['Hipertensão leve'], medications: ['Losartana'] },
    });
  });

  it('o registro de acesso fica no banco e lista do mais recente para o mais antigo', async () => {
    const readerId = ids.next();
    await prisma.user.create({
      data: {
        id: readerId,
        name: 'Treinador leitor',
        email: `${readerId}@teste.local`,
        role: 'TRAINER',
        timezone: 'America/Sao_Paulo',
        createdAt: NOW,
        updatedAt: NOW,
      },
    });
    const accesses = new HealthDataAccessRepository();
    try {
      for (const hours of [1, 2]) {
        await prisma.$transaction((tx) =>
          new HealthDataAudit(
            accesses,
            new FixedClock(new Date(NOW.getTime() + hours * 3_600_000)),
            ids,
          ).recordRead(tx, { studentId, readerId, resource: 'ANAMNESIS' }),
        );
      }
      const rows = await prisma.$transaction((tx) =>
        accesses.listForStudent(tx, studentId, { limit: 10 }),
      );

      expect(rows.map((row) => row.readAt.getTime() - NOW.getTime())).toEqual([
        7_200_000, 3_600_000,
      ]);
    } finally {
      await prisma.healthDataAccess.deleteMany({ where: { readerId } });
      await prisma.user.delete({ where: { id: readerId } });
    }
  });
});
