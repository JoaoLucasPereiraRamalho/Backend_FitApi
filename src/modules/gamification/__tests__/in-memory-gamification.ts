import { FixedClock } from '../../../platform/clock-and-ids/index.js';
import type { TransactionContext, UnitOfWork } from '../../../platform/database/index.js';
import type { DomainEvent, OutboxWriter } from '../../../platform/outbox/index.js';
import type { LocalDate } from '../../../shared-kernel/types/index.js';
import type { GamificationSettings, IdentityQueries } from '../../identity/index.js';
import type {
  GamificationRepository,
  GamificationState,
  StoredWeek,
} from '../application/ports/gamification.repository.js';
import type { SessionFactsSource } from '../application/ports/session-facts.port.js';
import type {
  BadgeAward,
  BadgeDefinition,
  SessionFact,
  TrainingDay,
  WeekProgress,
} from '../domain/model.js';

/** Tabelas da gamificação em memória, com as mesmas garantias do PostgreSQL que o código usa. */
export class InMemoryGamification implements GamificationRepository {
  catalog: BadgeDefinition[] = [];
  awards = new Map<string, BadgeAward[]>();
  states = new Map<string, GamificationState>();
  weeks = new Map<string, Map<string, StoredWeek>>();
  days = new Map<string, Map<string, TrainingDay>>();

  lockStudent(): Promise<void> {
    return Promise.resolve();
  }

  badgeCatalog(): Promise<BadgeDefinition[]> {
    return Promise.resolve(structuredClone(this.catalog));
  }

  awardsOf(_tx: TransactionContext, studentId: string): Promise<BadgeAward[]> {
    return Promise.resolve(structuredClone(this.awards.get(studentId) ?? []));
  }

  insertAwards(
    _tx: TransactionContext,
    studentId: string,
    awards: BadgeAward[],
  ): Promise<string[]> {
    const current = this.awards.get(studentId) ?? [];
    const inserted: string[] = [];
    for (const award of awards) {
      // Imita o índice único (aluno, badge) com ON CONFLICT DO NOTHING.
      if (current.some((existing) => existing.badgeKey === award.badgeKey)) continue;
      current.push(structuredClone(award));
      inserted.push(award.badgeKey);
    }
    this.awards.set(studentId, current);
    return Promise.resolve(inserted);
  }

  refreshAwardOrigins(
    _tx: TransactionContext,
    studentId: string,
    awards: Pick<BadgeAward, 'badgeKey' | 'origin' | 'evidence'>[],
  ): Promise<void> {
    for (const award of this.awards.get(studentId) ?? []) {
      const fresh = awards.find((item) => item.badgeKey === award.badgeKey);
      if (fresh)
        Object.assign(award, structuredClone({ origin: fresh.origin, evidence: fresh.evidence }));
    }
    return Promise.resolve();
  }

  statesToClose(
    _tx: TransactionContext,
    before: LocalDate,
    after: string | null,
    limit: number,
  ): Promise<{ studentId: string; closedThrough: LocalDate | null }[]> {
    return Promise.resolve(
      [...this.states.entries()]
        .filter(
          ([id, state]) => (after === null || id > after) && (state.closedThrough ?? '') < before,
        )
        .sort(([a], [b]) => a.localeCompare(b))
        .slice(0, limit)
        .map(([studentId, state]) => ({ studentId, closedThrough: state.closedThrough })),
    );
  }

  statesWithStreak(
    _tx: TransactionContext,
    after: string | null,
    limit: number,
  ): Promise<{ studentId: string; streakAtRiskNotifiedOn: LocalDate | null }[]> {
    return Promise.resolve(
      [...this.states.entries()]
        .filter(([id, state]) => state.currentStreak > 0 && (after === null || id > after))
        .sort(([a], [b]) => a.localeCompare(b))
        .slice(0, limit)
        .map(([studentId, state]) => ({
          studentId,
          streakAtRiskNotifiedOn: state.streakAtRiskNotifiedOn,
        })),
    );
  }

