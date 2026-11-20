import type { IncomingMessage } from 'node:http';
import { FastifyAdapter } from '@nestjs/platform-fastify';
import type { IdGenerator } from '../clock-and-ids/index.js';
import { REQUEST_ID_HEADER, resolveRequestId } from './request-id.js';

/** O que o hook copia para a requisição crua, que é o que o pino-http enxerga. */
export interface RawRequestTags {
  id?: string;
  /** Padrão da rota (`/v1/students/:id`), para agrupar a duração por rota nos logs. */
  route?: string;
}

/**
 * Adaptador HTTP do processo api. O Fastify é a fonte do requestId: o hook copia o id e o
 * padrão da rota para a requisição crua, que o pino-http reaproveita, e devolve o mesmo id
 * em X-Request-Id.
 */
export function createFastifyAdapter(ids: IdGenerator): FastifyAdapter {
  const adapter = new FastifyAdapter({
    requestIdHeader: false,
    genReqId: (req: IncomingMessage) => resolveRequestId(req.headers[REQUEST_ID_HEADER], ids),
  });
  adapter.getInstance().addHook('onRequest', (request, reply, done) => {
    const raw = request.raw as RawRequestTags;
    raw.id = request.id;
    raw.route = request.routeOptions.url;
    void reply.header('X-Request-Id', request.id);
    done();
  });
  return adapter;
}
