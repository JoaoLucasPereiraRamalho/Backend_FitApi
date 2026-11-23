import { Module, type DynamicModule, type ModuleMetadata } from '@nestjs/common';
import { PgRealtimeListener, PgRealtimePublisher } from './pg-realtime.js';
import { RealtimeHub } from './realtime-hub.js';
import { REALTIME_PUBLISHER } from './realtime-publisher.js';
import { RealtimeGateway } from './realtime.gateway.js';

/**
 * Avisos em tempo real. Na API: gateway /v1/ws, sockets locais e o LISTEN do PostgreSQL. No
 * worker: só publica (os consumidores de eventos avisam os clientes pela API).
 */
@Module({})
export class RealtimeModule {
  /**
   * `imports` traz quem fornece o ACCESS_TOKEN_VERIFIER (identity); quem compõe é o app.module.ts,
   * porque platform/ não importa de modules/.
   */
  static forApi(options: { imports: ModuleMetadata['imports'] }): DynamicModule {
    return {
      module: RealtimeModule,
      global: true,
      imports: options.imports,
      providers: [
        RealtimeHub,
        RealtimeGateway,
        PgRealtimeListener,
        { provide: REALTIME_PUBLISHER, useClass: PgRealtimePublisher },
      ],
      exports: [REALTIME_PUBLISHER, RealtimeHub],
    };
  }

  static forWorker(): DynamicModule {
    return {
      module: RealtimeModule,
      global: true,
      // Sem sockets no worker: o hub fica vazio (ninguém aparece como conectado).
      providers: [RealtimeHub, { provide: REALTIME_PUBLISHER, useClass: PgRealtimePublisher }],
      exports: [REALTIME_PUBLISHER, RealtimeHub],
    };
  }
}
