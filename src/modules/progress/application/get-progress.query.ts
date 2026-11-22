import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../../../platform/clock-and-ids/index.js';
import { NotFoundError, ValidationError } from '../../../shared-kernel/errors/index.js';
import { addDays, localDateOf, weekStartOf } from '../../../shared-kernel/time/index.js';
import type { LocalDate } from '../../../shared-kernel/types/index.js';
import { StudentRoster } from '../../students/index.js';
import { maxLoadByDate, volumeByDate } from '../domain/performed-set.js';
import {
  variationPercent,
  weeklySeries,
  type Aggregate,
  type WeeklyPoint,
} from '../domain/weekly-series.js';
import { PERFORMED_SETS_READER, type PerformedSetsReader } from './ports/performed-sets.reader.js';

export type ProgressMetric = 'VOLUME' | 'LOAD';
export type ProgressPeriod = '4W' | '3M' | '6M' | 'ALL';

const PERIOD_WEEKS: Record<Exclude<ProgressPeriod, 'ALL'>, number> = {
  '4W': 4,
  '3M': 13,
  '6M': 26,
};
/** Teto de pontos do período ALL (dois anos de semanas). */
export const MAX_POINTS = 104;

export interface ProgressQueryInput {
  metric: ProgressMetric;
  period: ProgressPeriod;
  exerciseId?: string;
  muscleGroup?: string;
}

export interface ProgressView {
  metric: ProgressMetric;
  unit: 'KG';
  period: ProgressPeriod;
  points: WeeklyPoint[];
  variationPercent: number | null;
  variationComparedTo: 'PREVIOUS_PERIOD';
  cards: {
    oneRm: never[];
    completedSessionsThisMonth: number;
  };
  /** Exercícios que o aluno já fez, para escolher o gráfico de carga. */
  availableExercises: { id: string; name: string }[];
}

/**
 * GET /me/progress e /students/{id}/progress: pontos semanais (segunda a domingo no fuso do aluno)
 * de volume ou carga máxima, a variação contra o período anterior e os cartões. Tudo calculado
 * aqui; o cliente só desenha.
 */
@Injectable()
export class GetProgressQuery {
  constructor(
    @Inject(PERFORMED_SETS_READER) private readonly reader: PerformedSetsReader,
    private readonly roster: StudentRoster,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async forStudent(studentId: string, input: ProgressQueryInput): Promise<ProgressView> {
    return this.build(studentId, input);
  }

  async forTrainer(
    trainerId: string,
    studentId: string,
    input: ProgressQueryInput,
  ): Promise<ProgressView> {
    await this.roster.assertTrainerOwnsStudent(trainerId, studentId);
    return this.build(studentId, input);
  }

  private async build(studentId: string, input: ProgressQueryInput): Promise<ProgressView> {
    if (input.metric === 'LOAD' && !input.exerciseId) {
      throw new ValidationError([
        { field: 'exerciseId', rule: 'required', message: 'Escolha o exercício para ver a carga.' },
      ]);
    }
    const profile = await this.roster.profileOf(studentId);
    if (!profile) throw new NotFoundError('Aluno não encontrado.');
    const today = localDateOf(this.clock.now(), profile.timezone);
    const current = weekStartOf(today);
    const filter = {
      ...(input.metric === 'LOAD' && { exerciseId: input.exerciseId }),
      ...(input.metric === 'VOLUME' && input.muscleGroup && { muscleGroup: input.muscleGroup }),
    };

    const count = await this.weekCount(studentId, input.period, current, filter);
    const weeks = Array.from({ length: count }, (_, i) => addDays(current, -7 * (count - 1 - i)));
    const previousWeeks = weeks.map((week) => addDays(week, -7 * count));
    const from = previousWeeks[0] ?? current;

    const [sets, exercises, sessions] = await Promise.all([
      this.reader.setsOf(studentId, from, filter),
      this.reader.exercisesDone(studentId, 50),
      this.reader.finishedSessions(studentId, `${today.slice(0, 7)}-01`, today),
    ]);
    const aggregate: Aggregate = input.metric === 'VOLUME' ? 'SUM' : 'MAX';
    const daily = input.metric === 'VOLUME' ? volumeByDate(sets) : maxLoadByDate(sets);
    const weekOf = (localDate: string) => weekStartOf(localDate as LocalDate);
    const points = weeklySeries(daily, weeks, weekOf, aggregate);
    const previous = weeklySeries(daily, previousWeeks, weekOf, aggregate);
    const hasData = (series: WeeklyPoint[]) =>
      series.map((p) => (aggregate === 'SUM' && p.value === 0 ? null : p.value));

    return {
      metric: input.metric,
      unit: 'KG',
      period: input.period,
      points,
      variationPercent: variationPercent(hasData(points), hasData(previous), aggregate),
      variationComparedTo: 'PREVIOUS_PERIOD',
      cards: { oneRm: [], completedSessionsThisMonth: sessions },
      availableExercises: exercises,
    };
  }

  /** Semanas do período; ALL vai da semana da primeira série até a atual (até MAX_POINTS). */
  private async weekCount(
    studentId: string,
    period: ProgressPeriod,
    current: LocalDate,
    filter: { exerciseId?: string; muscleGroup?: string },
  ): Promise<number> {
    if (period !== 'ALL') return PERIOD_WEEKS[period];
    const first = await this.reader.firstDate(studentId, filter);
    if (!first) return 1;
    const weeks =
      Math.round(
        (Date.parse(`${current}T00:00:00Z`) -
          Date.parse(`${weekStartOf(first as LocalDate)}T00:00:00Z`)) /
          (7 * 86_400_000),
      ) + 1;
    return Math.min(MAX_POINTS, Math.max(1, weeks));
  }
}
