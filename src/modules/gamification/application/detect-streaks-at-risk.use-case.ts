import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../../../platform/clock-and-ids/index.js';
import { UnitOfWork } from '../../../platform/database/index.js';
import { OutboxWriter } from '../../../platform/outbox/index.js';
import { localDateOf, localHourOf, weekStartOf } from '../../../shared-kernel/time/index.js';
import { IdentityQueries } from '../../identity/index.js';
import { STREAK_AT_RISK, type StreakAtRiskPayload } from '../domain/events.js';
import { isQuietHour, streakAtRisk } from '../domain/streak-at-risk.js';
import {
  GAMIFICATION_REPOSITORY,
  type GamificationRepository,
} from './ports/gamification.repository.js';

const BATCH = 200;
const FALLBACK_TIMEZONE = 'America/Sao_Paulo';

/**
 * A partir de streakAtRiskHour no fuso do aluno (fora do horário silencioso), avisa quem tem
 * sequência ativa e está na última chance da semana. Grava o evento para a notificação (a entrega
 * push vem na Sprint 8) e marca o dia, para avisar no máximo uma vez por dia.
 */
@Injectable()
export class DetectStreaksAtRiskUseCase {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(GAMIFICATION_REPOSITORY) private readonly store: GamificationRepository,
    private readonly identity: IdentityQueries,
    private readonly outbox: OutboxWriter,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(): Promise<number> {
    const now = this.clock.now();
    const settings = await this.identity.getGamificationSettings();
    const quiet = {
      startHour: settings.quietHoursStartHour,
      endHour: settings.quietHoursEndHour,
    };
    let warned = 0;
    let after: string | null = null;
    for (;;) {
      const page = await this.uow.run((tx) => this.store.statesWithStreak(tx, after, BATCH));
      const cards = await this.identity.getStudentCards(page.map((row) => row.studentId));
      for (const candidate of page) {
        const timezone = cards.get(candidate.studentId)?.timezone ?? FALLBACK_TIMEZONE;
        const today = localDateOf(now, timezone);
        const hour = localHourOf(now, timezone);
        if (candidate.streakAtRiskNotifiedOn === today) continue;
        if (hour < settings.streakAtRiskHour || isQuietHour(hour, quiet)) continue;
        if (await this.warnIfAtRisk(candidate.studentId, today, settings.weeklyGoalDays)) {
          warned += 1;
        }
      }
      if (page.length < BATCH) return warned;
      after = page.at(-1)?.studentId ?? null;
    }
  }

  private warnIfAtRisk(
    studentId: string,
    today: ReturnType<typeof localDateOf>,
    defaultGoal: number,
  ): Promise<boolean> {
    return this.uow.run(async (tx) => {
      await this.store.lockStudent(tx, studentId);
      const state = await this.store.stateOf(tx, studentId);
      if (!state || state.streakAtRiskNotifiedOn === today) return false;
      const weekStart = weekStartOf(today);
      const week = (await this.store.weeksOf(tx, studentId)).find((w) => w.weekStart === weekStart);
      const risk = streakAtRisk({
        currentStreak: state.currentStreak,
        trainedDays: week?.trainedDays ?? 0,
        goalDays: week?.goalDays ?? defaultGoal,
        today,
      });
      if (!risk.atRisk) return false;
      const payload: StreakAtRiskPayload = {
        studentId,
        weekStart,
        currentStreak: state.currentStreak,
        missingDays: risk.missingDays,
      };
      await this.outbox.append(tx, { type: STREAK_AT_RISK, payload });
      await this.store.saveState(tx, studentId, { ...state, streakAtRiskNotifiedOn: today });
      return true;
    });
  }
}
