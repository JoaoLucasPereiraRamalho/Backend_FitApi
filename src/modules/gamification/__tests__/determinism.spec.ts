import { BADGES } from '../../../../prisma/seed/badges.js';
import { addDays } from '../../../shared-kernel/time/index.js';
import type { LocalDate } from '../../../shared-kernel/types/index.js';
import { RecalculateStudentGamificationUseCase } from '../application/recalculate-student-gamification.use-case.js';
import type { BadgeDefinition, SessionFact } from '../domain/model.js';
import { gamificationWorld, STUDENT } from './in-memory-gamification.js';

/** Gerador pseudoaleatório com semente (mulberry32): a mesma semente repete a falha. */
function random(seed: number) {
  let state = seed >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
  const int = (min: number, max: number) => min + Math.floor(next() * (max - min + 1));
  const shuffle = <T>(items: T[]) => {
    const copy = [...items];
    for (let i = copy.length - 1; i > 0; i -= 1) {
      const j = int(0, i);
      [copy[i], copy[j]] = [copy[j]!, copy[i]!];
    }
    return copy;
  };
  return { next, int, shuffle };
}

const NOW = new Date('2026-11-22T21:30:00Z');
const FIRST_DAY = '2026-08-03' as LocalDate;
const CATALOG: BadgeDefinition[] = BADGES.map((badge, index) => ({ ...badge, sortOrder: index }));
const LIFTS = ['BENCH_PRESS', 'SQUAT', 'DEADLIFT', 'OVERHEAD_PRESS'];

const LAST_DAY = '2026-11-22' as LocalDate;
const received = (localDate: LocalDate, daysLater: number) => {
  const day = addDays(localDate, daysLater);
  return day > LAST_DAY ? LAST_DAY : day;
};

/** Histórico de 16 semanas: dias com 0, 1 ou 2 sessões, curtas, incompletas ou válidas. */
function history(rng: ReturnType<typeof random>): SessionFact[] {
  const sessions: SessionFact[] = [];
  for (let offset = 0; offset < 112; offset += 1) {
    const localDate = addDays(FIRST_DAY, offset);
    const count = rng.next() < 0.45 ? 0 : rng.next() < 0.85 ? 1 : 2;
    for (let i = 0; i < count; i += 1) {
      const id = String(sessions.length + 1).padStart(12, '0');
      const hour = 10 + i * 6 + rng.int(0, 4);
      sessions.push({
        sessionId: `00000000-0000-7000-a000-${id}`,
        localDate,
        finishedAt: new Date(
          `${localDate}T${String(hour).padStart(2, '0')}:${String(rng.int(0, 59)).padStart(2, '0')}:00Z`,
        ),
        // A maioria chega no mesmo dia; algumas chegam dias depois (dentro ou fora da janela).
        receivedLocalDate: received(localDate, rng.next() < 0.8 ? 0 : rng.int(1, 12)),
        durationSeconds: rng.int(5, 70) * 60,
        completedSets: rng.int(0, 20),
        prescribedSets: rng.next() < 0.03 ? 0 : 20,
        volumeKg: rng.int(500, 12_000),
        strengthSets: Array.from({ length: rng.int(0, 3) }, (_, k) => ({
          setId: `set-${id}-${k}`,
          exerciseBadgeKey: LIFTS[rng.int(0, LIFTS.length - 1)]!,
          loadKg: rng.int(40, 230),
          reps: rng.int(1, 10),
          completedAt: new Date(`${localDate}T09:${String(10 + k).padStart(2, '0')}:00Z`),
        })),
      });
    }
  }
  return sessions;
}

function world() {
  const w = gamificationWorld(NOW);
  w.store.catalog = CATALOG;
  const useCase = new RecalculateStudentGamificationUseCase(
    w.uow,
    w.store,
    w.facts,
    w.identity,
    w.outbox,
    w.clock,
  );
  return { ...w, useCase };
}

/** O estado que importa, sem os instantes do relógio (recálculo, conquista, fechamento). */
function finalState(w: ReturnType<typeof world>) {
  const { recalculatedAt: _ignored, ...state } = w.store.states.get(STUDENT)!;
  return {
    days: [...(w.store.days.get(STUDENT)?.values() ?? [])].sort((a, b) =>
      a.localDate.localeCompare(b.localDate),
    ),
    weeks: [...(w.store.weeks.get(STUDENT)?.values() ?? [])]
      .map(({ closedAt: _closed, ...week }) => week)
      .sort((a, b) => a.weekStart.localeCompare(b.weekStart)),
    state,
    badges: (w.store.awards.get(STUDENT) ?? [])
      .map(({ unlockedAt: _at, ...award }) => award)
      .sort((a, b) => a.badgeKey.localeCompare(b.badgeKey)),
  };
}

describe('determinismo do recálculo (RNF06)', () => {
  it('100 históricos aleatórios: ordem de chegada e reenvios não mudam o estado final', async () => {
    for (let seed = 1; seed <= 100; seed += 1) {
      const rng = random(seed);
      const sessions = history(rng);

      const reference = world();
      reference.facts.add(STUDENT, ...sessions);
      await reference.useCase.execute(STUDENT);
      const expected = finalState(reference);

      // Mesmo conjunto de fatos chegando um a um, embaralhado, com reenvios e recálculos repetidos.
      const arriving = world();
      const delivered = new Set<string>();
      for (const session of rng.shuffle(sessions)) {
        const copies = rng.next() < 0.2 ? 2 : 1;
        for (let copy = 0; copy < copies; copy += 1) {
          // A execução é idempotente: reenviar a mesma sessão não cria outra.
          if (!delivered.has(session.sessionId)) arriving.facts.add(STUDENT, session);
          delivered.add(session.sessionId);
          await arriving.useCase.execute(STUDENT);
        }
      }

      expect({ seed, ...finalState(arriving) }).toEqual({ seed, ...expected });
      expect(arriving.events.length, `seed ${seed}`).toBe(expected.badges.length);
    }
  }, 60_000);
});
