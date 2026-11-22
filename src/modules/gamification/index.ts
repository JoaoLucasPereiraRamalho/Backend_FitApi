// API pública do módulo gamification: só o que outros módulos (e a composição) podem usar.
export { GamificationModule } from './gamification.module.js';
export { GamificationSessionHook } from './application/session-finished.hook.js';
export { GAMIFICATION_BACKFILL, GamificationBackfillJob } from './gamification-backfill.job.js';
export { GamificationRecalculateJob } from './gamification-recalculate.job.js';
export {
  GAMIFICATION_RECALCULATE,
  recalculateOnSessionCorrected,
  recalculateOnSessionFinished,
} from './infrastructure/recalculation-requests.js';
export {
  BADGE_UNLOCKED,
  STREAK_AT_RISK,
  WEEK_CLOSED,
  type BadgeUnlockedPayload,
  type StreakAtRiskPayload,
  type WeekClosedPayload,
} from './domain/events.js';
export { StreakAtRiskJob } from './streak-at-risk.job.js';
export { WeeklyCloseJob } from './weekly-close.job.js';
