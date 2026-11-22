import type { PushInput } from '../application/push-mutations.use-case.js';
import { DB_BENCH, DEVICE, ITEM_A, ITEM_B, pushWorld, ROW, STUDENT, BENCH } from './push-setup.js';

type Mutation = PushInput['mutations'][number];

/** Gerador com semente (mulberry32): a mesma semente repete a mesma execução. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const hex = (n: number, width: number) => n.toString(16).padStart(width, '0');
const uuid = (group: string, n: number) => `00000000-0000-7000-${group}-${hex(n, 12)}`;

/**
 * Um treino aleatório no formato do aparelho: início, séries (com correções e exclusões), troca,
 * pulo, observação, às vezes uma série inválida (recusada) e o fim. Ids gerados na escrita.
 */
function randomWorkout(random: () => number, seed: number): Mutation[] {
  let n = 0;
  const id = (group: string) => uuid(group, seed * 1000 + ++n);
  const sessionId = id('a000');
  const t0 = Date.parse('2026-11-22T18:00:00Z');
  let minute = 0;
  const at = () => new Date(t0 + ++minute * 60_000).toISOString();
  const mutation = (type: Mutation['type'], payload: Record<string, unknown>): Mutation => ({
    clientMutationId: id('b000'),
    type,
    occurredAt: at(),
    payload: { sessionId, ...payload },
  });
  const swapped = random() < 0.4;
  const mutations: Mutation[] = [
    {
      clientMutationId: id('b000'),
      type: 'SESSION_START',
      occurredAt: at(),
      payload: { sessionId, prescribedSessionId: uuid('9e00', 1) },
    },
  ];
  if (swapped) {
    mutations.push(
      mutation('EXERCISE_SUBSTITUTE', { prescribedItemId: ITEM_A, substituteExerciseId: DB_BENCH }),
    );
  }
  const sets: { setId: string; item: string; exercise: string; n: number }[] = [];
  const total = 3 + Math.floor(random() * 10);
  for (let i = 0; i < total; i++) {
    const onA = random() < 0.6;
    const item = onA ? ITEM_A : ITEM_B;
    const exercise = onA ? (swapped ? DB_BENCH : BENCH) : ROW;
    const set = {
      setId: id('ac00'),
      item,
      exercise,
      n: sets.filter((s) => s.item === item).length + 1,
    };
    sets.push(set);
    const completedAt = at();
    mutations.push({
      ...mutation('SET_UPSERT', {
        setId: set.setId,
        prescribedItemId: item,
        exerciseId: exercise,
        setNumber: set.n,
        loadKg: Math.round(random() * 1200) / 10,
        reps: 1 + Math.floor(random() * 15),
        completedAt,
      }),
      occurredAt: completedAt,
    });
    const roll = random();
    if (roll < 0.2) {
      const completed = at();
      mutations.push({
        ...mutation('SET_UPSERT', {
          setId: set.setId,
          prescribedItemId: item,
          exerciseId: exercise,
          setNumber: set.n,
          loadKg: Math.round(random() * 1200) / 10,
          reps: 1 + Math.floor(random() * 15),
          completedAt: completed,
        }),
        occurredAt: completed,
      });
    } else if (roll < 0.3) {
      mutations.push(mutation('SET_DELETE', { setId: set.setId }));
    } else if (roll < 0.35) {
      // Inválida de propósito: o servidor recusa e o resto segue.
      mutations.push(
        mutation('SET_UPSERT', {
          setId: id('ac00'),
          prescribedItemId: item,
          exerciseId: exercise,
          setNumber: set.n + 1,
          loadKg: 10,
          reps: 0,
          completedAt: at(),
        }),
      );
    }
  }
  if (random() < 0.5)
    mutations.push(mutation('EXERCISE_NOTE', { prescribedItemId: ITEM_A, text: `nota ${seed}` }));
  if (random() < 0.3) mutations.push(mutation('EXERCISE_SKIP', { prescribedItemId: ITEM_B }));
  if (random() < 0.8)
    mutations.push(mutation('SESSION_FINISH', { rpe: 1 + Math.floor(random() * 10) }));
  return mutations;
}

