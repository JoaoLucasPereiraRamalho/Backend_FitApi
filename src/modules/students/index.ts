// API pública do módulo students: só o que outros módulos podem usar.
export { StudentsModule } from './students.module.js';
export { StudentRoster, type RosterStudent } from './student-roster.js';
export {
  studentStatus,
  type StudentStatus,
  type StudentStatusReason,
  type StudentStatusResult,
} from './student-status.js';
export { HealthDataAudit } from './health-data-audit.js';
export { StudentsPersonalData } from './students-personal-data.js';
