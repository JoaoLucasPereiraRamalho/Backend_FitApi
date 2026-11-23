/** Mensagem nova: notificação/push para o destinatário e aviso em tempo real. */
export const MESSAGE_CREATED = 'MessageCreated';

export interface MessageCreatedPayload {
  [key: string]: string | boolean;
  messageId: string;
  conversationId: string;
  senderId: string;
  recipientId: string;
  /** O destinatário tinha o app ou o painel aberto (WebSocket) quando a mensagem chegou. */
  recipientOnline: boolean;
}

/** O destinatário leu até uma mensagem (aviso em tempo real para quem enviou). */
export const MESSAGE_READ = 'MessageRead';

export interface MessageReadPayload {
  [key: string]: string;
  conversationId: string;
  readerId: string;
  otherId: string;
  upToMessageId: string;
  readAt: string;
}
