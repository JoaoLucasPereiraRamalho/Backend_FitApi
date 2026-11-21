import type { IncomingMessage } from 'node:http';
import { FastifyAdapter } from '@nestjs/platform-fastify';
import type { IdGenerator } from '../clock-and-ids/index.js';
import { REQUEST_ID_HEADER, resolveRequestId } from './request-id.js';
import { DOCS_CONTENT_SECURITY_POLICY, SECURITY_HEADERS } from './security-headers.js';

/** Corpo JSON maior que isso responde 413 PAYLOAD_TOO_LARGE; arquivos vão direto ao storage. */
export const BODY_LIMIT_BYTES = 1024 * 1024;

export interface AdapterOptions {
  /** Proxies confiáveis na frente da API (TRUST_PROXY_HOPS). */
  trustProxyHops?: number;
}

/**
 * Adaptador HTTP do processo api: limite de corpo, cabeçalhos de segurança e requestId. O Fastify
 * é a fonte do requestId: o hook copia o id para a
 * requisição crua, que o pino-http reaproveita, e devolve o mesmo valor em X-Request-Id.
 */
export function createFastifyAdapter(
  ids: IdGenerator,
  { trustProxyHops = 0 }: AdapterOptions = {},
): FastifyAdapter {
  const adapter = new FastifyAdapter({
    requestIdHeader: false,
    bodyLimit: BODY_LIMIT_BYTES,
    // Número de saltos, nunca `true`: com `true` o primeiro IP do X-Forwarded-For, que o cliente
    // escolhe, viraria o IP da requisição.
    trustProxy: (_address: string, hop: number) => hop < trustProxyHops,
    genReqId: (req: IncomingMessage) => resolveRequestId(req.headers[REQUEST_ID_HEADER], ids),
  });
  adapter.getInstance().addHook('onRequest', (request, reply, done) => {
    (request.raw as { id?: string }).id = request.id;
    void reply.header('X-Request-Id', request.id);
    void reply.headers(SECURITY_HEADERS);
    if (request.url.startsWith('/docs')) {
      void reply.header('Content-Security-Policy', DOCS_CONTENT_SECURITY_POLICY);
    }
    done();
  });
  return adapter;
}
