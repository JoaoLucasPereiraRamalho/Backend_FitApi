import { Mesocycle } from '../domain/mesocycle.js';
import {
  toDomain,
  toRootRow,
  toTreeRows,
  type MesocycleRow,
} from '../infrastructure/mappers/mesocycle.mapper.js';
import { content, session } from './fixtures.js';

const NOW = new Date('2026-11-21T12:00:00Z');

describe('mapper da ficha', () => {
  it('ida e volta preserva a árvore, a ordem, os blocos e as datas locais', () => {
    const superset = { key: 'g1', type: 'SUPERSET' as const };
    const original = Mesocycle.draft({
      id: 'm1',
      ownerId: 't1',
      studentId: 's1',
      content: content([
        session('Treino A', [{ cadence: '30X0' }, { group: superset }, { group: superset }]),
        session('Treino B', [{ note: 'Controle a descida.' }]),
      ]),
      now: NOW,
    });

    const root = toRootRow(original);
    const tree = toTreeRows(original);
    const row = {
      ...root,
      sessions: tree.sessions.map((s) => ({
        ...s,
        items: tree.items.filter((i) => i.sessionId === s.id),
      })),
    } as unknown as MesocycleRow;

    expect(root.startsOn).toEqual(new Date('2026-11-23T00:00:00Z'));
    expect(toDomain(row).snapshot).toEqual(original.snapshot);
    expect(tree.items.filter((i) => i.groupKey === 'g1')).toHaveLength(2);
  });
});
