import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { Prisma } from '../../../generated/prisma/client.js';
import { ID_GENERATOR, type IdGenerator } from '../../../platform/clock-and-ids/index.js';
import type { TransactionContext } from '../../../platform/database/index.js';
import type { LocalDate } from '../../../shared-kernel/types/index.js';
import type {
  GamificationRepository,
  GamificationState,
  StoredWeek,
} from '../application/ports/gamification.repository.js';
import type {
  BadgeAward,
  BadgeCriterion,
  BadgeDefinition,
  NotCountedReason,
  TrainingDay,
  WeekProgress,
} from '../domain/model.js';

const toLocalDate = (value: Date) => value.toISOString().slice(0, 10) as LocalDate;
const toDbDate = (value: LocalDate) => new Date(`${value}T00:00:00Z`);

const criterionSchema: z.ZodType<BadgeCriterion> = z.discriminatedUnion('type', [
  z.object({ type: z.literal('SESSION_COUNT'), sessions: z.number().int().positive() }),
  z.object({ type: z.literal('COMPLETED_WEEKS'), weeks: z.number().int().positive() }),
  z.object({ type: z.literal('CONSECUTIVE_WEEKS'), weeks: z.number().int().positive() }),
  z.object({ type: z.literal('TOTAL_VOLUME'), volumeKg: z.number().positive() }),
  z.object({ type: z.literal('SESSION_VOLUME'), volumeKg: z.number().positive() }),
  z.object({
    type: z.literal('EXERCISE_LOAD'),
    exerciseBadgeKey: z.string().min(1),
    loadKg: z.number().positive(),
  }),
]);

const evidenceSchema = z.record(z.string(), z.union([z.string(), z.number()]));

const NOT_COUNTED: readonly NotCountedReason[] = [
  'NO_PRESCRIBED_SETS',
  'LESS_THAN_50_PERCENT_SETS',
  'SHORTER_THAN_15_MINUTES',
  'LATE_SYNC_WINDOW_EXPIRED',
];
const toReason = (value: string | null): NotCountedReason | null =>
  NOT_COUNTED.find((reason) => reason === value) ?? null;

type StateRow = {
  currentStreak: number;
  bestStreak: number;
  completedWeeks: number;
  countedSessions: number;
  totalVolumeKg: Prisma.Decimal;
  closedThrough: Date | null;
  streakAtRiskNotifiedOn: Date | null;
  recalculatedAt: Date;
};

const toState = (row: StateRow): GamificationState => ({
  currentStreak: row.currentStreak,
  bestStreak: row.bestStreak,
  completedWeeks: row.completedWeeks,
  countedSessions: row.countedSessions,
  totalVolumeKg: row.totalVolumeKg.toNumber(),
  closedThrough: row.closedThrough ? toLocalDate(row.closedThrough) : null,
  streakAtRiskNotifiedOn: row.streakAtRiskNotifiedOn
    ? toLocalDate(row.streakAtRiskNotifiedOn)
    : null,
  recalculatedAt: row.recalculatedAt,
});

type AwardRow = {
  badgeKey: string;
  unlockedAt: Date;
  originType: 'SESSION' | 'WEEK';
  originSessionId: string | null;
  originWeekStart: Date | null;
  evidence: Prisma.JsonValue;
};

const toAward = (row: AwardRow): BadgeAward => ({
  badgeKey: row.badgeKey,
  unlockedAt: row.unlockedAt,
  origin:
    row.originType === 'WEEK' && row.originWeekStart
      ? { type: 'WEEK', weekStart: toLocalDate(row.originWeekStart) }
      : { type: 'SESSION', sessionId: row.originSessionId ?? '' },
  evidence: evidenceSchema.catch({}).parse(row.evidence ?? {}),
});

type WeekRow = {
  weekStart: Date;
  trainedDays: number;
  goalDays: number;
  completedAt: Date | null;
  closedAt: Date | null;
};

const toWeek = (row: WeekRow): StoredWeek => ({
  weekStart: toLocalDate(row.weekStart),
  trainedDays: row.trainedDays,
  goalDays: row.goalDays,
  completedAt: row.completedAt,
  closedAt: row.closedAt,
});

const groupBy = <T>(rows: T[], key: (row: T) => string, ids: string[]) => {
  const groups = new Map<string, T[]>(ids.map((id) => [id, []]));
  for (const row of rows) groups.get(key(row))?.push(row);
  return groups;
};

@Injectable()
export class PrismaGamificationRepository implements GamificationRepository {
  constructor(@Inject(ID_GENERATOR) private readonly ids: IdGenerator) {}

