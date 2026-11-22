import type { TransactionContext } from '../../../../platform/database/index.js';
import type { Mesocycle } from '../../domain/mesocycle.js';

/**
 * Persistência da ficha inteira (mesociclo + sessões + itens). Porta porque os casos de uso são
 * testados com fake em memória; a implementação com Prisma fica em infrastructure/.
 */
export interface MesocycleRepository {
  findById(tx: TransactionContext, id: string): Promise<Mesocycle | null>;
  /** A ficha ACTIVE do aluno, travada para atualização (ativações simultâneas esperam). */
  findActiveForStudent(tx: TransactionContext, studentId: string): Promise<Mesocycle | null>;
  /**
   * Grava a raiz e, em rascunho, troca a árvore de sessões e itens inteira. Ficha ativa ou
   * arquivada só muda de estado: as sessões que o aluno já executou seguem apontando para as
   * mesmas sessões prescritas (RN05).
   */
  save(tx: TransactionContext, mesocycle: Mesocycle): Promise<void>;
  delete(tx: TransactionContext, id: string): Promise<void>;
}

export const MESOCYCLE_REPOSITORY = Symbol('MESOCYCLE_REPOSITORY');