  async statesOf(tx: TransactionContext, ids: string[]): Promise<Map<string, GamificationState>> {
    const entries = await Promise.all(
      ids.map(async (id) => [id, await this.stateOf(tx, id)] as const),
    );
    return new Map(entries.flatMap(([id, state]) => (state ? [[id, state]] : [])));
  }

  async awardsOfMany(tx: TransactionContext, ids: string[]): Promise<Map<string, BadgeAward[]>> {
    return new Map(
      await Promise.all(ids.map(async (id) => [id, await this.awardsOf(tx, id)] as const)),
    );
  }

  async weeksSince(
    tx: TransactionContext,
    ids: string[],
    from: LocalDate,
  ): Promise<Map<string, StoredWeek[]>> {
    return new Map(
      await Promise.all(
        ids.map(
          async (id) =>
            [id, (await this.weeksOf(tx, id)).filter((week) => week.weekStart >= from)] as const,
        ),
      ),
    );
  }

  stateOf(_tx: TransactionContext, studentId: string): Promise<GamificationState | null> {
    const state = this.states.get(studentId);
    return Promise.resolve(state ? structuredClone(state) : null);
  }

  saveState(_tx: TransactionContext, studentId: string, state: GamificationState): Promise<void> {
    this.states.set(studentId, structuredClone(state));
    return Promise.resolve();
  }

  weeksOf(_tx: TransactionContext, studentId: string): Promise<StoredWeek[]> {
    const weeks = [...(this.weeks.get(studentId)?.values() ?? [])];
    return Promise.resolve(
      structuredClone(weeks).sort((a, b) => a.weekStart.localeCompare(b.weekStart)),
    );
  }

  replaceDays(_tx: TransactionContext, studentId: string, days: TrainingDay[]): Promise<void> {
    this.days.set(studentId, new Map(days.map((day) => [day.localDate, structuredClone(day)])));
    return Promise.resolve();
  }

  saveDay(
    _tx: TransactionContext,
    studentId: string,
    localDate: LocalDate,
    day: TrainingDay | null,
  ): Promise<void> {
    const days = this.days.get(studentId) ?? new Map<string, TrainingDay>();
    if (day) days.set(localDate, structuredClone(day));
    else days.delete(localDate);
    this.days.set(studentId, days);
    return Promise.resolve();
  }

  daysOf(
    _tx: TransactionContext,
    studentId: string,
    range: { from: LocalDate; to: LocalDate },
  ): Promise<TrainingDay[]> {
    const days = [...(this.days.get(studentId)?.values() ?? [])]
      .filter((day) => day.localDate >= range.from && day.localDate <= range.to)
      .sort((a, b) => a.localDate.localeCompare(b.localDate));
    return Promise.resolve(structuredClone(days));
  }

  saveWeeks(_tx: TransactionContext, studentId: string, weeks: WeekProgress[]): Promise<void> {
    const stored = this.weeks.get(studentId) ?? new Map<string, StoredWeek>();
    for (const [weekStart, week] of stored) {
      if (!weeks.some((w) => w.weekStart === weekStart)) {
        stored.set(weekStart, { ...week, trainedDays: 0, completedAt: null });
      }
    }
    for (const week of weeks) {
      const existing = stored.get(week.weekStart);
      stored.set(week.weekStart, {
        weekStart: week.weekStart,
        trainedDays: week.trainedDays.length,
        // A meta da semana já gravada não muda (mudar a configuração não reescreve o passado).
        goalDays: existing?.goalDays ?? week.goalDays,
        completedAt: week.completedAt,
        closedAt: existing?.closedAt ?? null,
      });
    }
    this.weeks.set(studentId, stored);
    return Promise.resolve();
  }

  closeWeek(
    _tx: TransactionContext,
    studentId: string,
    week: { weekStart: LocalDate; goalDays: number; at: Date },
  ): Promise<void> {
    const stored = this.weeks.get(studentId) ?? new Map<string, StoredWeek>();
    const existing = stored.get(week.weekStart);
    stored.set(week.weekStart, {
      weekStart: week.weekStart,
      trainedDays: existing?.trainedDays ?? 0,
      goalDays: existing?.goalDays ?? week.goalDays,
      completedAt: existing?.completedAt ?? null,
      closedAt: existing?.closedAt ?? week.at,
    });
    this.weeks.set(studentId, stored);
    return Promise.resolve();
  }
}

