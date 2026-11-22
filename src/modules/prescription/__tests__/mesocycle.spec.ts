import { ValidationError } from '../../../shared-kernel/errors/index.js';
import {
  checkContent,
  checkReadyToActivate,
  daysBetween,
  Mesocycle,
  type MesocycleContent,
} from '../domain/mesocycle.js';
import { Issues } from '../domain/validation.js';
import { content, day, item, session } from './fixtures.js';

const NOW = new Date('2026-11-21T12:00:00Z');

function problems(value: MesocycleContent, activation = false) {
  const issues = new Issues();
  checkContent(value, issues);
  if (activation) checkReadyToActivate(value, issues);
  return issues.all.map((issue) => `${issue.field}:${issue.rule}`);
}

describe('ficha: caso feliz', () => {
  it('rascunho válido nasce DRAFT, com nome sem espaços nas pontas', () => {
    const mesocycle = Mesocycle.draft({
      id: 'm1',
      ownerId: 't1',
      studentId: 's1',
      content: content(undefined, { name: '  Hipertrofia  ' }),
      now: NOW,
    });

    expect(mesocycle.status).toBe('DRAFT');
    expect(mesocycle.snapshot).toMatchObject({
      name: 'Hipertrofia',
      activatedAt: null,
      createdAt: NOW,
    });
    expect(mesocycle.itemCount).toBe(2);
  });

  it('rascunho pode ter sessão vazia; só a ativação exige exercícios', () => {
    const draft = content([session('Treino A', [])]);

    expect(problems(draft)).toEqual([]);
    expect(problems(draft, true)).toEqual(['sessions[0].items:required']);
  });

  it('ativação exige ao menos uma sessão', () => {
    expect(problems(content([]), true)).toEqual(['sessions:required']);
  });

  it('erro de domínio é 422 com todos os problemas de uma vez', () => {
    const bad = content([session('Treino A', [{ sets: 0, cadence: 'abc' }])], { name: '' });

    expect(() =>
      Mesocycle.draft({ id: 'm1', ownerId: 't', studentId: 's', content: bad, now: NOW }),
    ).toThrow(ValidationError);
    try {
      Mesocycle.draft({ id: 'm1', ownerId: 't', studentId: 's', content: bad, now: NOW });
    } catch (error) {
      expect(error).toMatchObject({ code: 'VALIDATION_ERROR' });
      expect((error as ValidationError).details?.map((detail) => detail.field)).toEqual([
        'name',
        'sessions[0].items[0].sets',
        'sessions[0].items[0].cadence',
      ]);
    }
  });
});

describe('ficha: invariantes', () => {
  it('nome obrigatório e com limite', () => {
    expect(problems(content(undefined, { name: '   ' }))).toEqual(['name:required']);
    expect(problems(content(undefined, { name: 'x'.repeat(121) }))).toEqual(['name:max']);
  });

  it('duração de 1 a 52 semanas e fim depois do início', () => {
    expect(
      problems(content(undefined, { startsOn: day('2026-11-23'), endsOn: day('2026-11-22') })),
    ).toEqual(['endsOn:period']);
    expect(
      problems(content(undefined, { startsOn: day('2026-01-01'), endsOn: day('2027-06-01') })),
    ).toEqual(['endsOn:weeks']);
    expect(
      problems(content(undefined, { startsOn: day('2026-11-23'), endsOn: day('2026-11-23') })),
    ).toEqual([]);
    expect(problems(content(undefined, { startsOn: null, endsOn: null }))).toEqual([]);
  });

  it('no máximo 7 sessões (uma por dia da semana)', () => {
    const eight = Array.from({ length: 8 }, (_, i) => session(`Treino ${i + 1}`));
    expect(problems(content(eight))).toEqual(['sessions:max']);
  });

  it('ordem de sessões e de itens sem buracos nem repetição', () => {
    const sessions = content().sessions.map((entry, index) => ({
      ...entry,
      position: index === 1 ? 3 : 1,
    }));
    expect(problems({ ...content(), sessions })).toEqual(['sessions[1].order:order']);

    const items = [item({ position: 1 }), item({ position: 1 })];
    expect(problems(content([session('A', [], { items })]))).toEqual([
      'sessions[0].items[1].order:order',
    ]);
  });

  it('séries de 1 a 20', () => {
    expect(problems(content([session('A', [{ sets: 0 }])]))).toEqual([
      'sessions[0].items[0].sets:range',
    ]);
    expect(problems(content([session('A', [{ sets: 21 }])]))).toEqual([
      'sessions[0].items[0].sets:range',
    ]);
    expect(problems(content([session('A', [{ sets: 20 }])]))).toEqual([]);
  });

  it('faixa de repetições com mínimo até o máximo; fixa quando iguais', () => {
    expect(problems(content([session('A', [{ repsMin: 12, repsMax: 8 }])]))).toEqual([
      'sessions[0].items[0].repsMax:reps',
    ]);
    expect(problems(content([session('A', [{ repsMin: 10, repsMax: 10 }])]))).toEqual([]);
    expect(problems(content([session('A', [{ repsMin: 0 }])]))).toEqual([
      'sessions[0].items[0].repsMin:range',
    ]);
  });

  it('descanso de 0 a 600 s', () => {
    expect(problems(content([session('A', [{ restSeconds: 601 }])]))).toEqual([
      'sessions[0].items[0].restSeconds:range',
    ]);
    expect(problems(content([session('A', [{ restSeconds: 0 }])]))).toEqual([]);
  });

  it('cadência com 4 caracteres de 0 a 9 ou X', () => {
    expect(problems(content([session('A', [{ cadence: '30X0' }])]))).toEqual([]);
    expect(problems(content([session('A', [{ cadence: '301' }])]))).toEqual([
      'sessions[0].items[0].cadence:cadence',
    ]);
    expect(problems(content([session('A', [{ cadence: null }])]))).toEqual([]);
  });

  it('observação até 300 caracteres', () => {
    expect(problems(content([session('A', [{ note: 'x'.repeat(301) }])]))).toEqual([
      'sessions[0].items[0].note:max',
    ]);
  });

  it('bloco (bi-set) com itens juntos, do mesmo tipo e com pelo menos dois', () => {
    const superset = { key: 'g1', type: 'SUPERSET' as const };
    expect(problems(content([session('A', [{ group: superset }, { group: superset }])]))).toEqual(
      [],
    );
    expect(
      problems(content([session('A', [{ group: superset }, {}, { group: superset }])])),
    ).toEqual(['sessions[0].items[2].group:consecutive']);
    expect(
      problems(
        content([session('A', [{ group: superset }, { group: { key: 'g1', type: 'BISET' } }])]),
      ),
    ).toEqual(['sessions[0].items[1].group:type']);
    expect(problems(content([session('A', [{ group: superset }, {}])]))).toEqual([
      'sessions[0].items[0].group:size',
    ]);
  });

  it('nome da sessão obrigatório', () => {
    expect(problems(content([session(' ')]))).toEqual(['sessions[0].name:required']);
  });

  it('dias entre datas locais não dependem de fuso', () => {
    expect(daysBetween(day('2026-03-07'), day('2026-03-09'))).toBe(2);
  });
});
