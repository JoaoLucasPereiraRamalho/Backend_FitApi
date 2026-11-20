/** Uma linha do log de requisição do pino-http, com o padrão da rota. */
interface RequestLog {
  route?: unknown;
  responseTime?: unknown;
  req?: { method?: unknown };
  res?: { statusCode?: unknown };
}

export interface RouteLatency {
  method: string;
  route: string;
  count: number;
  errors: number;
  p50Ms: number;
  p95Ms: number;
  maxMs: number;
}

/** Percentil pelo método do posto mais próximo, sobre uma lista já ordenada. */
export function percentile(sorted: readonly number[], fraction: number): number {
  if (sorted.length === 0) return 0;
  const rank = Math.ceil(fraction * sorted.length);
  return sorted[Math.min(Math.max(rank, 1), sorted.length) - 1] ?? 0;
}

function parse(line: string): RequestLog | null {
  if (!line.trim().startsWith('{')) return null;
  try {
    return JSON.parse(line) as RequestLog;
  } catch {
    // Linha que não é JSON (saída do pino-pretty, aviso do processo) não é requisição.
    return null;
  }
}

/**
 * Duração por rota (p50, p95, máximo) a partir das linhas de log JSON da API. Só entram as
 * linhas de fim de requisição, que trazem `route` e `responseTime`.
 */
export function summarizeLatency(lines: Iterable<string>): RouteLatency[] {
  const groups = new Map<
    string,
    { method: string; route: string; times: number[]; errors: number }
  >();

  for (const line of lines) {
    const log = parse(line);
    if (!log || typeof log.route !== 'string' || typeof log.responseTime !== 'number') continue;
    const method = typeof log.req?.method === 'string' ? log.req.method : '?';
    const key = `${method} ${log.route}`;
    const group = groups.get(key) ?? { method, route: log.route, times: [], errors: 0 };
    group.times.push(log.responseTime);
    if (typeof log.res?.statusCode === 'number' && log.res.statusCode >= 500) group.errors += 1;
    groups.set(key, group);
  }

  return [...groups.values()]
    .map(({ method, route, times, errors }) => {
      const sorted = [...times].sort((a, b) => a - b);
      return {
        method,
        route,
        count: sorted.length,
        errors,
        p50Ms: percentile(sorted, 0.5),
        p95Ms: percentile(sorted, 0.95),
        maxMs: sorted[sorted.length - 1] ?? 0,
      };
    })
    .sort((a, b) => b.p95Ms - a.p95Ms);
}
