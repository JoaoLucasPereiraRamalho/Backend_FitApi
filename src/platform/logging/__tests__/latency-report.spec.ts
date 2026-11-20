import { percentile, summarizeLatency } from '../latency-report.js';

const log = (method: string, route: string, responseTime: number, statusCode = 200) =>
  JSON.stringify({
    msg: statusCode >= 500 ? 'request errored' : 'request completed',
    route,
    responseTime,
    req: { method, url: route.replace(':id', '123') },
    res: { statusCode },
  });

describe('percentile', () => {
  it('usa o posto mais próximo', () => {
    const sorted = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100];
    expect(percentile(sorted, 0.5)).toBe(50);
    expect(percentile(sorted, 0.95)).toBe(100);
    expect(percentile([7], 0.95)).toBe(7);
    expect(percentile([], 0.5)).toBe(0);
  });
});

describe('summarizeLatency', () => {
  it('agrupa por método e padrão da rota, ordenado pelo p95 mais alto', () => {
    const lines = [
      ...Array.from({ length: 19 }, (_, i) => log('GET', '/v1/students/:id', 10 + i)),
      log('GET', '/v1/students/:id', 900, 500),
      log('POST', '/v1/sync/push', 40),
      log('POST', '/v1/sync/push', 60),
    ];

    expect(summarizeLatency(lines)).toEqual([
      {
        method: 'POST',
        route: '/v1/sync/push',
        count: 2,
        errors: 0,
        p50Ms: 40,
        p95Ms: 60,
        maxMs: 60,
      },
      {
        method: 'GET',
        route: '/v1/students/:id',
        count: 20,
        errors: 1,
        p50Ms: 19,
        p95Ms: 28,
        maxMs: 900,
      },
    ]);
  });

  it('ignora linhas que não são de fim de requisição ou não são JSON', () => {
    const lines = [
      JSON.stringify({ msg: 'worker iniciado' }),
      JSON.stringify({ msg: 'request completed', responseTime: 5 }),
      '[12:00:00] INFO: saída do pino-pretty',
      '{ quebrado',
      log('GET', '/v1/config', 3),
    ];

    expect(summarizeLatency(lines)).toEqual([
      { method: 'GET', route: '/v1/config', count: 1, errors: 0, p50Ms: 3, p95Ms: 3, maxMs: 3 },
    ]);
  });
});
