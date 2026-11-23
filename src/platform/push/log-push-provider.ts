import { Logger } from '@nestjs/common';
import type { PushMessage, PushOutcome, PushProvider } from './push-provider.js';

/** Registra a push em vez de enviar (desenvolvimento e testes). Token e texto não vão para o log. */
export class LogPushProvider implements PushProvider {
  private readonly logger = new Logger('Push');

  send(messages: PushMessage[]): Promise<PushOutcome[]> {
    for (const message of messages) {
      this.logger.log({ msg: 'push (não enviada)', screen: message.data.screen ?? null });
    }
    return Promise.resolve(
      messages.map((message) => ({ token: message.to, status: 'SENT', ticketId: null })),
    );
  }
}
