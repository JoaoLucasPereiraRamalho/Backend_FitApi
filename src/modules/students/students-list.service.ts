import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../../platform/clock-and-ids/index.js';
import { z } from 'zod';
import type { AuthenticatedUser } from '../../shared-kernel/auth/index.js';
import {
  decodeCursor,
  encodeCursor,
  paged,
  type PageEnvelope,
} from '../../shared-kernel/http/index.js';
import { IdentityQueries } from '../identity/index.js';
import { LinkingQueries } from '../linking/index.js';
import type { ListStudentsQuery } from './schemas/students-list.schema.js';
import { StudentRoster } from './student-roster.js';
import type { StudentStatus, StudentStatusReason } from './student-status.js';

export interface StudentListItem {
  id: string;
  name: string;
  avatarUrl: string | null;
  goal: string | null;
  /** Regra única do status (student-status.ts), pelo último treino e RPE alto recente. */
  status: StudentStatus;
  statusReason: StudentStatusReason;
  lastWorkoutAt: string | null;
  lastAccessAt: string | null;
  linkedSince: string;
  /** ENDED: vínculo encerrado recentemente; aparece só no filtro de inativos, sem perfil. */
  linkStatus: 'ACTIVE' | 'ENDED';
  linkEndedAt: string | null;
}

const cursorSchema = z.object({
  sort: z.enum(['name', 'lastAccessAt', 'lastWorkoutAt', 'status']),
  key: z.string(),
  id: z.uuid(),
});

/** Sem acentos e minúsculas, para buscar "joao" e achar "João". */
const normalize = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();

/**
 * Chave de ordenação comparável como texto: nome normalizado, ou último acesso do mais recente
 * para o mais antigo (quem nunca entrou fica no fim).
 */
const STATUS_ORDER: Record<StudentStatus, string> = { ALERT: '0', INACTIVE: '1', ACTIVE: '2' };

function sortKey(item: StudentListItem, sort: ListStudentsQuery['sort']): string {
  if (sort === 'name') return normalize(item.name);
  // Alertas primeiro, depois inativos e ativos; dentro de cada um, por nome.
  if (sort === 'status') return `${STATUS_ORDER[item.status]}${normalize(item.name)}`;
  const instant = sort === 'lastWorkoutAt' ? item.lastWorkoutAt : item.lastAccessAt;
  const time = instant ? Date.parse(instant) : 0;
  return String(9_999_999_999_999 - time).padStart(13, '0');
}

/**
 * Carteira do treinador: alunos com vínculo ativo dele e, no filtro de inativos, também os de
 * vínculo encerrado há poucos dias (endedLinksVisibleDays), para o histórico (RN02). A lista junta os vínculos (linking) e
 * os perfis (identity) pelas APIs públicas e filtra, ordena e pagina em memória; com carteiras de
 * dezenas a poucas centenas de alunos isso é barato e evita ler tabelas de outros módulos.
 */
@Injectable()
export class StudentsListService {
  constructor(
    private readonly linking: LinkingQueries,
    private readonly identity: IdentityQueries,
    private readonly roster: StudentRoster,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async list(
    trainer: AuthenticatedUser,
    query: ListStudentsQuery,
  ): Promise<PageEnvelope<StudentListItem>> {
    const now = this.clock.now();
    const settings = await this.identity.getStudentStatusSettings();
    const active = await this.linking.activeStudentsOf(trainer.id);
    const ended =
      query.status === 'INACTIVE'
        ? await this.linking.recentlyEndedStudentsOf(
            trainer.id,
            new Date(now.getTime() - settings.endedLinksVisibleDays * 86_400_000),
          )
        : [];
    const links = [...active.map((link) => ({ ...link, endedAt: null as Date | null })), ...ended];
    const cards = await this.identity.getStudentCards(links.map((link) => link.studentId));
    const search = query.search ? normalize(query.search) : '';
    const statuses = await this.roster.statusesOf(
      links.flatMap((link) => {
        const card = cards.get(link.studentId);
        return card
          ? [
              {
                id: card.id,
                timezone: card.timezone,
                linkedSince: link.since,
                linkActive: link.endedAt === null,
              },
            ]
          : [];
      }),
    );

    const items = links
      .flatMap((link): StudentListItem[] => {
        const card = cards.get(link.studentId);
        if (!card) return [];
        return [
          {
            id: card.id,
            name: card.name,
            avatarUrl: null,
            goal: card.goal,
            status: statuses.get(card.id)?.status ?? 'INACTIVE',
            statusReason: statuses.get(card.id)?.reason ?? null,
            lastWorkoutAt: statuses.get(card.id)?.lastWorkoutAt?.toISOString() ?? null,
            lastAccessAt: card.lastAccessAt?.toISOString() ?? null,
            linkedSince: link.since.toISOString(),
            linkStatus: link.endedAt === null ? 'ACTIVE' : 'ENDED',
            linkEndedAt: link.endedAt?.toISOString() ?? null,
          },
        ];
      })
      .filter((item) => !search || normalize(item.name).includes(search))
      .filter((item) => !query.status || item.status === query.status)
      .map((item) => ({ item, key: sortKey(item, query.sort) }))
      .sort((a, b) =>
        a.key === b.key ? (a.item.id < b.item.id ? -1 : 1) : a.key < b.key ? -1 : 1,
      );

    const after = query.cursor ? decodeCursor(query.cursor, cursorSchema) : undefined;
    const start =
      after && after.sort === query.sort
        ? items.findIndex(
            ({ key, item }) => key > after.key || (key === after.key && item.id > after.id),
          )
        : 0;
    const visible = start === -1 ? [] : items.slice(start, start + query.limit);
    const hasMore = start !== -1 && start + query.limit < items.length;
    const last = visible.at(-1);
    return paged(
      visible.map(({ item }) => item),
      {
        limit: query.limit,
        hasMore,
        nextCursor:
          hasMore && last
            ? encodeCursor({ sort: query.sort, key: last.key, id: last.item.id })
            : null,
      },
    );
  }
}
