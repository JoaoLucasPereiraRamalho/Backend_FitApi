// API pública do módulo files: só o que outros módulos (e o worker) podem usar.
export { FilesCleanup } from './files-cleanup.js';
export { FilesCleanupJob } from './files-cleanup.job.js';
export { FilesModule } from './files.module.js';
export { FileQueries, type FileSummary, type SignedMedia } from './file.queries.js';
export { HEALTH_READ_LOG, type HealthReadLog } from './files.ports.js';
export { FilesPersonalData } from './files-personal-data.js';
