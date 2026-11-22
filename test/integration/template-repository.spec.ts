import 'dotenv/config';
import { Template } from '../../src/modules/prescription/domain/template.js';
import { PrismaTemplateRepository } from '../../src/modules/prescription/infrastructure/prisma-template.repository.js';
import { content, session } from '../../src/modules/prescription/__tests__/fixtures.js';
import { FixedClock, UuidV7Generator } from '../../src/platform/clock-and-ids/index.js';
import { loadConfig } from '../../src/platform/config/index.js';
import { PrismaService, type TransactionContext } from '../../src/platform/database/index.js';

const NOW = new Date('2026-11-22T12:00:00Z');
const ids = new UuidV7Generator(new FixedClock(NOW));

describe('repositório de templates (PostgreSQL)', () => {
  let prisma: PrismaService;
  const repository = new PrismaTemplateRepository();
  let trainerId: string;
  const run = <T>(work: (tx: TransactionContext) => Promise<T>) => prisma.$transaction(work);

  beforeAll(async () => {
    prisma = new PrismaService(loadConfig(process.env));
    await prisma.onModuleInit();
    trainerId = ids.next();
    await prisma.user.create({
      data: {
        id: trainerId,
        name: 'Treinador',
        email: `${trainerId}@teste.local`,
        role: 'TRAINER',
        timezone: 'America/Sao_Paulo',
        createdAt: NOW,
        updatedAt: NOW,
      },
    });
  });

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: trainerId } });
    await prisma.onModuleDestroy();
  });

  it('salva e recarrega a estrutura com a ordem e os blocos', async () => {
    const exerciseId = ids.next();
    const group = { key: 'g1', type: 'BISET' as const };
    const template = Template.fromMesocycle({
      id: ids.next(),
      ownerId: trainerId,
      name: 'ABC',
      description: 'Base',
      source: content([
        session('Treino A', [
          { exerciseId, group },
          { exerciseId, position: 2, group },
        ]),
        session('Treino B', [{ exerciseId }], { position: 2 }),
      ]),
      now: NOW,
    });
    await run((tx) => repository.save(tx, template));

    const loaded = await run((tx) => repository.findById(tx, template.id));
    expect(loaded?.snapshot).toEqual(template.snapshot);
    expect(await run((tx) => repository.listForOwner(tx, trainerId))).toHaveLength(1);

    await run((tx) => repository.delete(tx, template.id));
    expect(await run((tx) => repository.findById(tx, template.id))).toBeNull();
  });
});
