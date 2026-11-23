// API pública do módulo execution: só o que outros módulos (e a composição) podem usar.
export { ExecutionModule } from './execution.module.js';
export {
  NOT_EVALUATED,
  SESSION_FINISHED_HOOK,
  type SessionEffects,
  type SessionFinishedHook,
} from './application/ports/session-finished.hook.js';
export { SessionAutoCloseJob } from './session-auto-close.job.js';
export {
  SESSION_CORRECTED,
  SESSION_FINISHED,
  SESSION_LATE_SYNCED,
  type SessionCorrectedPayload,
  type SessionFinishedPayload,
  type SessionLateSyncedPayload,
} from './domain/events.js';
export { PULL_SOURCES, type PullSources } from './application/ports/pull-sources.port.js';
export { WorkoutActivityQuery } from './application/workout-activity.query.js';
export type { WorkoutActivity } from './application/ports/session-history.repository.js';
export { SessionFactsQuery, type SessionFacts } from './application/session-facts.query.js';
export { ExecutionPersonalData } from './infrastructure/prisma-personal-data.reader.js';
