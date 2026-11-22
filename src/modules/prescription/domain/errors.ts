import { DomainError } from '../../../shared-kernel/errors/index.js';
import type { MesocycleStatus } from './mesocycle.js';

/** RN05: ficha ativa ou arquivada não muda; alterar é criar nova versão (clone) e ativar. */
export class MesocycleNotEditableError extends DomainError {
  constructor(status: MesocycleStatus) {
    super(
      'MESOCYCLE_NOT_EDITABLE',
      'Só rascunhos podem ser editados; para alterar, crie uma nova versão (clone).',
      [{ status, newVersion: 'POST /mesocycles/{id}/clone' }],
    );
  }
}

export class InvalidMesocycleTransitionError extends DomainError {
  constructor(from: MesocycleStatus, to: MesocycleStatus | 'DELETED') {
    super('MESOCYCLE_INVALID_TRANSITION', `A ficha ${from} não pode ir para ${to}.`, [
      { from, to },
    ]);
  }
}

/** Outra aba salvou o rascunho depois da leitura: quem chegou depois recarrega. */
export class VersionConflictError extends DomainError {
  constructor(current: number) {
    super('VERSION_CONFLICT', 'A ficha foi alterada em outro lugar; recarregue antes de salvar.', [
      { currentVersion: current },
    ]);
  }
}
