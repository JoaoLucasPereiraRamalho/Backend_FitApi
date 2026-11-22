import { NotFoundError } from '../../../shared-kernel/errors/index.js';
import type { StudentRoster } from '../../students/index.js';
import { GetTimelineQuery } from '../application/get-timeline.query.js';
import type { TimelineReader, TimelineRow } from '../application/ports/timeline.reader.js';

const TRAINER = 't1';
const ANA = '00000000-0000-7000-8000-00000000000a';
const BRUNO = '00000000-0000-7000-8000-00000000000b';
const STRANGER = '00000000-0000-7000-8000-00000000000c';

const row = (n: number, studentId: string, rpe: number | null = 7): TimelineRow => ({
  sessionId: `00000000-0000-7000-a000-${String(n).padStart(12, '0')}`,
  studentId,
  workoutName: `Treino ${n}`,
  finishedAt: new Date(Date.parse('2026-11-22T20:00:00Z') - n * 3_600_000),
  localDate: '2026-11-22',
  durationSeconds: 3000,
  volumeKg: 1000 + n,
  rpe,
  hasSubstitutions: n === 2,
  hasNotes: false,
});

function setup() {
  const rows = [row(1, ANA, 9), row(2, BRUNO), row(3, ANA), row(4, BRUNO, 10), row(5, ANA)];
  const reader: TimelineReader = {
    timeline: (ids, after, limit) =>
      Promise.resolve(
        rows
          .filter((r) => ids.includes(r.studentId))
          .filter((r) => !after || r.finishedAt < after.finishedAt)
          .slice(0, limit + 1),
      ),
  };
  const roster = {
    activeStudentsOf: () =>
      Promise.resolve([
        { id: ANA, name: 'Ana Souza', timezone: 'America/Sao_Paulo', linkedSince: new Date(0) },
        { id: BRUNO, name: 'Bruno Reis', timezone: 'America/Sao_Paulo', linkedSince: new Date(0) },
      ]),
    assertTrainerOwnsStudent: (_t: string, id: string) =>
      id === STRANGER ? Promise.reject(new NotFoundError()) : Promise.resolve(),
  } as unknown as StudentRoster;
  return new GetTimelineQuery(reader, roster);
}

describe('timeline do treinador', () => {
  it('carteira inteira, mais recentes primeiro, com nome do aluno e destaque de RPE alto', async () => {
    const page = await setup().execute(TRAINER, { limit: 20 });
    expect(page.data.map((item) => [item.workoutName, item.student.name, item.highRpe])).toEqual([
      ['Treino 1', 'Ana Souza', true],
      ['Treino 2', 'Bruno Reis', false],
      ['Treino 3', 'Ana Souza', false],
      ['Treino 4', 'Bruno Reis', true],
      ['Treino 5', 'Ana Souza', false],
    ]);
    expect(page.data[1]?.hasSubstitutions).toBe(true);
    expect(page.page).toMatchObject({ hasMore: false, nextCursor: null });
  });

  it('cursor percorre tudo sem repetir; filtro por aluno', async () => {
    const query = setup();
    const first = await query.execute(TRAINER, { limit: 2 });
    const second = await query.execute(TRAINER, {
      limit: 2,
      cursor: first.page.nextCursor ?? undefined,
    });
    const third = await query.execute(TRAINER, {
      limit: 2,
      cursor: second.page.nextCursor ?? undefined,
    });
    const all = [...first.data, ...second.data, ...third.data].map((i) => i.workoutName);
    expect(all).toEqual(['Treino 1', 'Treino 2', 'Treino 3', 'Treino 4', 'Treino 5']);
    expect(third.page.hasMore).toBe(false);

    const ana = await query.execute(TRAINER, { limit: 20, studentId: ANA });
    expect(ana.data.every((item) => item.student.id === ANA)).toBe(true);
  });

  it('aluno de outro treinador é 404; cursor inválido é 422', async () => {
    const query = setup();
    await expect(query.execute(TRAINER, { limit: 20, studentId: STRANGER })).rejects.toBeInstanceOf(
      NotFoundError,
    );
    await expect(query.execute(TRAINER, { limit: 20, cursor: 'x' })).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
    });
  });
});
