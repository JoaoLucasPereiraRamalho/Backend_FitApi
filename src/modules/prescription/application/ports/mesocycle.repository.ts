import type { TransactionContext } from '../../../../platform/database/index.js';
import type { Mesocycle, MesocycleStatus } from '../../domain/mesocycle.js';

/**
 * Persistência da ficha inteira (mesociclo + sessões + itens). Porta porque os casos de uso são
 * testados com fake em memória; a implementação com Prisma fica em infrastructure/.
 */
export interface MesocycleRepository {
  findById(tx: TransactionContext, id: string): Promise<Mesocycle | null>;
  /** Nome das sessões prescritas por id. */
  sessionNames(tx: TransactionContext, ids: string[]): Promise<Map<string, string>>;
  /** A ficha que contém a sessão prescrita (qualquer estado). */
  findByPrescribedSessionId(
    tx: TransactionContext,
    prescribedSessionId: string,
  ): Promise<Mesocycle | null>;
  /** Igual a `findById`, mas trava a linha até o fim da transação (edição e ativação). */
  findByIdForUpdate(tx: TransactionContext, id: string): Promise<Mesocycle | null>;
  /** Fichas do aluno (todas as versões), mais novas primeiro; sem as sessões. */
  listForStudent(
    tx: TransactionContext,
    studentId: string,
    status?: MesocycleStatus,
  ): Promise<Mesocycle[]>;
  /** Fichas ACTIVE destes alunos, sem as sessões (painel do treinador). */
  listActiveOf(
    tx: TransactionContext,
    studentIds: string[],
  ): Promise<{ id: string; studentId: string; name: string; endsOn: string | null }[]>;
  /** A ficha ACTIVE do aluno, travada para atualização (ativações simultâneas esperam). */
  findActiveForStudent(tx: TransactionContext, studentId: string): Promise<Mesocycle | null>;
  /**
   * Grava a raiz e, em rascunho, troca a árvore de sessões e itens inteira. Ficha ativa ou
   * arquivada só muda de estado: as sessões que o aluno já executou seguem apontando para as
   * mesmas sessões prescritas (RN05).
   */
  save(tx: TransactionContext, mesocycle: Mesocycle): Promise<void>;
  delete(tx: TransactionContext, id: string): Promise<void>;
  /** Fichas ACTIVE que usam o exercício (impede arquivá-lo na biblioteca, RN05). */
  activeUsingExercise(
    tx: TransactionContext,
    exerciseId: string,
  ): Promise<{ mesocycleId: string; mesocycleName: string; studentId: string }[]>;
}

export const MESOCYCLE_REPOSITORY = Symbol('MESOCYCLE_REPOSITORY');
