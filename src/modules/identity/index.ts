// API pública do módulo identity: só o que outros módulos podem usar.
export { IdentityModule } from './identity.module.js';
export { IdentityQueries, type TrainerCard } from './identity.queries.js';
export type { CreatedUser, RegisterStudentCommand } from './identity.service.js';
export { StudentAccounts } from './student-accounts.js';
