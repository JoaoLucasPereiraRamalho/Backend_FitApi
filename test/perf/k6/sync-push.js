import http from 'k6/http';
import { check, sleep } from 'k6';
import exec from 'k6/execution';
import { auth, BASE_URL, login, STUDENTS, uuid } from './common.js';

// RNF07: o lote de um treino (início, 15 séries e fim) responde com o resumo em menos de 5 s;
// o reenvio do mesmo lote (rede ruim) também, e só com DUPLICATE.
export const options = {
  scenarios: {
    students: { executor: 'per-vu-iterations', vus: 50, iterations: 4, maxDuration: '10m' },
  },
  thresholds: {
    'http_req_duration{name:sync_push}': ['p(95)<5000'],
    'http_req_duration{name:sync_push_retry}': ['p(95)<5000'],
    http_req_failed: ['rate<0.01'],
  },
};

export default function () {
  const n = ((exec.vu.idInTest - 1) % STUDENTS) + 1;
  const token = login(`perf-student-${n}@perf.local`);
  const today = http.get(`${BASE_URL}/me/workouts/today`, auth(token)).json('data.workout');
  if (!today) return;

  const sessionId = uuid();
  const start = Date.now() - 60 * 60_000;
  const at = (minutes) => new Date(start + minutes * 60_000).toISOString();
  const mutations = [
    {
      clientMutationId: uuid(),
      type: 'SESSION_START',
      occurredAt: at(0),
      payload: { sessionId, prescribedSessionId: today.prescribedSessionId },
    },
  ];
  today.items.forEach((item, i) => {
    for (let setNumber = 1; setNumber <= 3; setNumber++) {
      const minute = 2 + i * 9 + setNumber * 3;
      mutations.push({
        clientMutationId: uuid(),
        type: 'SET_UPSERT',
        occurredAt: at(minute),
        payload: {
          sessionId,
          setId: uuid(),
          prescribedItemId: item.prescribedItemId,
          exerciseId: item.exercise.id,
          setNumber,
          loadKg: 60,
          reps: 10,
          completedAt: at(minute),
        },
      });
    }
  });
  mutations.push({
    clientMutationId: uuid(),
    type: 'SESSION_FINISH',
    occurredAt: at(55),
    payload: { sessionId, rpe: 8 },
  });
  const body = JSON.stringify({ deviceId: uuid(), mutations });

  const first = http.post(`${BASE_URL}/sync/push`, body, {
    ...auth(token),
    tags: { name: 'sync_push' },
  });
  check(first, {
    'push 200': (r) => r.status === 200,
    'tudo aplicado': (r) => r.json('data.results').every((x) => x.status === 'APPLIED'),
  });
  const retry = http.post(`${BASE_URL}/sync/push`, body, {
    ...auth(token),
    tags: { name: 'sync_push_retry' },
  });
  check(retry, {
    'reenvio só DUPLICATE': (r) => r.json('data.results').every((x) => x.status === 'DUPLICATE'),
  });
  sleep(1);
}
