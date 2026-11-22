import { Inject, Injectable } from '@nestjs/common';
import { UnitOfWork } from '../../../platform/database/index.js';
import { estimatedMinutes } from '../domain/estimated-time.js';
import type { Mesocycle, MesocycleStatus } from '../domain/mesocycle.js';
import type { PrescribedItem } from '../domain/prescribed-item.js';
import { MESOCYCLE_REPOSITORY, type MesocycleRepository } from './ports/mesocycle.repository.js';

/** A sessão prescrita como a execução precisa dela (API pública do módulo). */
export interface PrescribedSessionInfo {
  prescribedSessionId: string;
  name: string;
  subtitle: string | null;
  order: number;
  estimatedMinutes: number;
  mesocycleId: string;
  mesocycleName: string;
  mesocycleStatus: MesocycleStatus;
  /** Quem prescreveu: aprova as alternativas que valem na troca. */
  ownerId: string;
  studentId: string;
  items: (Omit<PrescribedItem, 'id' | 'position'> & {
    prescribedItemId: string;
    order: number;
  })[];
}

export interface ActivePlanInfo {
  mesocycleId: string;
  mesocycleName: string;
  /** Muda a cada nova versão salva da ficha (o app baixa de novo quando muda). */
  version: number;
  sessions: PrescribedSessionInfo[];
}

function sessionsOf(mesocycle: Mesocycle): PrescribedSessionInfo[] {
  const m = mesocycle.snapshot;
  return m.sessions.map((session) => ({
    prescribedSessionId: session.id,
    name: session.name,
    subtitle: session.subtitle,
    order: session.position,
    estimatedMinutes: estimatedMinutes(session),
    mesocycleId: m.id,
    mesocycleName: m.name,
    mesocycleStatus: m.status,
    ownerId: m.ownerId,
    studentId: m.studentId,
    items: session.items.map(({ id, position, ...item }) => ({
      ...item,
      prescribedItemId: id,
      order: position,
    })),
  }));
}

/** Leituras da prescrição para a execução (execution → prescription, nunca o contrário). */
@Injectable()
export class PrescribedSessionQuery {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(MESOCYCLE_REPOSITORY) private readonly mesocycles: MesocycleRepository,
  ) {}

  /**
   * A sessão prescrita, se é do aluno e de uma ficha que já foi ativada (ativa ou arquivada: um
   * treino feito offline continua valendo depois que a ficha muda). Rascunho não se executa.
   */
  async forStudent(
    studentId: string,
    prescribedSessionId: string,
  ): Promise<PrescribedSessionInfo | null> {
    const mesocycle = await this.uow.run((tx) =>
      this.mesocycles.findByPrescribedSessionId(tx, prescribedSessionId),
    );
    if (!mesocycle) return null;
    const m = mesocycle.snapshot;
    if (m.studentId !== studentId || m.status === 'DRAFT') return null;
    return sessionsOf(mesocycle).find((s) => s.prescribedSessionId === prescribedSessionId) ?? null;
  }

  /** A ficha ACTIVE do aluno com as sessões na ordem da rotação, ou null. */
  async activeForStudent(studentId: string): Promise<ActivePlanInfo | null> {
    const [active] = await this.uow.run((tx) =>
      this.mesocycles.listForStudent(tx, studentId, 'ACTIVE'),
    );
    if (!active) return null;
    return {
      mesocycleId: active.id,
      mesocycleName: active.snapshot.name,
      version: active.snapshot.version,
      sessions: sessionsOf(active),
    };
  }

  /** Nome de cada sessão prescrita, para o histórico ("Treino A"). */
  sessionNames(ids: string[]): Promise<Map<string, string>> {
    const unique = [...new Set(ids)];
    if (unique.length === 0) return Promise.resolve(new Map<string, string>());
    return this.uow.run((tx) => this.mesocycles.sessionNames(tx, unique));
  }

  /** Ficha ativa de cada aluno (id, nome e fim), para o painel do treinador. */
  activeMesocyclesOf(
    studentIds: string[],
  ): Promise<{ id: string; studentId: string; name: string; endsOn: string | null }[]> {
    if (studentIds.length === 0) return Promise.resolve([]);
    return this.uow.run((tx) => this.mesocycles.listActiveOf(tx, studentIds));
  }
}
