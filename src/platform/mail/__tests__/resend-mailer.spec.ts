import type { MailMessage } from '../mailer.js';
import { MailUnavailableError, ResendMailer } from '../resend-mailer.js';

const message: MailMessage = {
  template: 'password-reset',
  to: 'joao@exemplo.com',
  subject: 'Redefinição de senha',
  text: 'Abra o link: http://painel.teste/redefinir-senha?token=segredo',
  actionUrl: 'http://painel.teste/redefinir-senha?token=segredo',
};
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

describe('e-mail pelo Resend', () => {
  it('envia remetente, destinatário, assunto e texto com a chave e um tempo limite', async () => {
    const fetcher = vi.fn((_url: string, _init: RequestInit) =>
      Promise.resolve(json(200, { id: 'm-1' })),
    );

    await new ResendMailer('re_chave', 'FitTrack Pro <nao-responda@fittrack.teste>', fetcher).send(
      message,
    );

    const [url, init] = fetcher.mock.calls[0]!;
    expect(url).toBe('https://api.resend.com/emails');
    expect(init.method).toBe('POST');
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(init.headers).toMatchObject({
      authorization: 'Bearer re_chave',
      'content-type': 'application/json',
    });
    expect(JSON.parse(init.body as string)).toEqual({
      from: 'FitTrack Pro <nao-responda@fittrack.teste>',
      to: ['joao@exemplo.com'],
      subject: 'Redefinição de senha',
      text: 'Abra o link: http://painel.teste/redefinir-senha?token=segredo',
    });
  });

  it.each([429, 500, 503])('HTTP %i: provedor indisponível', async (status) => {
    const mailer = new ResendMailer('re_chave', 'a@b.teste', () =>
      Promise.resolve(json(status, {})),
    );
    await expect(mailer.send(message)).rejects.toBeInstanceOf(MailUnavailableError);
  });

  it('falha de rede é indisponível; recusa (4xx) é erro sem o endereço nem o link', async () => {
    const offline = new ResendMailer('re_chave', 'a@b.teste', () =>
      Promise.reject(new Error('ECONNRESET')),
    );
    await expect(offline.send(message)).rejects.toBeInstanceOf(MailUnavailableError);

    const refused = new ResendMailer('re_chave', 'a@b.teste', () =>
      Promise.resolve(json(422, { message: 'joao@exemplo.com inválido' })),
    );
    await expect(refused.send(message)).rejects.toThrow('HTTP 422');
    await expect(refused.send(message)).rejects.not.toThrow(/joao@exemplo|segredo/);
  });
});
