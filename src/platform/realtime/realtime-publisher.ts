import type { RealtimeEnvelope } from './realtime-hub.js';

/**
 * Publica um aviso para os sockets dos usuários, em qualquer processo (API ou worker) e em
 * qualquer instância da API. É só aviso: a verdade continua na API REST, e o cliente refaz a
 * leitura ao reconectar. Falha de publicação não pode derrubar quem publicou.
 */
export interface RealtimePublisher {
  publish(envelope: RealtimeEnvelope): Promise<void>;
}

export const REALTIME_PUBLISHER = Symbol('REALTIME_PUBLISHER');
