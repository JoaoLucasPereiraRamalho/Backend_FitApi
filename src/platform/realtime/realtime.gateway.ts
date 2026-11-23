import { Inject, Logger } from '@nestjs/common';
import {
  ConnectedSocket,
  MessageBody,
  SubscribeMessage,
  WebSocketGateway,
  type OnGatewayConnection,
  type OnGatewayDisconnect,
} from '@nestjs/websockets';
import type { WebSocket } from 'ws';
import { z } from 'zod';
import { ACCESS_TOKEN_VERIFIER, type AccessTokenVerifier } from '../../shared-kernel/auth/index.js';
import { CLOCK, type Clock } from '../clock-and-ids/index.js';
import { RealtimeHub } from './realtime-hub.js';

/** Fechamentos com código próprio (4000-4999), para o cliente saber o que fazer. */
export const CLOSE_UNAUTHENTICATED = 4401;
export const CLOSE_RATE_LIMITED = 4429;

const AUTH_TIMEOUT_MS = 5_000;
/** O cliente só manda auth (com o token) e avisos curtos; mensagem maior fecha a conexão. */
const MAX_MESSAGE_BYTES = 16 * 1024;
const RATE_WINDOW_MS = 10_000;
const RATE_MAX_MESSAGES = 20;

const authSchema = z.object({ accessToken: z.string().min(1) });

interface Connection {
  userId: string | null;
  authTimer: ReturnType<typeof setTimeout>;
  hits: number[];
}

/**
 * /v1/ws. O navegador não manda cabeçalho na abertura e token na URL vai parar em log, então a
 * primeira mensagem é `{ "event": "auth", "data": { "accessToken": "..." } }`; sem ela em 5 s, ou
 * com token inválido, a conexão fecha (4401). O token renovado pede uma conexão nova. Cada
 * conexão manda no máximo 20 mensagens a cada 10 s (4429).
 */
@WebSocketGateway({ path: '/v1/ws', maxPayload: MAX_MESSAGE_BYTES })
export class RealtimeGateway implements OnGatewayConnection, OnGatewayDisconnect {
  private readonly logger = new Logger(RealtimeGateway.name);
  private readonly connections = new WeakMap<WebSocket, Connection>();

  constructor(
    private readonly hub: RealtimeHub,
    @Inject(ACCESS_TOKEN_VERIFIER) private readonly verifier: AccessTokenVerifier,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  handleConnection(client: WebSocket): void {
    const connection: Connection = {
      userId: null,
      authTimer: setTimeout(() => {
        if (!connection.userId) client.close(CLOSE_UNAUTHENTICATED, 'autenticação');
      }, AUTH_TIMEOUT_MS),
      hits: [],
    };
    this.connections.set(client, connection);
    client.on('message', () => {
      const now = this.clock.now().getTime();
      connection.hits = connection.hits.filter((at) => now - at < RATE_WINDOW_MS);
      connection.hits.push(now);
      if (connection.hits.length > RATE_MAX_MESSAGES) client.close(CLOSE_RATE_LIMITED, 'limite');
    });
  }

  handleDisconnect(client: WebSocket): void {
    const connection = this.connections.get(client);
    if (connection) clearTimeout(connection.authTimer);
    this.hub.remove(client);
  }

  @SubscribeMessage('auth')
  async authenticate(
    @ConnectedSocket() client: WebSocket,
    @MessageBody() body: unknown,
  ): Promise<void> {
    const connection = this.connections.get(client);
    const parsed = authSchema.safeParse(body);
    if (!connection || !parsed.success) {
      client.close(CLOSE_UNAUTHENTICATED, 'autenticação');
      return;
    }
    try {
      const user = await this.verifier.verify(parsed.data.accessToken);
      if (connection.userId && connection.userId !== user.id) {
        client.close(CLOSE_UNAUTHENTICATED, 'outra conta');
        return;
      }
      connection.userId = user.id;
      clearTimeout(connection.authTimer);
      this.hub.add(user.id, client);
      client.send(JSON.stringify({ event: 'auth.ok', data: { userId: user.id } }));
    } catch {
      this.logger.debug('token recusado no WebSocket');
      client.close(CLOSE_UNAUTHENTICATED, 'autenticação');
    }
  }
}
