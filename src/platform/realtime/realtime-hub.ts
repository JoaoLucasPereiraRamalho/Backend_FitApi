import { Injectable } from '@nestjs/common';

/** O mínimo de um socket que o hub usa (o `ws` e os testes têm esse formato). */
export interface RealtimeSocket {
  readonly readyState: number;
  send(data: string): void;
}

const OPEN = 1;

/** Eventos que o servidor manda pelo WebSocket (docs/API.md, seção 9). */
export type RealtimeEvent =
  | 'message.created'
  | 'message.read'
  | 'notification.created'
  | 'gamification.updated'
  | 'mesocycle.assigned';

export interface RealtimeEnvelope {
  userIds: string[];
  event: RealtimeEvent;
  data: unknown;
}

/**
 * Sockets autenticados deste processo, por usuário (um usuário pode ter web e app abertos). O
 * destinatário de cada evento é decidido por quem publica, a partir da posse (ex.: os dois
 * participantes da conversa), então ninguém recebe o que não é dele.
 */
@Injectable()
export class RealtimeHub {
  private readonly sockets = new Map<string, Set<RealtimeSocket>>();

  add(userId: string, socket: RealtimeSocket): void {
    const set = this.sockets.get(userId) ?? new Set<RealtimeSocket>();
    set.add(socket);
    this.sockets.set(userId, set);
  }

  remove(socket: RealtimeSocket): void {
    for (const [userId, set] of this.sockets) {
      set.delete(socket);
      if (set.size === 0) this.sockets.delete(userId);
    }
  }

  isConnected(userId: string): boolean {
    return (this.sockets.get(userId)?.size ?? 0) > 0;
  }

  /** Entrega aos sockets abertos destes usuários neste processo; devolve quantos receberam. */
  deliver(envelope: RealtimeEnvelope): number {
    const frame = JSON.stringify({ event: envelope.event, data: envelope.data });
    let delivered = 0;
    for (const userId of new Set(envelope.userIds)) {
      for (const socket of this.sockets.get(userId) ?? []) {
        if (socket.readyState !== OPEN) continue;
        socket.send(frame);
        delivered += 1;
      }
    }
    return delivered;
  }
}
