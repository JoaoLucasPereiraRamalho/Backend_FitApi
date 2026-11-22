import 'dotenv/config';
import { UsersRepository } from '../../src/modules/identity/users.repository.js';
import { LinksRepository } from '../../src/modules/linking/links.repository.js';
import { FixedClock, UuidV7Generator } from '../../src/platform/clock-and-ids/index.js';
import { loadConfig } from '../../src/platform/config/index.js';
import { PrismaService } from '../../src/platform/database/index.js';

const NOW = new Date('2026-11-21T12:00:00Z');
const ids = new UuidV7Generator(new FixedClock(NOW));

describe('carteira do treinador (PostgreSQL)', () => {
  let prisma: PrismaService;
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
    await prisma.loginSession.deleteMany({ where: { userId: { in: users } } });
    await prisma.link.deleteMany({ where: { trainerId: { in: users } } });
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await prisma.onModuleDestroy();
  });

  it('só vínculos ativos do treinador; último acesso é a sessão usada mais recentemente', async () => {
    const [trainerA, trainerB, active, ended, other] = [
      await createUser('TRAINER'),
      await createUser('TRAINER'),
      await createUser('STUDENT'),
      await createUser('STUDENT'),
      await createUser('STUDENT'),
    ];
    await prisma.link.createMany({
      data: [
        { id: ids.next(), trainerId: trainerA, studentId: active, startedAt: NOW },
        {
          id: ids.next(),
          trainerId: trainerA,
          studentId: ended,
          startedAt: NOW,
          status: 'ENDED',
          endedAt: NOW,
          endedBy: 'TRAINER',
        },
        { id: ids.next(), trainerId: trainerB, studentId: other, startedAt: NOW },
      ],
    });
    for (const lastUsedAt of ['2026-11-19T10:00:00Z', '2026-11-20T10:00:00Z']) {
      await prisma.loginSession.create({
        data: {
          id: ids.next(),
          userId: active,
          client: 'MOBILE',
          createdAt: NOW,
          lastUsedAt: new Date(lastUsedAt),
          expiresAt: new Date('2026-12-21T12:00:00Z'),
        },
      });
    }

    const links = await prisma.$transaction((tx) =>
      new LinksRepository().listActiveByTrainer(tx, trainerA),
    );
    const [card] = await prisma.$transaction((tx) =>
      new UsersRepository().findStudentCards(tx, [active]),
    );

    const endedLinks = await prisma.$transaction((tx) =>
      new LinksRepository().listEndedByTrainerSince(tx, trainerA, new Date('2026-11-01T00:00:00Z')),
    );

    expect(links.map((link) => link.studentId)).toEqual([active]);
    expect(endedLinks.map((link) => link.studentId)).toEqual([ended]);
    expect(card?.lastAccessAt).toEqual(new Date('2026-11-20T10:00:00Z'));
  });
});
