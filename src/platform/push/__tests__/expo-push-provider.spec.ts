import { ExpoPushProvider } from '../expo-push-provider.js';
import { PushUnavailableError, type PushMessage } from '../push-provider.js';

const message = (n: number): PushMessage => ({
  to: `ExponentPushToken[${n}]`,
  title: 'Nova conquista',
  body: null,
  data: { notificationId: `n-${n}`, screen: 'ACHIEVEMENTS' },
});
/** O corpo enviado é sempre o JSON em texto. */
const bodyOf = (init: RequestInit) => JSON.parse(init.body as string) as unknown[];
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

describe('push pelo serviço do Expo', () => {
  it('envia em lotes de 100, com os cabeçalhos e o token de acesso, e lê um ticket por mensagem', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const fetcher = vi.fn((url: string, init: RequestInit) => {
      calls.push({ url, init });
      const sent = bodyOf(init);
      return Promise.resolve(
        json(200, { data: sent.map((_, i) => ({ status: 'ok', id: `t-${i}` })) }),
      );
    });
    const provider = new ExpoPushProvider('segredo', fetcher);

    const outcomes = await provider.send(Array.from({ length: 250 }, (_, i) => message(i)));

    expect(calls.map((call) => bodyOf(call.init).length)).toEqual([100, 100, 50]);
    expect(calls[0]!.url).toBe('https://exp.host/--/api/v2/push/send');
    expect(calls[0]!.init.headers).toMatchObject({
      'content-type': 'application/json',
      authorization: 'Bearer segredo',
    });
    expect(calls[0]!.init.signal).toBeInstanceOf(AbortSignal);
    expect(bodyOf(calls[0]!.init)[0]).toEqual({
      to: 'ExponentPushToken[0]',
      title: 'Nova conquista',
      data: { notificationId: 'n-0', screen: 'ACHIEVEMENTS' },
      sound: 'default',
      priority: 'high',
    });
    expect(outcomes).toHaveLength(250);
    expect(outcomes[0]).toEqual({ token: 'ExponentPushToken[0]', status: 'SENT', ticketId: 't-0' });
  });

  it('DeviceNotRegistered vira token inválido; outros erros de ticket são falha', async () => {
    const provider = new ExpoPushProvider(undefined, () =>
      Promise.resolve(
        json(200, {
          data: [
            {
              status: 'error',
              message: 'não registrado',
              details: { error: 'DeviceNotRegistered' },
            },
            { status: 'error', message: 'grande', details: { error: 'MessageTooBig' } },
          ],
        }),
      ),
    );
    expect(await provider.send([message(1), message(2)])).toEqual([
      { token: 'ExponentPushToken[1]', status: 'INVALID_TOKEN' },
      { token: 'ExponentPushToken[2]', status: 'FAILED', error: 'MessageTooBig' },
    ]);
  });

  it.each([429, 500, 503])('HTTP %i: serviço indisponível, para tentar de novo', async (status) => {
    const provider = new ExpoPushProvider(undefined, () => Promise.resolve(json(status, {})));
    await expect(provider.send([message(1)])).rejects.toBeInstanceOf(PushUnavailableError);
  });

  it('falha de rede também é indisponível; 400 é erro de requisição', async () => {
    const offline = new ExpoPushProvider(undefined, () => Promise.reject(new Error('ECONNRESET')));
    await expect(offline.send([message(1)])).rejects.toBeInstanceOf(PushUnavailableError);
    const bad = new ExpoPushProvider(undefined, () => Promise.resolve(json(400, { errors: [] })));
    await expect(bad.send([message(1)])).rejects.toThrow('HTTP 400');
  });
});
