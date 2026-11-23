import type { LocalDate } from '../../../shared-kernel/types/index.js';
import { editableUntil, isWithinEditWindow } from './edit-window.js';
import { SessionEditWindowExpiredError, SessionNotInProgressError } from './errors.js';
import { checkSet, type ExecutedSet } from './executed-set.js';
import { EXECUTION_LIMITS as L } from './limits.js';
import { sessionVolumeKg } from './session-volume.js';
import { Issues } from './validation.js';

export type ExecutedSessionStatus = 'IN_PROGRESS' | 'FINISHED';
export type SessionClosedBy = 'STUDENT' | 'SYSTEM';
export type ExecutedItemStatus = 'DONE' | 'PARTIAL' | 'SKIPPED' | 'SUBSTITUTED' | 'PENDING';

/** O que a sessão prescrita permite (lido da prescrição; a execução nunca copia a ficha, RN05). */
export interface SessionPlan {
  prescribedSessionId: string;
  items: {
    prescribedItemId: string;
    exerciseId: string;
    sets: number;
    /** Alternativas aprovadas na biblioteca para a troca. */
    alternativeIds: readonly string[];
  }[];
}

/** O que o aluno fez com o exercício além das séries. */
export interface ExecutedItemState {
  prescribedItemId: string;
  skipped: boolean;
  substituteExerciseId: string | null;
  note: string | null;
}

export interface SessionTotals {
  durationSeconds: number;
  volumeKg: number;
  completedSets: number;
  prescribedSets: number;
}

export interface ExecutedSessionProps {
  id: string;
  studentId: string;
  prescribedSessionId: string;
  status: ExecutedSessionStatus;
  startedAt: Date;
  lastActivityAt: Date;
  finishedAt: Date | null;
  /** Quando o servidor recebeu a finalização (sincronização tardia decide por este instante). */
  finishReceivedAt: Date | null;
  closedBy: SessionClosedBy | null;
  /** Fuso do aluno no início; localDate é o dia em que começou (ERS 5.5). */
  timezone: string;
  localDate: LocalDate;
  rpe: number | null;
  totals: SessionTotals | null;
  /** O que a gamificação decidiu ao finalizar (null até ela avaliar). */
  gamification: { counted: boolean; reason: string | null } | null;
  deletedAt: Date | null;
  items: ExecutedItemState[];
  sets: ExecutedSet[];
  createdAt: Date;
  updatedAt: Date;
}

/** Relógio da operação e janela de edição (sessionEditWindowHours). */
export interface EditContext {
  now: Date;
  editWindowHours: number;
}

const MINUTE_MS = 60_000;
const notInFuture = (instant: Date, now: Date) =>
  instant.getTime() <= now.getTime() + L.clockSkewMinutes * MINUTE_MS;

export class ExecutedSession {
  private constructor(private props: ExecutedSessionProps) {}

  /** SESSION_START: o id vem do aparelho; o dia local é calculado no servidor com o fuso do aluno. */
  static start(input: {
    id: string;
    studentId: string;
    plan: SessionPlan;
    startedAt: Date;
    timezone: string;
    localDate: LocalDate;
    now: Date;
  }): ExecutedSession {
    const issues = new Issues();
    if (!notInFuture(input.startedAt, input.now)) {
      issues.add('occurredAt', 'future', 'O início não pode estar no futuro.');
    }
    issues.throwIfAny();
    return new ExecutedSession({
      id: input.id,
      studentId: input.studentId,
      prescribedSessionId: input.plan.prescribedSessionId,
      status: 'IN_PROGRESS',
      startedAt: input.startedAt,
      lastActivityAt: input.startedAt,
      finishedAt: null,
      finishReceivedAt: null,
      closedBy: null,
      timezone: input.timezone,
      localDate: input.localDate,
      rpe: null,
      totals: null,
      gamification: null,
      deletedAt: null,
      items: [],
      sets: [],
      createdAt: input.now,
      updatedAt: input.now,
    });
  }

  static restore(props: ExecutedSessionProps): ExecutedSession {
    return new ExecutedSession(props);
  }

  get id(): string {
    return this.props.id;
  }

  get snapshot(): Readonly<ExecutedSessionProps> {
    return this.props;
  }

  get inProgress(): boolean {
    return this.props.status === 'IN_PROGRESS';
  }

  /** null enquanto em andamento. */
  editableUntil(windowHours: number): Date | null {
    return this.props.finishedAt ? editableUntil(this.props.finishedAt, windowHours) : null;
  }

