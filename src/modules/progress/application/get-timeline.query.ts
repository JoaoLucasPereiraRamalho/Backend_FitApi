import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { buildPage, decodeCursor, type PageEnvelope } from '../../../shared-kernel/http/index.js';
import { StudentRoster } from '../../students/index.js';
import { TIMELINE_READER, type TimelineReader } from './ports/timeline.reader.js';

/** RPE 9 ou 10 é destaque de atenção (docs/API.md, seção 7). */
export const HIGH_RPE = 9;

export interface TimelineItemView {
  sessionId: string;
  student: { id: string; name: string };
  workoutName: string;
  finishedAt: string;
  localDate: string;
  durationSeconds: number | null;
  volumeKg: number | null;
  rpe: number | null;
  highRpe: boolean;
  hasSubstitutions: boolean;
  hasNotes: boolean;
}

const cursorSchema = z.object({ finishedAt: z.iso.datetime(), sessionId: z.uuid() });

/** GET /sessions/timeline: sessões concluídas da carteira (ou de um aluno), mais recentes primeiro. */
@Injectable()
export class GetTimelineQuery {
  constructor(
    @Inject(TIMELINE_READER) private readonly reader: TimelineReader,
    private readonly roster: StudentRoster,
  ) {}

  async execute(
    trainerId: string,
    query: { studentId?: string; cursor?: string; limit: number },
  ): Promise<PageEnvelope<TimelineItemView>> {
    if (query.studentId) await this.roster.assertTrainerOwnsStudent(trainerId, query.studentId);
    const students = await this.roster.activeStudentsOf(trainerId);
    const names = new Map(students.map((s) => [s.id, s.name]));
    const ids = query.studentId ? [query.studentId] : students.map((s) => s.id);
    const after = query.cursor ? decodeCursor(query.cursor, cursorSchema) : null;
    const rows = await this.reader.timeline(
      ids,
      after && { finishedAt: new Date(after.finishedAt), sessionId: after.sessionId },
      query.limit,
    );
    return buildPage(
      rows,
      query.limit,
      (row) => ({
        sessionId: row.sessionId,
        student: { id: row.studentId, name: names.get(row.studentId) ?? 'Aluno' },
        workoutName: row.workoutName,
        finishedAt: row.finishedAt.toISOString(),
        localDate: row.localDate,
        durationSeconds: row.durationSeconds,
        volumeKg: row.volumeKg,
        rpe: row.rpe,
        highRpe: row.rpe !== null && row.rpe >= HIGH_RPE,
        hasSubstitutions: row.hasSubstitutions,
        hasNotes: row.hasNotes,
      }),
      (row) => ({ finishedAt: row.finishedAt.toISOString(), sessionId: row.sessionId }),
    );
  }
}
