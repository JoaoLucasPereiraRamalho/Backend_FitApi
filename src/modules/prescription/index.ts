// API pública do módulo prescription: só o que outros módulos podem usar.
export { ExerciseUsageQuery } from './application/exercise-usage.query.js';
export {
  PrescribedSessionQuery,
  type ActivePlanInfo,
  type PrescribedSessionInfo,
} from './application/prescribed-session.query.js';
export {
  STUDENT_CALENDAR,
  type StudentCalendar,
} from './application/ports/student-calendar.port.js';
export { MESOCYCLE_ACTIVATED, type MesocycleActivatedPayload } from './domain/events.js';
export { PrescriptionModule } from './prescription.module.js';
export { PrescriptionPersonalData } from './infrastructure/prisma-personal-data.reader.js';
