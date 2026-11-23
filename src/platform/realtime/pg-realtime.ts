import {
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import pg from 'pg';
import { z } from 'zod';
import { APP_CONFIG, type AppConfig } from '../config/index.js';
import { PrismaService } from '../database/index.js';
import { RealtimeHub, type RealtimeEnvelope } from './realtime-hub.js';
import type { RealtimePublisher } from './realtime-publisher.js';

/** Canal do LISTEN/NOTIFY do PostgreSQL entre os processos. */
export const REALTIME_CHANNEL = 'fittrack_realtime';
/** Limite do payload do NOTIFY (8000 bytes) com folga. */
const MAX_PAYLOAD_BYTES = 7500;

const envelopeSchema = z.object({
  userIds: z.array(z.string()),
  event: z.enum([
    'message.created',
    'message.read',
    'notification.created',
    'gamification.updated',
    'mesocycle.assigned',
  ]),
  data: z.unknown(),
});

/** Publica pelo NOTIFY do PostgreSQL: chega a toda instância da API que está ouvindo. */
@Injectable()
export class PgRealtimePublisher implements RealtimePublisher {
  private readonly logger = new Logger(PgRealtimePublisher.name);

  constructor(private readonly prisma: PrismaService) {}

  async publish(envelope: RealtimeEnvelope): Promise<void> {
    const payload = JSON.stringify(envelope);
    if (Buffer.byteLength(payload) > MAX_PAYLOAD_BYTES) {
      this.logger.warn({ event: envelope.event }, 'aviso em tempo real grande demais; descartado');
      return;
    }
    try {
      await this.prisma.$executeRaw`SELECT pg_notify(${REALTIME_CHANNEL}, ${payload})`;
    } catch (error) {
      this.logger.error({ err: error, event: envelope.event }, 'falha ao publicar aviso');
    }
  }
}

const RETRY_MIN_MS = 1_000;
const RETRY_MAX_MS = 30_000;

/**
 * No processo da API: ouve o canal numa conexão própria e entrega aos sockets locais. Se a conexão
 * cair (ou não subir), tenta de novo com espera crescente; enquanto isso os clientes seguem pela
 * API REST, que é a fonte da verdade.
 */
@Injectable()
export class PgRealtimeListener implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PgRealtimeListener.name);
  private client: pg.Client | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private retryMs = RETRY_MIN_MS;
  private stopped = false;

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly hub: RealtimeHub,
  ) {}

  onModuleInit(): void {
    void this.connect();
  }

  async onModuleDestroy(): Promise<void> {
    this.stopped = true;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    await this.client?.end().catch(() => undefined);
  }

  private async connect(): Promise<void> {
    const client = new pg.Client({ connectionString: this.config.databaseUrl });
    client.on('notification', (message) => {
      if (message.channel !== REALTIME_CHANNEL || !message.payload) return;
      const parsed = envelopeSchema.safeParse(JSON.parse(message.payload));
      if (parsed.success) this.hub.deliver(parsed.data);
    });
    client.on('error', (error) => {
      this.logger.error({ err: error }, 'conexão do LISTEN caiu');
      this.retry(client);
    });
    try {
      await client.connect();
      await client.query(`LISTEN ${REALTIME_CHANNEL}`);
      this.client = client;
      this.retryMs = RETRY_MIN_MS;
    } catch (error) {
      this.logger.error({ err: error }, 'não foi possível ouvir os avisos em tempo real');
      this.retry(client);
    }
  }

  private retry(client: pg.Client): void {
    if (this.stopped || this.retryTimer) return;
    void client.end().catch(() => undefined);
    if (this.client === client) this.client = null;
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      void this.connect();
    }, this.retryMs);
    this.retryTimer.unref();
    this.retryMs = Math.min(this.retryMs * 2, RETRY_MAX_MS);
  }
}

/** Para testes e processo único: entrega direto ao hub deste processo. */
export class LocalRealtimePublisher implements RealtimePublisher {
  constructor(private readonly hub: RealtimeHub) {}

  publish(envelope: RealtimeEnvelope): Promise<void> {
    this.hub.deliver(envelope);
    return Promise.resolve();
  }
}
