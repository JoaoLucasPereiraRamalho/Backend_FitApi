import 'dotenv/config';
import { UsersRepository } from '../../src/modules/identity/users.repository.js';
import { TrainerNotesRepository } from '../../src/modules/students/trainer-notes.repository.js';
import { FixedClock, UuidV7Generator } from '../../src/platform/clock-and-ids/index.js';
import { loadConfig } from '../../src/platform/config/index.js';
import { PrismaService } from '../../src/platform/database/index.js';

const NOW = new Date('2026-11-21T12:00:00Z');
const ids = new UuidV7Generator(new FixedClock(NOW));

describe('anotações e dados do aluno (PostgreSQL)', () => {
  let prisma: PrismaService;
  const notes = new TrainerNotesRepository();
  const users: string[] = [];

  const createUser = async (role: 'TRAINER' | 'STUDENT') => {
    const id = ids.next();
    users.push(id);
    await prisma.user.create({
      data: {
        id,
        name: `Teste ${role}`,
        email: `${id}@teste.local`,
        role,
        timezone: 'America/Sao_Paulo',
        createdAt: NOW,
        updatedAt: NOW,
      },
    });
    return id;
  };

  beforeAll(async () => {
    prisma = new PrismaService(loadConfig(process.env));
    await prisma.onModuleInit();
  });

  afterAll(async () => {
    await prisma.trainerNote.deleteMany({ where: { studentId: { in: users } } });
    await prisma.studentProfile.deleteMany({ where: { userId: { in: users } } });
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await prisma.onModuleDestroy();
  });

  it('anotação de um treinador não aparece, não muda nem some para outro', async () => {
    const [trainerA, trainerB, student] = [
      await createUser('TRAINER'),
      await createUser('TRAINER'),
      await createUser('STUDENT'),
    ];
    const note = await prisma.$transaction((tx) =>
      notes.create(tx, {
        id: ids.next(),
        trainerId: trainerA,
        studentId: student,
        content: 'Privada',
        createdAt: NOW,
      }),
    );

    const ofB = await prisma.$transaction((tx) =>
      notes.list(tx, { trainerId: trainerB, studentId: student }, { limit: 10 }),
    );
    const updated = await prisma.$transaction((tx) =>
      notes.update(tx, { id: note.id, trainerId: trainerB, studentId: student }, 'x', NOW),
    );
    const deleted = await prisma.$transaction((tx) =>
      notes.delete(tx, { id: note.id, trainerId: trainerB, studentId: student }),
    );

    expect(ofB).toEqual([]);
    expect(updated).toBeNull();
    expect(deleted).toBe(false);
    expect(await prisma.trainerNote.findUnique({ where: { id: note.id } })).toMatchObject({
      content: 'Privada',
    });
  });

  it('dados do aluno trazem a data de nascimento como data local', async () => {
    const student = await createUser('STUDENT');
    await prisma.studentProfile.create({
      data: { userId: student, birthDate: new Date('1998-04-02'), heightCm: 178, goal: 'Força' },
    });

    const [card] = await prisma.$transaction((tx) =>
      new UsersRepository().findStudentCards(tx, [student]),
    );

    expect(card).toMatchObject({
      birthDate: '1998-04-02',
      heightCm: 178,
      goal: 'Força',
      lastAccessAt: null,
    });
  });
});
