import 'dotenv/config';
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { WsAdapter } from '@nestjs/platform-ws';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module.js';
import { SystemClock, UuidV7Generator } from './platform/clock-and-ids/index.js';
import { corsOptions, processConfig } from './platform/config/index.js';
import { createFastifyAdapter } from './platform/logging/index.js';
import { setupDocs } from './platform/openapi/index.js';

async function bootstrap(): Promise<void> {
  // O adaptador nasce antes do contêiner de DI, então recebe o gerador de ids e a configuração.
  const config = processConfig('api');
  const adapter = createFastifyAdapter(new UuidV7Generator(new SystemClock()), {
    trustProxyHops: config.trustProxyHops,
  });
  const app = await NestFactory.create<NestFastifyApplication>(AppModule, adapter, {
    bufferLogs: true,
  });
  app.useLogger(app.get(Logger));
  app.setGlobalPrefix('v1');
  // WebSocket (/v1/ws) sobre o mesmo servidor HTTP do Fastify.
  app.useWebSocketAdapter(new WsAdapter(app));
  app.enableShutdownHooks();

  app.enableCors(corsOptions(config));
  // /docs só fora de produção: em produção o contrato sai do openapi.json da release.
  if (config.nodeEnv !== 'production') setupDocs(app);
  // Fastify escuta só em localhost por padrão; 0.0.0.0 é necessário dentro de contêiner.
  await app.listen(config.port, '0.0.0.0');
}

void bootstrap();
