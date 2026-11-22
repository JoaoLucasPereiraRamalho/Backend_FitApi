import { FixedClock } from '../../../platform/clock-and-ids/index.js';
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
  card(6, 'Encerrado Recente', '2026-11-14T09:00:00Z'),
];

function setup() {
  const linksOf: Record<string, number[]> = { [trainer.id]: [1, 2, 3, 4], [otherTrainer.id]: [5] };
  const linking = {
    recentlyEndedStudentsOf: (trainerId: string, since: Date) =>
      Promise.resolve(
        trainerId === trainer.id && since <= new Date('2026-11-15T12:00:00Z')
          ? [
              {
                studentId: id(6),
                since: new Date('2026-06-01T12:00:00Z'),
                endedAt: new Date('2026-11-15T12:00:00Z'),
              },
            ]
          : [],
      ),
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
    getStudentStatusSettings: () =>
      Promise.resolve({ studentInactiveAfterDays: 7, endedLinksVisibleDays: 90 }),
  } as unknown as IdentityQueries;
  return new StudentsListService(
    linking,
    identity,
    new FixedClock(new Date('2026-11-21T12:00:00Z')),
  );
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

  it('status provisório: sem acesso há mais de 7 dias fica INACTIVE', async () => {
    const service = setup();
    const all = (await service.list(trainer, { limit: 20, sort: 'name' })).data;

    expect(Object.fromEntries(all.map((item) => [item.name, item.status]))).toEqual({
      'Álvaro Souza': 'INACTIVE',
      'Bruna Lima': 'ACTIVE',
      'Carlos Eduardo': 'ACTIVE',
      'João Pedro': 'ACTIVE',
    });
    expect(
      names((await service.list(trainer, { limit: 20, sort: 'name', status: 'ACTIVE' })).data),
    ).toEqual(['Bruna Lima', 'Carlos Eduardo', 'João Pedro']);
  });

  it('inativos incluem o vínculo encerrado recente, marcado como ENDED', async () => {
    const service = setup();

    const inactive = (await service.list(trainer, { limit: 20, sort: 'name', status: 'INACTIVE' }))
      .data;

    expect(inactive.map((item) => [item.name, item.linkStatus])).toEqual([
      ['Álvaro Souza', 'ACTIVE'],
      ['Encerrado Recente', 'ENDED'],
    ]);
    expect(inactive[1]).toMatchObject({
      linkEndedAt: '2026-11-15T12:00:00.000Z',
      status: 'INACTIVE',
    });
    expect(names((await service.list(trainer, { limit: 20, sort: 'name' })).data)).not.toContain(
      'Encerrado Recente',
    );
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
