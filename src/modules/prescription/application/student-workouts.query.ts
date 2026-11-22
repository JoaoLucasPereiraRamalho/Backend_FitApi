import { Inject, Injectable } from '@nestjs/common';
import { UnitOfWork } from '../../../platform/database/index.js';
import type { AuthenticatedUser } from '../../../shared-kernel/auth/index.js';
import { NotFoundError } from '../../../shared-kernel/errors/index.js';
import { estimatedMinutes } from '../domain/estimated-time.js';
import type { Mesocycle } from '../domain/mesocycle.js';
import type { PrescribedSession } from '../domain/prescribed-session.js';
import { MesocycleViews, type MesocycleItemView, type MesocycleView } from './mesocycle-view.js';
import { MESOCYCLE_REPOSITORY, type MesocycleRepository } from './ports/mesocycle.repository.js';

export interface WorkoutSummaryView {
  prescribedSessionId: string;
  name: string;
  subtitle: string | null;
  order: number;
  estimatedMinutes: number;
  exerciseCount: number;
}

export interface WorkoutView extends WorkoutSummaryView {
  mesocycleId: string;
  mesocycleName: string;
  items: MesocycleItemView[];
}

const normalize = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLocaleLowerCase('pt-BR');

function summaryOf(session: PrescribedSession): WorkoutSummaryView {
  return {
    prescribedSessionId: session.id,
    name: session.name,
    subtitle: session.subtitle,
    order: session.position,
    estimatedMinutes: estimatedMinutes(session),
    exerciseCount: session.items.length,
  };
}

/**
 * O treino do ponto de vista do aluno (RF-M13): só a ficha ACTIVE dele. Sem ficha ativa a
 * resposta é vazia, não erro; sessão de outra ficha ou de outro aluno é 404.
 */
@Injectable()
export class StudentWorkoutsQuery {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(MESOCYCLE_REPOSITORY) private readonly mesocycles: MesocycleRepository,
    private readonly views: MesocycleViews,
  ) {}

  /** GET /me/mesocycle/active */
  async active(user: AuthenticatedUser): Promise<MesocycleView | null> {
    const mesocycle = await this.activeOf(user);
    return mesocycle ? this.views.detail(mesocycle) : null;
  }

  /** GET /me/workouts?search= */
  async list(user: AuthenticatedUser, search?: string): Promise<WorkoutSummaryView[]> {
    const mesocycle = await this.activeOf(user);
    if (!mesocycle) return [];
    const term = search?.trim() ? normalize(search.trim()) : null;
    return mesocycle.snapshot.sessions
      .filter(
        (session) =>
          !term ||
          normalize(session.name).includes(term) ||
          normalize(session.subtitle ?? '').includes(term),
      )
      .map(summaryOf);
  }

  /** GET /me/workouts/:prescribedSessionId */
  async detail(user: AuthenticatedUser, prescribedSessionId: string): Promise<WorkoutView> {
    const mesocycle = await this.activeOf(user);
    const session = mesocycle?.snapshot.sessions.find((s) => s.id === prescribedSessionId);
    if (!mesocycle || !session) throw new NotFoundError();
    const view = await this.views.detail(mesocycle);
    const sessionView = view.sessions.find((s) => s.prescribedSessionId === session.id);
    return {
      ...summaryOf(session),
      mesocycleId: mesocycle.id,
      mesocycleName: mesocycle.snapshot.name,
      items: sessionView?.items ?? [],
    };
  }

  private async activeOf(user: AuthenticatedUser): Promise<Mesocycle | null> {
    const [active] = await this.uow.run((tx) =>
      this.mesocycles.listForStudent(tx, user.id, 'ACTIVE'),
    );
    return active ?? null;
  }
}