  /** SET_UPSERT: cria ou corrige uma série; finalizada, só dentro da janela e com totais refeitos. */
  upsertSet(set: ExecutedSet, plan: SessionPlan, ctx: EditContext): void {
    this.assertEditable(ctx);
    const issues = new Issues();
    const item = plan.items.find((i) => i.prescribedItemId === set.prescribedItemId);
    if (!item) {
      issues.add('prescribedItemId', 'session', 'Este exercício não faz parte da sessão.');
    } else {
      const done = this.itemState(item.prescribedItemId)?.substituteExerciseId ?? item.exerciseId;
      if (set.exerciseId !== done) {
        issues.add(
          'exerciseId',
          'item',
          'A série precisa ser do exercício prescrito ou do substituto.',
        );
      }
    }
    checkSet(set, issues);
    if (set.completedAt.getTime() < this.props.startedAt.getTime()) {
      issues.add('completedAt', 'before-start', 'A série não pode ser anterior ao início.');
    } else if (!notInFuture(set.completedAt, ctx.now)) {
      issues.add('completedAt', 'future', 'A série não pode estar no futuro.');
    }
    issues.throwIfAny();

    const others = this.props.sets.filter((existing) => existing.id !== set.id);
    this.props.sets = [...others, { ...set }].sort(bySetOrder);
    if (set.completedAt > this.props.lastActivityAt) this.props.lastActivityAt = set.completedAt;
    this.touch(ctx.now, plan);
  }

  /** SET_DELETE: apagar o que não existe não é erro (o reenvio pode chegar depois). */
  deleteSet(setId: string, plan: SessionPlan, ctx: EditContext): void {
    this.assertEditable(ctx);
    this.props.sets = this.props.sets.filter((set) => set.id !== setId);
    this.touch(ctx.now, plan);
  }

  /** EXERCISE_NOTE: observação para o treinador; vale também depois de finalizar, na janela. */
  note(prescribedItemId: string, text: string, plan: SessionPlan, ctx: EditContext): void {
    this.assertEditable(ctx);
    const issues = new Issues();
    this.checkItem(plan, prescribedItemId, issues);
    const trimmed = text.trim();
    if (trimmed.length > L.noteMaxLength) {
      issues.add('text', 'max', `Observação com até ${L.noteMaxLength} caracteres.`);
    }
    issues.throwIfAny();
    this.updateItem(prescribedItemId, { note: trimmed === '' ? null : trimmed });
    this.props.updatedAt = ctx.now;
  }

  /** EXERCISE_SKIP: marca como não realizado (as séries já feitas continuam). */
  skip(prescribedItemId: string, plan: SessionPlan, now: Date): void {
    this.assertInProgress();
    const issues = new Issues();
    this.checkItem(plan, prescribedItemId, issues);
    issues.throwIfAny();
    this.updateItem(prescribedItemId, { skipped: true });
    this.touchActivity(now);
  }

  /** EXERCISE_SUBSTITUTE: só por alternativa aprovada; trocar de volta pelo prescrito desfaz. */
  substitute(prescribedItemId: string, exerciseId: string, plan: SessionPlan, now: Date): void {
    this.assertInProgress();
    const issues = new Issues();
    const item = this.checkItem(plan, prescribedItemId, issues);
    if (item && exerciseId !== item.exerciseId && !item.alternativeIds.includes(exerciseId)) {
      issues.add(
        'substituteExerciseId',
        'alternative',
        'Só é possível trocar por uma alternativa aprovada pelo treinador.',
      );
    }
    issues.throwIfAny();
    this.updateItem(prescribedItemId, {
      substituteExerciseId: item && exerciseId === item.exerciseId ? null : exerciseId,
      skipped: false,
    });
    this.touchActivity(now);
  }

  /** SESSION_FINISH: fecha com o esforço percebido e grava os totais calculados aqui. */
  finish(input: { at: Date; rpe: number; plan: SessionPlan; now: Date }): SessionTotals {
    this.assertInProgress();
    const issues = new Issues();
    if (!Number.isInteger(input.rpe) || input.rpe < L.minRpe || input.rpe > L.maxRpe) {
      issues.add('rpe', 'range', `Esforço de ${L.minRpe} a ${L.maxRpe}.`);
    }
    if (input.at.getTime() < this.props.startedAt.getTime()) {
      issues.add('occurredAt', 'before-start', 'O fim não pode ser anterior ao início.');
    } else if (!notInFuture(input.at, input.now)) {
      issues.add('occurredAt', 'future', 'O fim não pode estar no futuro.');
    }
    issues.throwIfAny();
    return this.close(input.at, 'STUDENT', input.rpe, input.plan, input.now);
  }