  async lockStudent(tx: TransactionContext, studentId: string): Promise<void> {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${studentId}, 7))`;
  }

  async badgeCatalog(tx: TransactionContext): Promise<BadgeDefinition[]> {
    const rows = await tx.badge.findMany({ orderBy: [{ sortOrder: 'asc' }, { key: 'asc' }] });
    return rows.map((row) => ({
      key: row.key,
      name: row.name,
      description: row.description,
      category: row.category,
      icon: row.icon,
      criterion: criterionSchema.parse(row.criterion),
      sortOrder: row.sortOrder,
    }));
  }

  async awardsOf(tx: TransactionContext, studentId: string): Promise<BadgeAward[]> {
    const rows = await tx.studentBadge.findMany({
      where: { studentId },
      orderBy: [{ unlockedAt: 'asc' }, { badgeKey: 'asc' }],
    });
    return rows.map(toAward);
  }

  async awardsOfMany(
    tx: TransactionContext,
    studentIds: string[],
  ): Promise<Map<string, BadgeAward[]>> {
    const rows = await tx.studentBadge.findMany({
      where: { studentId: { in: studentIds } },
      orderBy: [{ unlockedAt: 'asc' }, { badgeKey: 'asc' }],
    });
    const groups = groupBy(rows, (row) => row.studentId, studentIds);
    return new Map([...groups].map(([id, list]) => [id, list.map(toAward)]));
  }

  async insertAwards(
    tx: TransactionContext,
    studentId: string,
    awards: BadgeAward[],
  ): Promise<string[]> {
    const inserted: string[] = [];
    // Uma linha por vez: ON CONFLICT DO NOTHING diz exatamente quais foram gravadas agora, e o
    // índice único (aluno, badge) garante que nenhum badge aparece duas vezes (RN09).
    for (const award of awards) {
      const origin = award.origin;
      const rows = await tx.$queryRaw<{ badge_key: string }[]>`
        INSERT INTO student_badges
          (id, student_id, badge_key, unlocked_at, origin_type, origin_session_id,
           origin_week_start, evidence)
        VALUES (
          ${this.ids.next()}::uuid, ${studentId}::uuid, ${award.badgeKey}, ${award.unlockedAt},
          ${origin.type}::"BadgeOriginType",
          ${origin.type === 'SESSION' ? origin.sessionId : null}::uuid,
          ${origin.type === 'WEEK' ? origin.weekStart : null}::date,
          ${JSON.stringify(award.evidence)}::jsonb
        )
        ON CONFLICT (student_id, badge_key) DO NOTHING
        RETURNING badge_key`;
      if (rows[0]) inserted.push(rows[0].badge_key);
    }
    return inserted;
  }

  async refreshAwardOrigins(
    tx: TransactionContext,
    studentId: string,
    awards: Pick<BadgeAward, 'badgeKey' | 'origin' | 'evidence'>[],
  ): Promise<void> {
    for (const award of awards) {
      await tx.studentBadge.updateMany({
        where: { studentId, badgeKey: award.badgeKey },
        data: {
          originType: award.origin.type,
          originSessionId: award.origin.type === 'SESSION' ? award.origin.sessionId : null,
          originWeekStart: award.origin.type === 'WEEK' ? toDbDate(award.origin.weekStart) : null,
          evidence: award.evidence,
        },
      });
    }
  }

  async statesToClose(
    tx: TransactionContext,
    before: LocalDate,
    after: string | null,
    limit: number,
  ): Promise<{ studentId: string; closedThrough: LocalDate | null }[]> {
    const rows = await tx.gamificationState.findMany({
      where: {
        OR: [{ closedThrough: null }, { closedThrough: { lt: toDbDate(before) } }],
        ...(after && { studentId: { gt: after } }),
      },
      select: { studentId: true, closedThrough: true },
      orderBy: { studentId: 'asc' },
      take: limit,
    });
    return rows.map((row) => ({
      studentId: row.studentId,
      closedThrough: row.closedThrough ? toLocalDate(row.closedThrough) : null,
    }));
  }

  async statesWithStreak(
    tx: TransactionContext,
    after: string | null,
    limit: number,
  ): Promise<{ studentId: string; streakAtRiskNotifiedOn: LocalDate | null }[]> {
    const rows = await tx.gamificationState.findMany({
      where: { currentStreak: { gt: 0 }, ...(after && { studentId: { gt: after } }) },
      select: { studentId: true, streakAtRiskNotifiedOn: true },
      orderBy: { studentId: 'asc' },
      take: limit,
    });
    return rows.map((row) => ({
      studentId: row.studentId,
      streakAtRiskNotifiedOn: row.streakAtRiskNotifiedOn
        ? toLocalDate(row.streakAtRiskNotifiedOn)
        : null,
    }));
  }

  async stateOf(tx: TransactionContext, studentId: string): Promise<GamificationState | null> {
    const row = await tx.gamificationState.findUnique({ where: { studentId } });
    return row ? toState(row) : null;
  }

  async statesOf(
    tx: TransactionContext,
    studentIds: string[],
  ): Promise<Map<string, GamificationState>> {
    const rows = await tx.gamificationState.findMany({ where: { studentId: { in: studentIds } } });
    return new Map(rows.map((row) => [row.studentId, toState(row)]));
  }

  async saveState(
    tx: TransactionContext,
    studentId: string,
    state: GamificationState,
  ): Promise<void> {
    const values = {
      currentStreak: state.currentStreak,
      bestStreak: state.bestStreak,
      completedWeeks: state.completedWeeks,
      countedSessions: state.countedSessions,
      totalVolumeKg: new Prisma.Decimal(state.totalVolumeKg),
      closedThrough: state.closedThrough ? toDbDate(state.closedThrough) : null,
      streakAtRiskNotifiedOn: state.streakAtRiskNotifiedOn
        ? toDbDate(state.streakAtRiskNotifiedOn)
        : null,
      recalculatedAt: state.recalculatedAt,
    };
    await tx.gamificationState.upsert({
      where: { studentId },
      create: { studentId, ...values },
      update: values,
    });
  }

  async weeksOf(tx: TransactionContext, studentId: string): Promise<StoredWeek[]> {
    const rows = await tx.weekProgress.findMany({
      where: { studentId },
      orderBy: { weekStart: 'asc' },
    });
    return rows.map(toWeek);
  }

  async weeksSince(
    tx: TransactionContext,
    studentIds: string[],
    from: LocalDate,
  ): Promise<Map<string, StoredWeek[]>> {
    const rows = await tx.weekProgress.findMany({
      where: { studentId: { in: studentIds }, weekStart: { gte: toDbDate(from) } },
      orderBy: { weekStart: 'asc' },
    });
    const groups = groupBy(rows, (row) => row.studentId, studentIds);
    return new Map([...groups].map(([id, list]) => [id, list.map(toWeek)]));
  }

  async replaceDays(
    tx: TransactionContext,
    studentId: string,
    days: TrainingDay[],
    at: Date,
  ): Promise<void> {
    await tx.trainingDay.deleteMany({
      where: { studentId, localDate: { notIn: days.map((day) => toDbDate(day.localDate)) } },
    });
    for (const day of days) await this.saveDay(tx, studentId, day.localDate, day, at);
  }

  async saveDay(
    tx: TransactionContext,
    studentId: string,
    localDate: LocalDate,
    day: TrainingDay | null,
    at: Date,
  ): Promise<void> {
    if (!day) {
      await tx.trainingDay.deleteMany({ where: { studentId, localDate: toDbDate(localDate) } });
      return;
    }
    const values = {
      valid: day.valid,
      sessionIds: day.sessionIds,
      reason: day.reason,
      updatedAt: at,
    };
    await tx.trainingDay.upsert({
      where: { studentId_localDate: { studentId, localDate: toDbDate(localDate) } },
      create: { id: this.ids.next(), studentId, localDate: toDbDate(localDate), ...values },
      update: values,
    });
  }

  async daysOf(
    tx: TransactionContext,
    studentId: string,
    range: { from: LocalDate; to: LocalDate },
  ): Promise<TrainingDay[]> {
    const rows = await tx.trainingDay.findMany({
      where: {
        studentId,
        localDate: { gte: toDbDate(range.from), lte: toDbDate(range.to) },
      },
      orderBy: { localDate: 'asc' },
    });
    return rows.map((row) => ({
      localDate: toLocalDate(row.localDate),
      valid: row.valid,
      sessionIds: row.sessionIds,
      reason: toReason(row.reason),
    }));
  }

  async saveWeeks(
    tx: TransactionContext,
    studentId: string,
    weeks: WeekProgress[],
    context: { timezone: string; at: Date },
  ): Promise<void> {
    await tx.weekProgress.updateMany({
      where: { studentId, weekStart: { notIn: weeks.map((week) => toDbDate(week.weekStart)) } },
      data: { trainedDays: 0, completedAt: null, updatedAt: context.at },
    });
    for (const week of weeks) {
      const values = {
        trainedDays: week.trainedDays.length,
        completedAt: week.completedAt,
        updatedAt: context.at,
      };
      await tx.weekProgress.upsert({
        where: { studentId_weekStart: { studentId, weekStart: toDbDate(week.weekStart) } },
        create: {
          id: this.ids.next(),
          studentId,
          weekStart: toDbDate(week.weekStart),
          timezone: context.timezone,
          goalDays: week.goalDays,
          ...values,
        },
        update: values,
      });
    }
  }

  async closeWeek(
    tx: TransactionContext,
    studentId: string,
    week: { weekStart: LocalDate; goalDays: number; timezone: string; at: Date },
  ): Promise<void> {
    const weekStart = toDbDate(week.weekStart);
    const closed = await tx.weekProgress.updateMany({
      where: { studentId, weekStart, closedAt: null },
      data: { closedAt: week.at, updatedAt: week.at },
    });
    if (closed.count > 0) return;
    await tx.weekProgress.upsert({
      where: { studentId_weekStart: { studentId, weekStart } },
      create: {
        id: this.ids.next(),
        studentId,
        weekStart,
        timezone: week.timezone,
        goalDays: week.goalDays,
        trainedDays: 0,
        closedAt: week.at,
        updatedAt: week.at,
      },
      // Já estava fechada: fechar de novo não muda nada.
      update: {},
    });
  }
}
