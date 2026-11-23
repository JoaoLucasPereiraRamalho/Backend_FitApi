import { RealtimeHub, type RealtimeSocket } from '../realtime-hub.js';

const socket = (readyState = 1) => {
  const frames: string[] = [];
  const s: RealtimeSocket & { frames: string[] } = {
    readyState,
    frames,
    send: (data: string) => frames.push(data),
  };
  return s;
};

describe('hub de tempo real', () => {
  it('entrega só aos sockets abertos dos usuários de destino, inclusive em vários aparelhos', () => {
    const hub = new RealtimeHub();
    const web = socket();
    const app = socket();
    const closed = socket(3);
    const other = socket();
    hub.add('ana', web);
    hub.add('ana', app);
    hub.add('ana', closed);
    hub.add('bia', other);

    const delivered = hub.deliver({
      userIds: ['ana', 'ana'],
      event: 'notification.created',
      data: { id: 'n1' },
    });

    expect(delivered).toBe(2);
    expect(web.frames).toEqual([
      JSON.stringify({ event: 'notification.created', data: { id: 'n1' } }),
    ]);
    expect(app.frames).toHaveLength(1);
    expect(closed.frames).toEqual([]);
    expect(other.frames).toEqual([]);
  });

  it('socket removido não recebe mais e o usuário sem sockets deixa de constar como conectado', () => {
    const hub = new RealtimeHub();
    const only = socket();
    hub.add('ana', only);
    expect(hub.isConnected('ana')).toBe(true);
    hub.remove(only);
    expect(hub.isConnected('ana')).toBe(false);
    expect(hub.deliver({ userIds: ['ana'], event: 'message.read', data: {} })).toBe(0);
  });
});
