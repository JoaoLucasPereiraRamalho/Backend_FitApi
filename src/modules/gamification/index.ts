// API pública do módulo gamification: só o que outros módulos (e a composição) podem usar.
export { GamificationModule } from './gamification.module.js';
export { GamificationSessionHook } from './application/session-finished.hook.js';
export {
  GamificationQueries,
  type GamificationSummary,
} from './application/gamification.queries.js';
export { TRAINER_ROSTER, type TrainerRoster } from './application/ports/trainer-roster.port.js';
export { GAMIFICATION_BACKFILL, GamificationBackfillJob } from './gamification-backfill.job.js';
export { GamificationRecalculateJob } from './gamification-recalculate.job.js';
export {
  GAMIFICATION_RECALCULATE,
  LATE_SYNC_RECALC,
  recalculateOnLateSync,
  recalculateOnSessionCorrected,
  recalculateOnSessionFinished,
} from './infrastructure/recalculation-requests.js';
export {
  BADGE_UNLOCKED,
  GAMIFICATION_UPDATED,
  STREAK_AT_RISK,
  WEEK_CLOSED,
  type BadgeUnlockedPayload,
  type GamificationUpdatedPayload,
  type StreakAtRiskPayload,
  type WeekClosedPayload,
} from './domain/events.js';
export { StreakAtRiskJob } from './streak-at-risk.job.js';
export { LateSyncRecalcJob } from './late-sync-recalc.job.js';
export { WeeklyCloseJob } from './weekly-close.job.js';
export { GamificationPersonalData } from './infrastructure/prisma-personal-data.reader.js';
