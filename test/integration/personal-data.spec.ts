import 'dotenv/config';
import { ExecutionPersonalData } from '../../src/modules/execution/index.js';
import { FeedbackPersonalData } from '../../src/modules/feedback/index.js';
import { FakeObjectStorage } from '../../src/modules/files/__tests__/in-memory-files.js';
import { FilesPersonalData } from '../../src/modules/files/index.js';
import { GamificationPersonalData } from '../../src/modules/gamification/index.js';
import { IdentityPersonalData } from '../../src/modules/identity/identity-personal-data.js';
import { LibraryPersonalData } from '../../src/modules/library/index.js';
import { LinkingPersonalData } from '../../src/modules/linking/index.js';
import { MessagingPersonalData } from '../../src/modules/messaging/index.js';
import { NotificationsPersonalData } from '../../src/modules/notifications/index.js';
import { PrescriptionPersonalData } from '../../src/modules/prescription/index.js';
import { StudentsPersonalData } from '../../src/modules/students/index.js';
import { FixedClock, UuidV7Generator } from '../../src/platform/clock-and-ids/index.js';
import { loadConfig } from '../../src/platform/config/index.js';
import { AesGcmFieldCipher } from '../../src/platform/crypto/index.js';
import { PrismaService, UnitOfWork } from '../../src/platform/database/index.js';

const NOW = new Date('2026-11-23T12:00:00Z');
const ids = new UuidV7Generator(new FixedClock(NOW));

describe('seções da exportação de dados (PostgreSQL)', () => {
  let prisma: PrismaService;
  const trainerId = ids.next();
  const studentId = ids.next();
  const linkId = ids.next();
  const conversationId = ids.next();

  const user = (id: string, role: 'TRAINER' | 'STUDENT', name: string) => ({
    id,
    name,
    email: `${id}@teste.local`,
    passwordHash: 'hash-que-nao-pode-sair',
    role,
    timezone: 'America/Sao_Paulo',
    createdAt: NOW,
    updatedAt: NOW,
  });

  beforeAll(async () => {
    prisma = new PrismaService(loadConfig(process.env));
    await prisma.onModuleInit();
    await prisma.user.createMany({
      data: [user(trainerId, 'TRAINER', 'Treinador'), user(studentId, 'STUDENT', 'Aluna')],
    });
    await prisma.link.create({
      data: { id: linkId, trainerId, studentId, startedAt: NOW },
    });
    await prisma.conversation.create({
      data: { id: conversationId, linkId, trainerId, studentId, createdAt: NOW },
    });
    await prisma.message.createMany({
      data: [
        {
          id: ids.next(),
          conversationId,
          senderId: studentId,
          text: 'mensagem da aluna',
          sentAt: NOW,
        },
        {
          id: ids.next(),
          conversationId,
          senderId: trainerId,
          text: 'mensagem do treinador',
          sentAt: NOW,
        },
      ],
    });
    await prisma.trainerNote.create({
      data: {
        id: ids.next(),
        trainerId,
        studentId,
        content: 'anotação privada',
        createdAt: NOW,
        updatedAt: NOW,
      },
    });
    await prisma.bodyMeasurement.create({
      data: { id: ids.next(), studentId, measuredAt: NOW, weightKg: 61.5, createdAt: NOW },
    });
  });

  afterAll(async () => {
    await prisma.message.deleteMany({ where: { conversationId } });
    await prisma.conversation.deleteMany({ where: { id: conversationId } });
    await prisma.trainerNote.deleteMany({ where: { studentId } });
    await prisma.bodyMeasurement.deleteMany({ where: { studentId } });
    await prisma.link.deleteMany({ where: { id: linkId } });
    await prisma.user.deleteMany({ where: { id: { in: [trainerId, studentId] } } });
    await prisma.onModuleDestroy();
  });

  const allSources = () => {
    const config = loadConfig(process.env);
    const cipher = new AesGcmFieldCipher(
      config.fieldEncryption.keys,
      config.fieldEncryption.activeKeyId,
    );
    return [
      new IdentityPersonalData(new UnitOfWork(prisma), new FakeObjectStorage()),
      new LinkingPersonalData(prisma),
      new StudentsPersonalData(prisma, cipher),
      new PrescriptionPersonalData(prisma),
      new ExecutionPersonalData(prisma),
      new GamificationPersonalData(prisma),
      new MessagingPersonalData(prisma),
      new NotificationsPersonalData(prisma),
      new FilesPersonalData(prisma, new FakeObjectStorage()),
      new LibraryPersonalData(prisma),
      new FeedbackPersonalData(prisma),
    ];
  };

  it('o arquivo da aluna tem os dados dela e nada do treinador nem segredos', async () => {
    const sources = allSources();
    const subject = { id: studentId, role: 'STUDENT' as const };
    const sections: Record<string, unknown> = {};
    for (const source of sources) sections[source.section] = await source.collect(subject);
    const file = JSON.stringify(sections);

    expect(file).toContain('mensagem da aluna');
    expect(file).toContain('61.5');
    expect(file).toContain(`${studentId}@teste.local`);
    expect(file).not.toContain('mensagem do treinador');
    expect(file).not.toContain('anotação privada');
    expect(file).not.toContain(`${trainerId}@teste.local`);
    expect(file).not.toContain('hash-que-nao-pode-sair');
    expect(sections.vinculos).toMatchObject({
      vinculos: [{ status: 'ACTIVE', trainer: { name: 'Treinador' } }],
    });
  });

  it('a exclusão apaga ou anonimiza o que é da aluna e mantém o que é do treinador', async () => {
    const [identity, ...modules] = allSources();
    const subject = { id: studentId, role: 'STUDENT' as const };
    for (const source of modules) await source.erase(subject, NOW);
    await identity!.erase(subject, NOW);
    // Rodar de novo (o job repete se cair no meio) não quebra.
    for (const source of modules) await source.erase(subject, NOW);

    const student = await prisma.user.findUniqueOrThrow({ where: { id: studentId } });
    expect(student).toMatchObject({ name: 'Conta excluída', passwordHash: null, deletedAt: NOW });
    expect(student.email).not.toContain(studentId + '@teste.local');
    expect(await prisma.bodyMeasurement.count({ where: { studentId } })).toBe(0);
    expect(await prisma.trainerNote.count({ where: { studentId } })).toBe(0);
    expect(await prisma.link.findUniqueOrThrow({ where: { id: linkId } })).toMatchObject({
      status: 'ENDED',
      endedBy: 'STUDENT',
    });
    const texts = (
      await prisma.message.findMany({ where: { conversationId }, orderBy: { senderId: 'asc' } })
    ).map((message) => message.text);
    expect(texts).toContain('mensagem do treinador');
    expect(texts).not.toContain('mensagem da aluna');
  });
});
