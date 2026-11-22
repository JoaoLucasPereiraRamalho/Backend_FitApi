import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../../../platform/clock-and-ids/index.js';
import { addDays, localDateOf, weekStartOf } from '../../../shared-kernel/time/index.js';
import { PrescribedSessionQuery } from '../../prescription/index.js';
import { StudentRoster, type RosterStudent } from '../../students/index.js';
import { HIGH_RPE } from './get-timeline.query.js';
import { DASHBOARD_READER, type DashboardReader } from './ports/dashboard.reader.js';
import { TIMELINE_READER, type TimelineReader } from './ports/timeline.reader.js';

const DAY_MS = 86_400_000;
/** Janelas do painel (docs/API.md, seção 7). */
export const DASHBOARD_WINDOWS = {
  highRpeDays: 7,
  expiringWithinDays: 7,
  agendaDays: 14,
  recentActivities: 5,
} as const;

type StudentRef = { id: string; name: string };

export type DashboardAlert =
  | { type: 'HIGH_RPE'; student: StudentRef; sessionId: string; occurredAt: string; rpe: number }
  | { type: 'INACTIVE_4_DAYS'; student: StudentRef; daysSinceLastWorkout: number }
  | { type: 'NO_MESOCYCLE_NEXT_WEEK'; student: StudentRef };

export interface DashboardView {
  cards: {
    activeStudents: { value: number; variationThisMonth: number };
    workoutsToday: { completed: number; expected: number };
    expiringMesocycles: { count: number; withinDays: number };
    averageWeeklyFrequency: { value: number; unit: 'DAYS' };
    /** Mensagens não lidas: entra com o chat. */
    unreadMessages: null;
  };
  alerts: DashboardAlert[];
  agenda: {
    type: 'MESOCYCLE_EXPIRING';
    date: string;
    student: StudentRef;
    mesocycleId: string;
    mesocycleName: string;
  }[];
  recentActivities: {
    sessionId: string;
    student: StudentRef;
    workoutName: string;
    finishedAt: string;
  }[];
}

/**
 * GET /dashboard: só os alunos com vínculo ativo do treinador. Cada número vem de uma consulta
 * agregada para a carteira inteira (sem uma consulta por aluno); datas no fuso de cada aluno.
 */