/** O que importa do estado final: sessão (sem horários do servidor) e as chaves gravadas. */
function finalState(world: ReturnType<typeof pushWorld>) {
  const sessions = world.sessions.list().map((s) => ({
    id: s.id,
    status: s.status,
    rpe: s.rpe,
    totals: s.totals,
    items: [...s.items].sort((a, b) => a.prescribedItemId.localeCompare(b.prescribedItemId)),
    sets: [...s.sets]
      .sort((a, b) => a.id.localeCompare(b.id))
      .map(({ id, prescribedItemId, exerciseId, setNumber, loadKg, reps }) => ({
        id,
        prescribedItemId,
        exerciseId,
        setNumber,
        loadKg,
        reps,
      })),
  }));
  const keys = [...world.keys.keys.values()].map((k) => `${k.clientMutationId}:${k.result}`).sort();
  return { sessions, keys };
}

/** O que o servidor deveria ter: o treino enviado uma vez, inteiro, em ordem. */
async function reference(mutations: Mutation[]) {
  const world = pushWorld();
  await world.push.execute(STUDENT, { deviceId: DEVICE, mutations });
  return finalState(world);
}

/**
 * O aparelho sob rede ruim: lotes de tamanho aleatório, corte no meio (o servidor processou só o
 * começo e a resposta não voltou), resposta perdida depois de gravar, envio em duplicata e lotes
 * antigos reenviados fora de ordem. A fila só anda com a resposta recebida, como no app.
 */
async function chaotic(
  mutations: Mutation[],
  random: () => number,
  world: ReturnType<typeof pushWorld> = pushWorld(),
) {
  const queue = [...mutations];
  const sent: Mutation[][] = [];
  const send = (batch: Mutation[]) =>
    world.push.execute(STUDENT, { deviceId: DEVICE, mutations: batch });
  let guard = 0;
  while (queue.length > 0) {
    if (++guard > 500) throw new Error('a fila não esvaziou');
    const size = 1 + Math.floor(random() * Math.min(queue.length, 8));
    const batch = queue.slice(0, size);
    const roll = random();
    if (roll < 0.2) {
      // Conexão cai no meio: só um pedaço chega ao servidor, o aparelho não sabe de nada.
      await send(batch.slice(0, Math.floor(random() * batch.length)));
      continue;
    }
    if (roll < 0.4) {
      // O servidor grava tudo, mas a resposta se perde.
      await send(batch);
      sent.push(batch);
      continue;
    }
    if (roll < 0.5 && sent.length > 0) {
      // Um lote antigo reenviado depois de um mais novo (retentativa atrasada).
      await send(sent[Math.floor(random() * sent.length)]!);
    }
    const results = await send(batch);
    if (random() < 0.2) await send(batch);
    sent.push(batch);
    const done = new Set(
      results.filter((r) => r.status !== 'DEFERRED').map((r) => r.clientMutationId),
    );
    // DEFERRED fica na cabeça e volta depois; o resto sai da fila.
    for (let i = queue.length - 1; i >= 0; i--) {
      if (done.has(queue[i]!.clientMutationId)) queue.splice(i, 1);
    }
  }
  return finalState(world);
}

describe('idempotência sob falhas aleatórias (semente fixa)', () => {
  const RUNS = 200;
  it(`${RUNS} execuções: o estado final é sempre igual ao de um envio limpo`, async () => {
    const divergences: number[] = [];
    for (let seed = 1; seed <= RUNS; seed++) {
      const random = rng(seed);
      const mutations = randomWorkout(random, seed);
      const expected = await reference(mutations);
      const actual = await chaotic(mutations, random);
      if (JSON.stringify(actual) !== JSON.stringify(expected)) divergences.push(seed);
    }
    // Uma semente que divergir aqui reproduz o caso exato: rodar só ela com rng(seed).
    expect(divergences).toEqual([]);
  });

  it('o teste acusa um servidor que ignora a chave de idempotência', async () => {
    let divergences = 0;
    for (let seed = 1; seed <= 50; seed++) {
      const random = rng(seed);
      const mutations = randomWorkout(random, seed);
      const expected = await reference(mutations);
      const broken = pushWorld();
      // Sabotagem: toda chave parece nova, então reenvios aplicam de novo.
      broken.keys.record = (_tx, key) => {
        broken.keys.keys.set(`${key.clientMutationId}:${broken.keys.keys.size}`, key);
        return Promise.resolve(true);
      };
      const actual = await chaotic(mutations, random, broken);
      if (JSON.stringify(actual) !== JSON.stringify(expected)) divergences += 1;
    }
    expect(divergences).toBeGreaterThan(0);
  });

  it('a mesma semente gera o mesmo treino (reprodutível)', () => {
    expect(randomWorkout(rng(42), 42)).toEqual(randomWorkout(rng(42), 42));
  });
});
