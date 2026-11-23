import type { Mailer, MailMessage } from './mailer.js';

const SEND_URL = 'https://api.resend.com/emails';
/** Sem resposta nesse tempo a chamada desiste, em vez de prender a requisição ou o job. */
const TIMEOUT_MS = 10_000;

type Fetch = (input: string, init: RequestInit) => Promise<Response>;

/** Provedor fora do ar ou limitando (rede, 429, 5xx): vale tentar de novo mais tarde. */
export class MailUnavailableError extends Error {
  constructor(reason: string) {
    super(`Provedor de e-mail indisponível (${reason}).`);
    this.name = 'MailUnavailableError';
  }
}

/**
 * E-mail pela API HTTP do Resend (resend.com/docs/api-reference/emails/send-email), só em texto.
 * A mensagem de erro nunca leva o destinatário nem o corpo, que pode ter o link com token.
 */
export class ResendMailer implements Mailer {
  constructor(
    private readonly apiKey: string,
    private readonly from: string,
    private readonly fetcher: Fetch = (input, init) => fetch(input, init),
  ) {}

  async send(message: MailMessage): Promise<void> {
    let response: Response;
    try {
      response = await this.fetcher(SEND_URL, {
        method: 'POST',
        signal: AbortSignal.timeout(TIMEOUT_MS),
        headers: {
          accept: 'application/json',
          authorization: `Bearer ${this.apiKey}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          from: this.from,
          to: [message.to],
          subject: message.subject,
          text: message.text,
        }),
      });
    } catch (error) {
      throw new MailUnavailableError(error instanceof Error ? error.name : 'rede');
    }
    if (response.status === 429 || response.status >= 500) {
      throw new MailUnavailableError(`HTTP ${response.status}`);
    }
    if (!response.ok) {
      throw new Error(
        `E-mail ${message.template} recusado pelo provedor (HTTP ${response.status}).`,
      );
    }
  }
}