  /**
   * Fechamento pelo servidor depois de `inactivityHours` sem atividade: fica com o que foi
   * registrado, sem esforço percebido, e termina no último registro (nada é inventado).
   */
  autoClose(now: Date, inactivityHours: number, plan: SessionPlan): boolean {
    if (!this.inProgress || this.props.deletedAt) return false;
    const idleSince = this.props.lastActivityAt.getTime();
    if (now.getTime() - idleSince < inactivityHours * 3_600_000) return false;
    this.close(this.props.lastActivityAt, 'SYSTEM', null, plan, now);
    return true;
  }

  /** SESSION_DELETE: some do histórico; finalizada, só dentro da janela. */
  delete(ctx: EditContext): void {
    this.assertEditable(ctx);
    this.props.deletedAt = ctx.now;
    this.props.updatedAt = ctx.now;
  }

  /** Situação de cada exercício da sessão prescrita (derivada das séries e das marcações). */
  itemStatuses(plan: SessionPlan): Map<string, ExecutedItemStatus> {
    return new Map(
      plan.items.map((item) => {
        const state = this.itemState(item.prescribedItemId);
        const done = this.props.sets.filter(
          (set) => set.prescribedItemId === item.prescribedItemId && !set.isExtra,
        ).length;
        const status: ExecutedItemStatus = state?.substituteExerciseId
          ? 'SUBSTITUTED'
          : state?.skipped
            ? 'SKIPPED'
            : done >= item.sets
              ? 'DONE'
              : done > 0
                ? 'PARTIAL'
                : 'PENDING';
        return [item.prescribedItemId, status];
      }),
    );
  }

  private close(
    at: Date,
    by: SessionClosedBy,
    rpe: number | null,
    plan: SessionPlan,
    now: Date,
  ): SessionTotals {
    this.props.status = 'FINISHED';
    this.props.finishedAt = at;
    this.props.finishReceivedAt = now;
    this.props.closedBy = by;
    this.props.rpe = rpe;
    this.props.totals = this.computeTotals(plan);
    this.props.updatedAt = now;
    return this.props.totals;
  }

  private computeTotals(plan: SessionPlan): SessionTotals {
    const end = this.props.finishedAt ?? this.props.lastActivityAt;
    return {
      durationSeconds: Math.max(
        0,
        Math.round((end.getTime() - this.props.startedAt.getTime()) / 1000),
      ),
      volumeKg: sessionVolumeKg(this.props.sets),
      completedSets: this.props.sets.filter((set) => !set.isExtra).length,
      prescribedSets: plan.items.reduce((total, item) => total + item.sets, 0),
    };
  }

  private assertEditable(ctx: EditContext): void {
    if (!isWithinEditWindow(this.props.finishedAt, ctx.now, ctx.editWindowHours)) {
      throw new SessionEditWindowExpiredError(
        editableUntil(this.props.finishedAt ?? ctx.now, ctx.editWindowHours),
      );
    }
  }

  private assertInProgress(): void {
    if (!this.inProgress) throw new SessionNotInProgressError();
  }

  private checkItem(plan: SessionPlan, prescribedItemId: string, issues: Issues) {
    const item = plan.items.find((i) => i.prescribedItemId === prescribedItemId);
    if (!item) issues.add('prescribedItemId', 'session', 'Este exercício não faz parte da sessão.');
    return item;
  }

  private itemState(prescribedItemId: string): ExecutedItemState | undefined {
    return this.props.items.find((item) => item.prescribedItemId === prescribedItemId);
  }

  private updateItem(prescribedItemId: string, changes: Partial<ExecutedItemState>): void {
    const current = this.itemState(prescribedItemId) ?? {
      prescribedItemId,
      skipped: false,
      substituteExerciseId: null,
      note: null,
    };
    this.props.items = [
      ...this.props.items.filter((item) => item.prescribedItemId !== prescribedItemId),
      { ...current, ...changes },
    ];
  }

  private touchActivity(now: Date): void {
    this.props.updatedAt = now;
  }

  /** Depois de mexer nas séries: finalizada refaz os totais (edição dentro da janela). */
  private touch(now: Date, plan: SessionPlan): void {
    this.props.updatedAt = now;
    if (!this.inProgress) this.props.totals = this.computeTotals(plan);
  }
}

function bySetOrder(a: ExecutedSet, b: ExecutedSet): number {
  return (
    a.prescribedItemId.localeCompare(b.prescribedItemId) ||
    a.setNumber - b.setNumber ||
    a.completedAt.getTime() - b.completedAt.getTime()
  );
}
