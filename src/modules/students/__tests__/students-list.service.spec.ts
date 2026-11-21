import type { AuthenticatedUser } from '../../../shared-kernel/auth/index.js';
import type { IdentityQueries, StudentCard } from '../../identity/index.js';
import type { LinkingQueries } from '../../linking/index.js';
import { StudentsListService } from '../students-list.service.js';

const trainer: AuthenticatedUser = {
  id: '00000000-0000-7000-8000-00000000000a',
  role: 'TRAINER',
  sessionId: 's1',
};
const otherTrainer: AuthenticatedUser = { ...trainer, id: '00000000-0000-7000-8000-00000000000b' };
const id = (n: number) => `00000000-0000-7000-8000-${String(n).padStart(12, '0')}`;

const card = (n: number, name: string, lastAccessAt: string | null): StudentCard => ({
  id: id(n),
  name,
  timezone: 'America/Sao_Paulo',
  birthDate: null,
  heightCm: null,
  goal: 'Hipertrofia',
  level: null,
  lastAccessAt: lastAccessAt ? new Date(lastAccessAt) : null,
});

const cards = [
  card(1, 'Bruna Lima', '2026-11-20T10:00:00Z'),
  card(2, 'Álvaro Souza', null),
  card(3, 'Carlos Eduardo', '2026-11-21T08:00:00Z'),
  card(4, 'João Pedro', '2026-11-19T08:00:00Z'),
  card(5, 'Aluno de outro', '2026-11-21T09:00:00Z'),
];

function setup() {
  const linksOf: Record<string, number[]> = { [trainer.id]: [1, 2, 3, 4], [otherTrainer.id]: [5] };
  const linking = {
    activeStudentsOf: (trainerId: string) =>
      Promise.resolve(
        (linksOf[trainerId] ?? []).map((n) => ({
          studentId: id(n),
          since: new Date('2026-08-01T12:00:00Z'),
        })),
      ),
  } as unknown as LinkingQueries;
  const identity = {
    getStudentCards: (ids: string[]) =>
      Promise.resolve(new Map(cards.filter((c) => ids.includes(c.id)).map((c) => [c.id, c]))),
  } as unknown as IdentityQueries;
  return new StudentsListService(linking, identity);
}

const names = (items: { name: string }[]) => items.map((item) => item.name);

describe('StudentsListService', () => {
  it('só os alunos com vínculo ativo do treinador logado', async () => {
    const service = setup();

    expect(names((await service.list(trainer, { limit: 20, sort: 'name' })).data)).toEqual([
      'Álvaro Souza',
      'Bruna Lima',
      'Carlos Eduardo',
      'João Pedro',
    ]);
    expect(names((await service.list(otherTrainer, { limit: 20, sort: 'name' })).data)).toEqual([
      'Aluno de outro',
    ]);
  });

  it('busca sem diferenciar acento nem maiúscula', async () => {
    const service = setup();

    expect(
      names((await service.list(trainer, { limit: 20, sort: 'name', search: 'JOAO' })).data),
    ).toEqual(['João Pedro']);
    expect(
      names((await service.list(trainer, { limit: 20, sort: 'name', search: 'alv' })).data),
    ).toEqual(['Álvaro Souza']);
  });

  it('ordena pelo último acesso, do mais recente; quem nunca entrou fica no fim', async () => {
    const service = setup();

    expect(names((await service.list(trainer, { limit: 20, sort: 'lastAccessAt' })).data)).toEqual([
      'Carlos Eduardo',
      'Bruna Lima',
      'João Pedro',
      'Álvaro Souza',
    ]);
  });

  it('filtra por status (provisório: com vínculo ativo, todos ACTIVE)', async () => {
    const service = setup();

    expect(
      (await service.list(trainer, { limit: 20, sort: 'name', status: 'ACTIVE' })).data,
    ).toHaveLength(4);
    expect(
      (await service.list(trainer, { limit: 20, sort: 'name', status: 'INACTIVE' })).data,
    ).toEqual([]);
  });

  it('pagina por cursor sem repetir nem pular, nas duas ordenações', async () => {
    const service = setup();
    for (const sort of ['name', 'lastAccessAt'] as const) {
      const seen: string[] = [];
      let cursor: string | undefined;
      do {
        const page = await service.list(trainer, { limit: 3, sort, cursor });
        seen.push(...names(page.data));
        cursor = page.page.nextCursor ?? undefined;
      } while (cursor);
      expect(seen).toEqual(names((await service.list(trainer, { limit: 20, sort })).data));
    }
  });
});
