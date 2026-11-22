// API pública do módulo gamification: só o que outros módulos (e a composição) podem usar.
export { GamificationModule } from './gamification.module.js';
export { GamificationSessionHook } from './application/session-finished.hook.js';
export {
  GAMIFICATION_RECALCULATE,
  GamificationRecalculateQueue,
  recalculateOnSessionFinished,
} from './infrastructure/recalculation-requests.js';
export { BADGE_UNLOCKED, type BadgeUnlockedPayload } from './domain/events.js';
