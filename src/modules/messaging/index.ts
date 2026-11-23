// API pública do módulo messaging: só o que outros módulos (e a composição) podem usar.
export { MessagingModule } from './messaging.module.js';
export {
  MESSAGE_CREATED,
  MESSAGE_READ,
  type MessageCreatedPayload,
  type MessageReadPayload,
} from './events.js';
export {
  CHAT_FILES,
  PARTICIPANT_DIRECTORY,
  type ChatAttachment,
  type ChatFiles,
  type ParticipantDirectory,
} from './messaging.ports.js';
export { MessagingService, type MessageView } from './messaging.service.js';
export { MessagingPersonalData } from './messaging-personal-data.js';
