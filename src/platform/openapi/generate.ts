// pnpm openapi:generate [saída] — escreve o contrato sem subir a API nem conectar no banco.
import 'reflect-metadata';
import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { fillToolingEnv } from '../config/index.js';
import { buildOpenApiDocument, packageVersion } from './openapi-document.js';

async function generate(): Promise<void> {
  fillToolingEnv();
  // Importado depois do ambiente pronto: o ConfigModule lê as variáveis na importação.
  const { AppModule } = await import('../../app.module.js');
  const app = await NestFactory.create<NestFastifyApplication>(AppModule, new FastifyAdapter(), {
    preview: true,
    logger: false,
  });
  app.setGlobalPrefix('v1');

  const document = buildOpenApiDocument(app, packageVersion());
  const output = resolve(process.argv[2] ?? 'openapi.json');
  await writeFile(output, `${JSON.stringify(document, null, 2)}\n`);
  await app.close();
  console.log(`OpenAPI ${document.openapi} escrito em ${output}`);
}

void generate();
