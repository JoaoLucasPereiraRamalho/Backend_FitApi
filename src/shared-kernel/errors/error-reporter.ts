/** O que acompanha um erro reportado. Só identificadores: nada de corpo, e-mail ou token. */
export interface ErrorReportContext {
  requestId: string;
  method?: string;
  /** Padrão da rota (`/v1/invites/:token`), nunca a URL com os valores. */
  route?: string;
  userId?: string;
}

/** Porta do serviço de rastreamento de erros; a implementação fica em platform/logging. */
export interface ErrorReporter {
  report(error: unknown, context: ErrorReportContext): void;
}

export const ERROR_REPORTER = Symbol('ERROR_REPORTER');
