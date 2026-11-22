import { Inject, Injectable } from '@nestjs/common';
import { UnitOfWork } from '../../../platform/database/index.js';
import type { AuthenticatedUser } from '../../../shared-kernel/auth/index.js';
import { lineageOf } from '../domain/lineage.js';
import { MesocycleAccess } from './mesocycle-access.js';
import { MESOCYCLE_REPOSITORY, type MesocycleRepository } from './ports/mesocycle.repository.js';

export interface MesocycleVersionView {
  id: string;
  versionNumber: number;
  name: string;
  status: 'DRAFT' | 'ACTIVE' | 'ARCHIVED';
  clonedFromId: string | null;
  createdAt: string;
  activatedAt: string | null;
  archivedAt: string | null;
  /** A ficha consultada. */
  isCurrent: boolean;
}

/**
 * GET /mesocycles/:id/versions: a história da ficha para o mesmo aluno (versões ligadas por
 * "clonado de"), da primeira à mais nova. Cada versão guarda a sua árvore: o que o aluno já
 * executou continua apontando para a versão da época (RN05).
 */
@Injectable()
export class ListVersionsQuery {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(MESOCYCLE_REPOSITORY) private readonly mesocycles: MesocycleRepository,
    private readonly access: MesocycleAccess,
  ) {}

  async execute(user: AuthenticatedUser, mesocycleId: string): Promise<MesocycleVersionView[]> {
    const target = await this.access.assertCanRead(
      user,
      await this.uow.run((tx) => this.mesocycles.findById(tx, mesocycleId)),
    );
    const all = await this.uow.run((tx) =>
      this.mesocycles.listForStudent(tx, target.snapshot.studentId),
    );
    const visible = all
      .map((mesocycle) => mesocycle.snapshot)
      .filter((m) => m.ownerId === target.snapshot.ownerId);
    return lineageOf(mesocycleId, visible).map((m, index) => ({
      id: m.id,
      versionNumber: index + 1,
      name: m.name,
      status: m.status,
      clonedFromId: m.clonedFromId,
      createdAt: m.createdAt.toISOString(),
      activatedAt: m.activatedAt?.toISOString() ?? null,
      archivedAt: m.archivedAt?.toISOString() ?? null,
      isCurrent: m.id === mesocycleId,
    }));
  }
}
