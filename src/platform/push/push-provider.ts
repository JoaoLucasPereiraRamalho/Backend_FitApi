/** Uma push para um aparelho. Nunca leva dado de saúde: só título, texto curto e a tela a abrir. */
export interface PushMessage {
  to: string;
  title: string;
  body: string | null;
  data: Record<string, string>;
}

export type PushOutcome =
  | { token: string; status: 'SENT'; ticketId: string | null }
  /** O provedor diz que o token não vale mais (aparelho desinstalou o app ou trocou de conta). */
  | { token: string; status: 'INVALID_TOKEN' }
  | { token: string; status: 'FAILED'; error: string };

export interface PushProvider {
  send(messages: PushMessage[]): Promise<PushOutcome[]>;
}

export const PUSH_PROVIDER = Symbol('PUSH_PROVIDER');

/** Falha do lote inteiro (rede, 429, 5xx): quem chamou tenta de novo mais tarde. */
export class PushUnavailableError extends Error {
  constructor(detail: string) {
    super(`Serviço de push indisponível: ${detail}`);
    this.name = 'PushUnavailableError';
  }
}
