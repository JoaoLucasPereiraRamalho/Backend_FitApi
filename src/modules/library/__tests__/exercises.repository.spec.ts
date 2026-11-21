import { exerciseWhere } from '../exercises.repository.js';

const base = { viewerId: 'u1', limit: 20 } as const;

describe('exerciseWhere', () => {
  it('ALL vê os base e os do próprio usuário, sem os excluídos', () => {
    expect(exerciseWhere({ ...base, scope: 'ALL' })).toEqual({
      AND: [{ deletedAt: null }, { OR: [{ ownerId: null }, { ownerId: 'u1' }] }],
    });
  });

  it('busca sem diferenciar maiúsculas e cursor por (nome, id)', () => {
    const where = exerciseWhere({
      ...base,
      scope: 'BASE',
      search: 'supino',
      muscleGroup: 'CHEST',
      after: { name: 'Supino reto', id: 'x' },
    });

    expect(where.AND).toEqual([
      { deletedAt: null },
      { ownerId: null },
      { name: { contains: 'supino', mode: 'insensitive' } },
      { muscleGroupKey: 'CHEST' },
      { OR: [{ name: { gt: 'Supino reto' } }, { name: 'Supino reto', id: { gt: 'x' } }] },
    ]);
  });
});
