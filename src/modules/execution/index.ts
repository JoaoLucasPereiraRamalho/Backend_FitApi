// API pública do módulo execution: só o que outros módulos (e a composição) podem usar.
export { ExecutionModule } from './execution.module.js';
export {
  NOT_EVALUATED,
  SESSION_FINISHED_HOOK,
  type SessionEffects,
  type SessionFinishedHook,
} from './application/ports/session-finished.hook.js';
export { SessionAutoCloseJob } from './session-auto-close.job.js';
export { SESSION_FINISHED, type SessionFinishedPayload } from './domain/events.js';
export { PULL_SOURCES, type PullSources } from './application/ports/pull-sources.port.js';
