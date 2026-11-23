import { z } from 'zod';
import {
  PushUnavailableError,
  type PushMessage,
  type PushOutcome,
  type PushProvider,
} from './push-provider.js';

const SEND_URL = 'https://exp.host/--/api/v2/push/send';
/** Limite do serviço por requisição. */
const BATCH = 100;
/** Sem resposta nesse tempo, a entrega volta para o outbox em vez de prender o worker. */
const TIMEOUT_MS = 10_000;

const ticketSchema = z.union([
  z.object({ status: z.literal('ok'), id: z.string().optional() }),
  z.object({
    status: z.literal('error'),
    message: z.string().optional(),
    details: z.object({ error: z.string().optional() }).loose().optional(),
  }),
]);
const responseSchema = z.object({ data: z.array(ticketSchema) });

type Fetch = (input: string, init: RequestInit) => Promise<Response>;

/**
 * Push pelo serviço do Expo (docs.expo.dev/push-notifications/sending-notifications): lotes de até
 * 100 mensagens, um ticket por mensagem na mesma ordem. DeviceNotRegistered no ticket quer dizer
 * que o token não vale mais. 429 e 5xx viram PushUnavailableError, para o outbox tentar de novo.
 */
export class ExpoPushProvider implements PushProvider {
  constructor(
    private readonly accessToken: string | undefined,
    private readonly fetcher: Fetch = (input, init) => fetch(input, init),
  ) {}

  async send(messages: PushMessage[]): Promise<PushOutcome[]> {
    const outcomes: PushOutcome[] = [];
    for (let start = 0; start < messages.length; start += BATCH) {
      outcomes.push(...(await this.sendBatch(messages.slice(start, start + BATCH))));
    }
    return outcomes;
  }

  private async sendBatch(batch: PushMessage[]): Promise<PushOutcome[]> {
    let response: Response;
    try {
      response = await this.fetcher(SEND_URL, {
        method: 'POST',
        signal: AbortSignal.timeout(TIMEOUT_MS),
        headers: {
          accept: 'application/json',
          'accept-encoding': 'gzip, deflate',
          'content-type': 'application/json',
          ...(this.accessToken && { authorization: `Bearer ${this.accessToken}` }),
        },
        body: JSON.stringify(
          batch.map((message) => ({
            to: message.to,
            title: message.title,
            ...(message.body && { body: message.body }),
            data: message.data,
            sound: 'default',
            priority: 'high',
          })),
        ),
      });
    } catch (error) {
      throw new PushUnavailableError(error instanceof Error ? error.message : 'rede');
    }
    if (response.status === 429 || response.status >= 500) {
      throw new PushUnavailableError(`HTTP ${response.status}`);
    }
    if (!response.ok) throw new Error(`Push recusada pelo serviço (HTTP ${response.status}).`);
    const { data } = responseSchema.parse(await response.json());
    return batch.map((message, index): PushOutcome => {
      const ticket = data[index];
      if (!ticket) return { token: message.to, status: 'FAILED', error: 'sem ticket' };
      if (ticket.status === 'ok') {
        return { token: message.to, status: 'SENT', ticketId: ticket.id ?? null };
      }
      const code = ticket.details?.error ?? 'UNKNOWN';
      return code === 'DeviceNotRegistered'
        ? { token: message.to, status: 'INVALID_TOKEN' }
        : { token: message.to, status: 'FAILED', error: code };
    });
  }
}
