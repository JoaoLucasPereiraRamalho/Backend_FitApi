import { FixedClock } from '../../../platform/clock-and-ids/index.js';
import type { PrescribedSessionQuery } from '../../prescription/index.js';
import { studentStatus, type StudentRoster } from '../../students/index.js';
import { GetDashboardQuery } from '../application/get-dashboard.query.js';
import type { RecentSessionRow } from '../application/ports/dashboard.reader.js';
import type { TimelineReader } from '../application/ports/timeline.reader.js';
import { InMemoryDashboardReader } from './in-memory-dashboard.js';

// Sábado 21/11/2026, 15h em São Paulo. Semana local: 16/11 a 22/11.
const NOW = new Date('2026-11-21T18:00:00Z');
const id = (n: number) => `00000000-0000-7000-8000-${String(n).padStart(12, '0')}`;
const ANA = id(1);
const BRUNO = id(2);
const CARLA = id(3);
const DANI = id(4);

const students = [
  {
    id: ANA,
    name: 'Ana',
    timezone: 'America/Sao_Paulo',
    linkedSince: new Date('2026-08-01T12:00:00Z'),
  },
  {
    id: BRUNO,
    name: 'Bruno',
    timezone: 'America/Sao_Paulo',
    linkedSince: new Date('2026-09-01T12:00:00Z'),
  },
  {
    id: CARLA,
    name: 'Carla',
    timezone: 'America/Sao_Paulo',
    linkedSince: new Date('2026-11-05T12:00:00Z'),
  },
  // Entrou hoje e ainda não treinou: não aparece como inativo.
  {
    id: DANI,
    name: 'Dani',
    timezone: 'America/Sao_Paulo',
    linkedSince: new Date('2026-11-21T12:00:00Z'),
  },
];

const session = (
  n: number,
  studentId: string,
  localDate: string,
  finishedAt: string,
  rpe: number,
): RecentSessionRow => ({
  sessionId: id(100 + n),
  studentId,
  localDate,
  finishedAt: new Date(finishedAt),
  rpe,
});

const sessions = [
  session(1, ANA, '2026-11-21', '2026-11-21T12:00:00Z', 9),
  session(2, ANA, '2026-11-18', '2026-11-18T22:00:00Z', 7),
  session(3, ANA, '2026-11-16', '2026-11-16T22:00:00Z', 7),
  session(4, BRUNO, '2026-11-12', '2026-11-12T22:00:00Z', 8),
  session(5, CARLA, '2026-11-19', '2026-11-19T22:00:00Z', 6),
];

function setup() {
  const roster = {
    activeStudentsOf: () => Promise.resolve(students),
    trainerTimezone: () => Promise.resolve('America/Sao_Paulo'),
    // A regra real de status, com o último treino de cada aluno do cenário.
    statusesOf: (list: typeof students) =>
      Promise.resolve(
        new Map(
          list.map((s) => {
            const last = sessions
              .filter((x) => x.studentId === s.id)
              .map((x) => x.finishedAt)
              .sort((a, b) => b.getTime() - a.getTime())[0];
            return [
              s.id,
              {
                ...studentStatus({
                  linkActive: true,
                  linkedSince: s.linkedSince,
                  lastWorkoutAt: last ?? null,
                  lastHighRpeAt: null,
                  now: NOW,
                  timezone: s.timezone,
                  rules: { activeMaxDays: 3, inactiveAfterDays: 7, highRpeAlertDays: 7 },
                }),
                lastWorkoutAt: last ?? null,
              },
            ];
          }),
        ),
      ),
  } as unknown as StudentRoster;
  const prescriptions = {
    activeMesocyclesOf: () =>
      Promise.resolve([
        { id: id(201), studentId: ANA, name: 'Hipertrofia', endsOn: '2027-01-30' },
        { id: id(202), studentId: BRUNO, name: 'Força', endsOn: '2026-11-25' },
        { id: id(203), studentId: CARLA, name: 'Base', endsOn: '2026-12-02' },
      ]),
  } as unknown as PrescribedSessionQuery;
  const timeline: TimelineReader = {
    timeline: () =>
      Promise.resolve(
        sessions.map((s) => ({
          sessionId: s.sessionId,
          studentId: s.studentId,
          workoutName: 'Treino A',
          finishedAt: s.finishedAt,
          localDate: s.localDate,
          durationSeconds: 3000,
          volumeKg: 1000,
          rpe: s.rpe,
          hasSubstitutions: false,
          hasNotes: false,
        })),
      ),
  };
  return new GetDashboardQuery(
    roster,
    prescriptions,
    new InMemoryDashboardReader({ rows: sessions }),
    timeline,
    new FixedClock(NOW),
  );
}

describe('painel do treinador', () => {
  it('cartões de resumo da carteira', async () => {
    const view = await setup().execute('t1');
    expect(view.cards).toEqual({
      activeStudents: { value: 4, variationThisMonth: 2 },
      workoutsToday: { completed: 1, expected: 3 },
      expiringMesocycles: { count: 1, withinDays: 7 },
      // Ana 3 dias na semana, Carla 1, Bruno e Dani 0: 4 / 4.
      averageWeeklyFrequency: { value: 1, unit: 'DAYS' },
      unreadMessages: null,
    });
  });

  it('alertas por prioridade com o motivo: RPE alto, sem treinar, sem ficha para a semana que vem', async () => {
    const { alerts } = await setup().execute('t1');
    expect(alerts).toEqual([
      expect.objectContaining({ type: 'HIGH_RPE', student: { id: ANA, name: 'Ana' }, rpe: 9 }),
      // Bruno treinou em 12/11: 9 dias de calendário no fuso dele.
      { type: 'INACTIVE_4_DAYS', student: { id: BRUNO, name: 'Bruno' }, daysSinceLastWorkout: 9 },
      { type: 'NO_MESOCYCLE_NEXT_WEEK', student: { id: BRUNO, name: 'Bruno' } },
      { type: 'NO_MESOCYCLE_NEXT_WEEK', student: { id: DANI, name: 'Dani' } },
    ]);
  });

  it('agenda de vencimentos em ordem de data e atividades recentes', async () => {
    const view = await setup().execute('t1');
    expect(view.agenda.map((a) => [a.date, a.student.name])).toEqual([
      ['2026-11-25', 'Bruno'],
      ['2026-12-02', 'Carla'],
    ]);
    expect(view.recentActivities.map((a) => a.student.name)).toEqual([
      'Ana',
      'Ana',
      'Ana',
      'Bruno',
      'Carla',
    ]);
  });
});