/** Sessões finalizadas por aluno, como execution devolveria (em ordem de fim). */
export class InMemorySessionFacts implements SessionFactsSource {
  sessions = new Map<string, SessionFact[]>();

  add(studentId: string, ...facts: SessionFact[]): void {
    this.sessions.set(studentId, [...(this.sessions.get(studentId) ?? []), ...facts]);
  }

  remove(studentId: string, sessionId: string): void {
    this.sessions.set(
      studentId,
      (this.sessions.get(studentId) ?? []).filter((fact) => fact.sessionId !== sessionId),
    );
  }

  studentsWithSessions(after: string | null, limit: number): Promise<string[]> {
    const ids = [...this.sessions.entries()]
      .filter(([id, facts]) => facts.length > 0 && (after === null || id > after))
      .map(([id]) => id)
      .sort();
    return Promise.resolve(ids.slice(0, limit));
  }

  factsOf(
    _tx: TransactionContext,
    studentId: string,
    range?: { from: LocalDate; to: LocalDate },
  ): Promise<SessionFact[]> {
    const facts = (this.sessions.get(studentId) ?? [])
      .filter((fact) => !range || (fact.localDate >= range.from && fact.localDate <= range.to))
      .sort(
        (a, b) =>
          a.finishedAt.getTime() - b.finishedAt.getTime() || a.sessionId.localeCompare(b.sessionId),
      );
    return Promise.resolve(structuredClone(facts));
  }
}

export const SETTINGS: GamificationSettings = {
  weeklyGoalDays: 5,
  validDayMinCompletedSetsPercent: 50,
  validDayMinDurationMinutes: 15,
  lateSyncWindowDays: 7,
  streakAtRiskHour: 18,
  quietHoursStartHour: 22,
  quietHoursEndHour: 8,
};

export const STUDENT = '00000000-0000-7000-8000-000000000003';
export const LISBON_STUDENT = '00000000-0000-7000-8000-000000000004';

export const TIMEZONES = new Map([
  [STUDENT, 'America/Sao_Paulo'],
  [LISBON_STUDENT, 'Europe/Lisbon'],
]);

/** Mundo da gamificação: repositório, fatos, relógio, configuração e transação falsos. */
export function gamificationWorld(now = new Date('2026-11-22T21:30:00Z')) {
  const store = new InMemoryGamification();
  const facts = new InMemorySessionFacts();
  const clock = new FixedClock(now);
  const settings = { ...SETTINGS };
  const uow = {
    run: <T>(work: (tx: TransactionContext) => Promise<T>) => work({} as TransactionContext),
  } as unknown as UnitOfWork;
  const identity = {
    getGamificationSettings: () => Promise.resolve({ ...settings }),
    getStudentCards: (ids: string[]) =>
      Promise.resolve(
        new Map(
          ids.flatMap((id) => {
            const timezone = TIMEZONES.get(id);
            return timezone ? [[id, { id, name: 'Aluno', timezone }]] : [];
          }),
        ),
      ),
  } as unknown as IdentityQueries;
  const events: DomainEvent[] = [];
  const outbox = {
    append: (_tx: unknown, event: DomainEvent) => {
      events.push(event);
      return Promise.resolve(`evento-${events.length}`);
    },
  } as unknown as OutboxWriter;
  return { store, facts, clock, settings, uow, identity, events, outbox };
}

let counter = 0;

/** Sessão válida de 45 min com todas as séries; o fim é às 21:00 UTC do dia local. */
export function fact(localDate: string, overrides: Partial<SessionFact> = {}): SessionFact {
  counter += 1;
  return {
    sessionId: `00000000-0000-7000-a000-${String(counter).padStart(12, '0')}`,
    localDate: localDate as LocalDate,
    finishedAt: new Date(`${localDate}T21:00:00Z`),
    receivedLocalDate: localDate as LocalDate,
    durationSeconds: 45 * 60,
    completedSets: 20,
    prescribedSets: 20,
    volumeKg: 5000,
    strengthSets: [],
    ...overrides,
  };
}