@Injectable()
export class GetDashboardQuery {
  constructor(
    private readonly roster: StudentRoster,
    private readonly prescriptions: PrescribedSessionQuery,
    @Inject(DASHBOARD_READER) private readonly reader: DashboardReader,
    @Inject(TIMELINE_READER) private readonly timeline: TimelineReader,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(trainerId: string): Promise<DashboardView> {
    const now = this.clock.now();
    const [students, trainerTz] = await Promise.all([
      this.roster.activeStudentsOf(trainerId),
      this.roster.trainerTimezone(trainerId),
    ]);
    const ids = students.map((s) => s.id);
    const ref = (s: RosterStudent): StudentRef => ({ id: s.id, name: s.name });
    const byId = new Map(students.map((s) => [s.id, s]));
    const [active, statuses, recent, latest] = await Promise.all([
      this.prescriptions.activeMesocyclesOf(ids),
      this.roster.statusesOf(students),
      this.reader.recentSessions(ids, new Date(now.getTime() - 14 * DAY_MS)),
      this.timeline.timeline(ids, null, DASHBOARD_WINDOWS.recentActivities),
    ]);
    const activeOf = new Map(active.map((m) => [m.studentId, m]));
    const trainerToday = localDateOf(now, trainerTz);
    const todayOf = (s: RosterStudent) => localDateOf(now, s.timezone);

    const trainedDays = students.map((s) => {
      const today = todayOf(s);
      const week = weekStartOf(today);
      const days = new Set(
        recent
          .filter((r) => r.studentId === s.id && r.localDate >= week && r.localDate <= today)
          .map((r) => r.localDate),
      );
      return days.size;
    });

    const expiring = active.filter(
      (m) =>
        m.endsOn !== null &&
        m.endsOn >= trainerToday &&
        m.endsOn <= addDays(trainerToday, DASHBOARD_WINDOWS.expiringWithinDays),
    );

    const highRpe: DashboardAlert[] = recent
      .filter(
        (r) =>
          r.rpe !== null &&
          r.rpe >= HIGH_RPE &&
          now.getTime() - r.finishedAt.getTime() <= DASHBOARD_WINDOWS.highRpeDays * DAY_MS,
      )
      .flatMap((r) => {
        const student = byId.get(r.studentId);
        return student
          ? [
              {
                type: 'HIGH_RPE' as const,
                student: ref(student),
                sessionId: r.sessionId,
                occurredAt: r.finishedAt.toISOString(),
                rpe: r.rpe ?? 0,
              },
            ]
          : [];
      });
    // Mesma regra do status da carteira (student-status.ts): alerta por dias sem treinar.
    const inactive = students
      .flatMap((s) => {
        const status = statuses.get(s.id);
        return status &&
          (status.reason === 'NO_WORKOUT_4_6_DAYS' || status.reason === 'NO_WORKOUT_7_DAYS')
          ? [{ s, days: status.daysWithoutWorkout }]
          : [];
      })
      .sort((a, b) => b.days - a.days)
      .map((x): DashboardAlert => ({
        type: 'INACTIVE_4_DAYS',
        student: ref(x.s),
        daysSinceLastWorkout: x.days,
      }));
    const noPlan = students
      .filter((s) => {
        const plan = activeOf.get(s.id);
        const nextWeekEnd = addDays(weekStartOf(todayOf(s)), 13);
        return !plan || (plan.endsOn !== null && plan.endsOn < nextWeekEnd);
      })
      .map((s): DashboardAlert => ({ type: 'NO_MESOCYCLE_NEXT_WEEK', student: ref(s) }));

    return {
      cards: {
        activeStudents: {
          value: students.length,
          variationThisMonth: students.filter(
            (s) => localDateOf(s.linkedSince, trainerTz).slice(0, 7) === trainerToday.slice(0, 7),
          ).length,
        },
        workoutsToday: {
          completed: recent.filter((r) => {
            const student = byId.get(r.studentId);
            return student !== undefined && r.localDate === todayOf(student);
          }).length,
          expected: active.length,
        },
        expiringMesocycles: {
          count: expiring.length,
          withinDays: DASHBOARD_WINDOWS.expiringWithinDays,
        },
        averageWeeklyFrequency: {
          value:
            students.length === 0
              ? 0
              : Math.round((trainedDays.reduce((a, b) => a + b, 0) / students.length) * 10) / 10,
          unit: 'DAYS',
        },
        unreadMessages: null,
      },
      // Ordem de prioridade: esforço alto, sem treinar (mais dias primeiro), sem ficha para a semana que vem.
      alerts: [...highRpe, ...inactive, ...noPlan],
      agenda: active
        .filter(
          (m) =>
            m.endsOn !== null &&
            m.endsOn >= trainerToday &&
            m.endsOn <= addDays(trainerToday, DASHBOARD_WINDOWS.agendaDays),
        )
        .sort((a, b) => (a.endsOn ?? '').localeCompare(b.endsOn ?? ''))
        .flatMap((m) => {
          const student = byId.get(m.studentId);
          return student && m.endsOn
            ? [
                {
                  type: 'MESOCYCLE_EXPIRING' as const,
                  date: m.endsOn,
                  student: ref(student),
                  mesocycleId: m.id,
                  mesocycleName: m.name,
                },
              ]
            : [];
        }),
      recentActivities: latest.slice(0, DASHBOARD_WINDOWS.recentActivities).flatMap((row) => {
        const student = byId.get(row.studentId);
        return student
          ? [
              {
                sessionId: row.sessionId,
                student: ref(student),
                workoutName: row.workoutName,
                finishedAt: row.finishedAt.toISOString(),
              },
            ]
          : [];
      }),
    };
  }
}
