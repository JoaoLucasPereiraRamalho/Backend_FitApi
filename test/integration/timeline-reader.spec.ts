import 'dotenv/config';
import { PrismaTimelineReader } from '../../src/modules/progress/infrastructure/prisma-timeline.reader.js';
import { content, day, session } from '../../src/modules/prescription/__tests__/fixtures.js';
import { Mesocycle } from '../../src/modules/prescription/domain/mesocycle.js';
import { PrismaMesocycleRepository } from '../../src/modules/prescription/infrastructure/prisma-mesocycle.repository.js';
import { FixedClock, UuidV7Generator } from '../../src/platform/clock-and-ids/index.js';
import { loadConfig } from '../../src/platform/config/index.js';
import { PrismaService } from '../../src/platform/database/index.js';

const NOW = new Date('2026-11-22T12:00:00Z');
const ids = new UuidV7Generator(new FixedClock(NOW));

/** A consulta com CROSS JOIN LATERAL: ordem, cursor, exclusões e só os alunos pedidos. */
describe('timeline (PostgreSQL)', () => {
  let prisma: PrismaService;
  const reader = () => new PrismaTimelineReader(prisma);
  const users: string[] = [];
  let trainerId: string;

  const createUser = async (role: 'TRAINER' | 'STUDENT') => {
    const id = ids.next();
    users.push(id);
    await prisma.user.create({
      data: {
        id,
        name: role,
        email: `${id}@t.local`,
        role,
        timezone: 'America/Sao_Paulo',
        createdAt: NOW,
        updatedAt: NOW,
      },
    });
    return id;
  };

  async function studentWithSessions(count: number) {
    const studentId = await createUser('STUDENT');
    const exerciseId = ids.next();
    await prisma.exercise.create({
      data: {
        id: exerciseId,
        ownerId: trainerId,
        name: `E ${exerciseId}`,
        muscleGroupKey: 'CHEST',
        equipmentKey: 'BARBELL',
        instructions: [],
        createdAt: NOW,
        updatedAt: NOW,
      },
    });
    const mesocycle = Mesocycle.draft({
      id: ids.next(),
      ownerId: trainerId,
      studentId,
      content: content(
        content([session('Treino A', [{ exerciseId }])]).sessions.map((s) => ({
          ...s,
          id: ids.next(),
          items: s.items.map((i) => ({ ...i, id: ids.next() })),
        })),
      ),
      now: NOW,
    });
    // Como no painel: o repositório só grava sessões e itens do rascunho, depois ativa.
    await prisma.$transaction(async (tx) => {
      const repository = new PrismaMesocycleRepository();
      await repository.save(tx, mesocycle);
      mesocycle.activate(NOW, day('2026-11-22'));
      await repository.save(tx, mesocycle);
    });
    const sessionIds: string[] = [];
    for (let i = 0; i < count; i++) {
      const id = ids.next();
      sessionIds.push(id);
      const finishedAt = new Date(NOW.getTime() - (i + 1) * 86_400_000);
      await prisma.executedSession.create({
        data: {
          id,
          studentId,
          prescribedSessionId: mesocycle.snapshot.sessions[0]!.id,
          status: 'FINISHED',
          startedAt: new Date(finishedAt.getTime() - 3_600_000),
          lastActivityAt: finishedAt,
          finishedAt,
          closedBy: 'STUDENT',
          timezone: 'America/Sao_Paulo',
          localDate: new Date(finishedAt.toISOString().slice(0, 10)),
          rpe: 8,
          durationSeconds: 3600,
          volumeKg: 1800,
          completedSets: 3,
          prescribedSets: 3,
          countedForGamification: true,
          createdAt: NOW,
          updatedAt: NOW,
        },
      });
    }
    return { studentId, sessionIds };
  }

  beforeAll(async () => {
    prisma = new PrismaService(loadConfig(process.env));
    await prisma.onModuleInit();
    trainerId = await createUser('TRAINER');
  });

  afterAll(async () => {
    await prisma.executedSession.deleteMany({ where: { studentId: { in: users } } });
    await prisma.mesocycle.deleteMany({ where: { ownerId: trainerId } });
    await prisma.exercise.deleteMany({ where: { ownerId: trainerId } });
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await prisma.onModuleDestroy();
  });

  it('mistura os alunos por data, pagina pelo cursor e ignora excluídas', async () => {
    const a = await studentWithSessions(3);
    const b = await studentWithSessions(2);
    await prisma.executedSession.update({
      where: { id: b.sessionIds[1]! },
      data: { deletedAt: NOW },
    });

    const first = await reader().timeline([a.studentId, b.studentId], null, 2);
    expect(first).toHaveLength(3);
    const last = first[1]!;
    const rest = await reader().timeline(
      [a.studentId, b.studentId],
      { finishedAt: last.finishedAt, sessionId: last.sessionId },
      10,
    );
    const all = [...first.slice(0, 2), ...rest].map((r) => r.sessionId);
    expect(new Set(all).size).toBe(4);
    expect(all).not.toContain(b.sessionIds[1]);
    expect(rest.every((r) => r.finishedAt <= last.finishedAt)).toBe(true);
    expect(await reader().timeline([], null, 10)).toEqual([]);
  });
});
