import { Logger } from '@nestjs/common';
import { LogMailer, type MailMessage } from '../mailer.js';

const message: MailMessage = {
  template: 'password-reset',
  to: 'joao@exemplo.com',
  subject: 'Redefinição de senha',
  text: 'link: http://painel.teste/redefinir-senha?token=segredo',
  actionUrl: 'http://painel.teste/redefinir-senha?token=segredo',
};

describe('LogMailer', () => {
  it('fora de desenvolvimento registra só o modelo: nem e-mail nem token no log', async () => {
    const log = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);

    await new LogMailer(false).send(message);

    const logged = JSON.stringify(log.mock.calls);
    expect(logged).toContain('password-reset');
    expect(logged).not.toMatch(/segredo|joao@exemplo\.com/);
  });

  it('em desenvolvimento mostra o link, para seguir o fluxo localmente', async () => {
    const log = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);

    await new LogMailer(true).send(message);

    expect(JSON.stringify(log.mock.calls)).toContain('token=segredo');
    expect(JSON.stringify(log.mock.calls)).not.toContain('joao@exemplo.com');
  });
});
