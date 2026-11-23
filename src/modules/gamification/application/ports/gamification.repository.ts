import type { TransactionContext } from '../../../../platform/database/index.js';
import type { LocalDate } from '../../../../shared-kernel/types/index.js';
import type { BadgeAward, BadgeDefinition, TrainingDay, WeekProgress } from '../../domain/model.js';

/** Semana gravada (week_progress). closedAt: quando o weekly-close fechou a semana. */
export interface StoredWeek {
  weekStart: LocalDate;
  trainedDays: number;
  goalDays: number;
  completedAt: Date | null;
  closedAt: Date | null;
}

/** Resultado do último recálculo (gamification_states). */
export interface GamificationState {
  currentStreak: number;
  bestStreak: number;
  completedWeeks: number;
  countedSessions: number;
  totalVolumeKg: number;
  closedThrough: LocalDate | null;
  streakAtRiskNotifiedOn: LocalDate | null;
  recalculatedAt: Date;
}

/** Tabelas da gamificação. Recebe a transação do caso de uso e nunca abre outra. */
export interface GamificationRepository {
  /**
   * Serializa os recálculos do mesmo aluno até o fim da transação (o gancho da sessão e os jobs
   * podem chegar juntos).
   */
  lockStudent(tx: TransactionContext, studentId: string): Promise<void>;
  badgeCatalog(tx: TransactionContext): Promise<BadgeDefinition[]>;
  awardsOf(tx: TransactionContext, studentId: string): Promise<BadgeAward[]>;
  /** Insere só os que o aluno ainda não tem; devolve as chaves gravadas agora. */
  insertAwards(tx: TransactionContext, studentId: string, awards: BadgeAward[]): Promise<string[]>;
  /**
   * Atualiza origem e evidência de badges que o aluno já tem (a data da conquista não muda). Assim
   * a origem é sempre o primeiro fato que atingiu o critério, seja qual for a ordem de chegada.
   */
  refreshAwardOrigins(
    tx: TransactionContext,
    studentId: string,
    awards: Pick<BadgeAward, 'badgeKey' | 'origin' | 'evidence'>[],
  ): Promise<void>;
  /**
   * Alunos com semana ainda não fechada antes de `before` (closedThrough menor), em ordem de id,
   * depois de `after`.
   */
  statesToClose(
    tx: TransactionContext,
    before: LocalDate,
    after: string | null,
    limit: number,
  ): Promise<{ studentId: string; closedThrough: LocalDate | null }[]>;
  /** Alunos com sequência ativa, em ordem de id, depois de `after`. */
  statesWithStreak(
    tx: TransactionContext,
    after: string | null,
    limit: number,
  ): Promise<{ studentId: string; streakAtRiskNotifiedOn: LocalDate | null }[]>;
  /** Leituras em lote para a carteira do treinador (sem uma consulta por aluno). */
  statesOf(tx: TransactionContext, studentIds: string[]): Promise<Map<string, GamificationState>>;
  awardsOfMany(tx: TransactionContext, studentIds: string[]): Promise<Map<string, BadgeAward[]>>;
  weeksSince(
    tx: TransactionContext,
    studentIds: string[],
    from: LocalDate,
  ): Promise<Map<string, StoredWeek[]>>;
  stateOf(tx: TransactionContext, studentId: string): Promise<GamificationState | null>;
  saveState(tx: TransactionContext, studentId: string, state: GamificationState): Promise<void>;
  weeksOf(tx: TransactionContext, studentId: string): Promise<StoredWeek[]>;
  /** Regrava os dias do aluno: os que não existem mais nos fatos saem. */
  replaceDays(
    tx: TransactionContext,
    studentId: string,
    days: TrainingDay[],
    at: Date,
  ): Promise<void>;
  /** Grava o dia (ou o remove, quando não há mais sessão nele). */
  saveDay(
    tx: TransactionContext,
    studentId: string,
    localDate: LocalDate,
    day: TrainingDay | null,
    at: Date,
  ): Promise<void>;
  daysOf(
    tx: TransactionContext,
    studentId: string,
    range: { from: LocalDate; to: LocalDate },
  ): Promise<TrainingDay[]>;
  /**
   * Grava as semanas calculadas. Semana gravada que ficou sem dias (sessão excluída) volta a zero,
   * mas a linha fica: o fechamento dela já aconteceu.
   */
  saveWeeks(
    tx: TransactionContext,
    studentId: string,
    weeks: WeekProgress[],
    context: { timezone: string; at: Date },
  ): Promise<void>;
  /** Marca a semana como fechada (cria a linha zerada se o aluno não treinou nela). */
  closeWeek(
    tx: TransactionContext,
    studentId: string,
    week: { weekStart: LocalDate; goalDays: number; timezone: string; at: Date },
  ): Promise<void>;
}

export const GAMIFICATION_REPOSITORY = Symbol('GAMIFICATION_REPOSITORY');
