// Duração por rota a partir dos logs JSON da API:
//   pnpm logs:latency < api.log
// No Render, exporte os logs do serviço (ou copie do painel) para um arquivo antes.
import { createInterface } from 'node:readline';
import { summarizeLatency } from '../src/platform/logging/latency-report.js';

const lines: string[] = [];
for await (const line of createInterface({ input: process.stdin })) lines.push(line);

const report = summarizeLatency(lines);
if (report.length === 0) {
  console.error('Nenhuma linha de requisição com route e responseTime na entrada.');
  process.exitCode = 1;
} else {
  console.table(
    report.map(({ method, route, count, errors, p50Ms, p95Ms, maxMs }) => ({
      rota: `${method} ${route}`,
      requisições: count,
      '5xx': errors,
      'p50 (ms)': p50Ms,
      'p95 (ms)': p95Ms,
      'máx (ms)': maxMs,
    })),
  );
}
