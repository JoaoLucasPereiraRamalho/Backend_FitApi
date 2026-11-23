import { Logger } from '@nestjs/common';

export interface MailMessage {
  /** Modelo do e-mail; aparece no log no lugar do conteúdo. */
  template:
    | 'email-verification'
    | 'password-reset'
    | 'invite'
    | 'data-export-ready'
    | 'account-deletion-scheduled'
    | 'account-deleted'
    | 'feedback';
  to: string;
  subject: string;
  text: string;
  /** Link de ação (com token); vazio quando o e-mail só avisa. Nunca vai para o log fora de desenvolvimento. */
  actionUrl: string;
}

/** Envio de e-mail: ResendMailer com MAIL_PROVIDER=resend, LogMailer nos demais casos. */
export interface Mailer {
  send(message: MailMessage): Promise<void>;
}

export const MAILER = Symbol('MAILER');

/**
 * Registra o envio em vez de mandar o e-mail. Só em desenvolvimento mostra o link, para quem
 * testa localmente conseguir seguir o fluxo; nos demais ambientes, e-mail e token nunca vão
 * para o log.
 */
export class LogMailer implements Mailer {
  private readonly logger = new Logger('Mailer');

  constructor(private readonly showLinks: boolean) {}

  send(message: MailMessage): Promise<void> {
    if (this.showLinks) {
      this.logger.log({
        msg: 'e-mail (não enviado)',
        template: message.template,
        link: message.actionUrl,
      });
    } else {
      this.logger.log({ msg: 'e-mail (não enviado)', template: message.template });
    }
    return Promise.resolve();
  }
}
