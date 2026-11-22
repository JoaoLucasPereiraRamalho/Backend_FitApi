import http from 'k6/http';
import { check, sleep } from 'k6';
import { auth, BASE_URL, login } from './common.js';

// RNF04: leituras do treinador abaixo de 1000 ms (p95) com a carteira de 200 alunos.
export const options = {
  scenarios: {
    trainer: { executor: 'constant-vus', vus: 20, duration: '3m' },
  },
  thresholds: {
    'http_req_duration{name:students}': ['p(95)<1000'],
    'http_req_duration{name:timeline}': ['p(95)<1000'],
    'http_req_duration{name:dashboard}': ['p(95)<1000'],
    http_req_failed: ['rate<0.01'],
  },
};

export function setup() {
  return { token: login('perf-trainer@perf.local') };
}

export default function ({ token }) {
  const students = http.get(`${BASE_URL}/students?limit=20&sort=status`, {
    ...auth(token),
    tags: { name: 'students' },
  });
  check(students, { 'students 200': (r) => r.status === 200 });

  let cursor = null;
  for (let page = 0; page < 3; page++) {
    const query = cursor ? `?cursor=${encodeURIComponent(cursor)}` : '';
    const timeline = http.get(`${BASE_URL}/sessions/timeline${query}`, {
      ...auth(token),
      tags: { name: 'timeline' },
    });
    check(timeline, { 'timeline 200': (r) => r.status === 200 });
    cursor = timeline.json('page.nextCursor');
    if (!cursor) break;
  }

  const dashboard = http.get(`${BASE_URL}/dashboard`, {
    ...auth(token),
    tags: { name: 'dashboard' },
  });
  check(dashboard, { 'dashboard 200': (r) => r.status === 200 });
  sleep(1);
}
