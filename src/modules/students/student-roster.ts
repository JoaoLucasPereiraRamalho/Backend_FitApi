import { Inject, Injectable } from '@nestjs/common';
import { IdentityQueries } from '../identity/index.js';
import { WorkoutActivityQuery } from '../execution/index.js';
import { LinkingQueries } from '../linking/index.js';
import { CLOCK, type Clock } from '../../platform/clock-and-ids/index.js';
import { HIGH_RPE_MIN, studentStatus, type StudentStatusResult } from './student-status.js';

export interface RosterStudent {
  id: string;
  name: string;
  timezone: string;
  linkedSince: Date;
}

/** A carteira do treinador para outros módulos (progress): só alunos com vínculo ativo. */
@Injectable()
export class StudentRoster {
  constructor(
    private readonly linking: LinkingQueries,
    private readonly identity: IdentityQueries,
    private readonly activity: WorkoutActivityQuery,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async activeStudentsOf(trainerId: string): Promise<RosterStudent[]> {
    const links = await this.linking.activeStudentsOf(trainerId);
    const cards = await this.identity.getStudentCards(links.map((link) => link.studentId));
    return links.flatMap((link) => {
      const card = cards.get(link.studentId);
      return card
        ? [{ id: card.id, name: card.name, timezone: card.timezone, linkedSince: link.since }]
        : [];
    });
  }

  /** Aluno de outro treinador (ou sem vínculo) é 404, nunca 403. */
  assertTrainerOwnsStudent(trainerId: string, studentId: string): Promise<void> {
    return this.linking.assertTrainerOwnsStudent(trainerId, studentId);
  }

  /** Nome e fuso do aluno (para o progresso do próprio aluno). */
  async profileOf(
    studentId: string,
  ): Promise<{ id: string; name: string; timezone: string } | null> {
    const card = (await this.identity.getStudentCards([studentId])).get(studentId);
    return card ? { id: card.id, name: card.name, timezone: card.timezone } : null;
  }

  /** Regras do 1RM estimado (RN03), lidas de system_settings. */
  async oneRmRules(): Promise<{ minExecutions: number; windowDays: number; maxReps: number }> {
    const settings = await this.identity.getOneRmSettings();
    return {
      minExecutions: settings.oneRmMinExecutions,
      windowDays: settings.oneRmWindowDays,
      maxReps: settings.oneRmMaxReps,
    };
  }

  /** Fuso do treinador (cartões do painel por mês e dia dele). */
  async trainerTimezone(trainerId: string): Promise<string> {
    return (await this.identity.getTrainerCard(trainerId))?.timezone ?? 'America/Sao_Paulo';
  }

  /**
   * Status de cada aluno pela regra única (student-status.ts), com a atividade de treino numa
   * consulta só para a carteira inteira.
   */
  async statusesOf(
    students: { id: string; timezone: string; linkedSince: Date; linkActive?: boolean }[],
  ): Promise<Map<string, StudentStatusResult & { lastWorkoutAt: Date | null }>> {
    const now = this.clock.now();
    const settings = await this.identity.getStudentStatusSettings();
    const activity = await this.activity.activityOf(
      students.map((s) => s.id),
      {
        minRpe: HIGH_RPE_MIN,
        since: new Date(now.getTime() - settings.highRpeAlertDays * 86_400_000),
      },
    );
    return new Map(
      students.map((s) => {
        const row = activity.get(s.id);
        const lastWorkoutAt = row?.lastWorkoutAt ?? null;
        return [
          s.id,
          {
            ...studentStatus({
              linkActive: s.linkActive ?? true,
              linkedSince: s.linkedSince,
              lastWorkoutAt,
              lastHighRpeAt: row?.lastHighRpeAt ?? null,
              now,
              timezone: s.timezone,
              rules: {
                activeMaxDays: settings.studentActiveMaxDays,
                inactiveAfterDays: settings.studentInactiveAfterDays,
                highRpeAlertDays: settings.highRpeAlertDays,
              },
            }),
            lastWorkoutAt,
          },
        ];
      }),
    );
  }
}
