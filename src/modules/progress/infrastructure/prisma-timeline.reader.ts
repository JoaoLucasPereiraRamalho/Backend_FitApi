import { Injectable } from '@nestjs/common';
import { Prisma } from '../../../generated/prisma/client.js';
import { PrismaService } from '../../../platform/database/index.js';
import type { TimelineReader, TimelineRow } from '../application/ports/timeline.reader.js';

interface Row {
  id: string;
  student_id: string;
  workout_name: string;
  finished_at: Date;
  local_date: Date;
  duration_seconds: number | null;
  volume_kg: Prisma.Decimal | null;
  rpe: number | null;
  has_substitutions: boolean;
  has_notes: boolean;
}

/**
 * Busca as `limit + 1` mais recentes de cada aluno (índice executed_sessions(student_id,
 * finished_at)) com CROSS JOIN LATERAL e só depois corta: juntar tudo antes de ordenar faz o
 * Postgres varrer a tabela inteira (nota no schema.prisma).
 */
@Injectable()
export class PrismaTimelineReader implements TimelineReader {
  constructor(private readonly prisma: PrismaService) {}

  async timeline(
    studentIds: string[],
    after: { finishedAt: Date; sessionId: string } | null,
    limit: number,
  ): Promise<TimelineRow[]> {
    if (studentIds.length === 0) return [];
    const take = limit + 1;
    const position = after
      ? Prisma.sql`AND (e.finished_at, e.id) < (${after.finishedAt}, ${after.sessionId}::uuid)`
      : Prisma.empty;
    const rows = await this.prisma.$queryRaw<Row[]>`
      SELECT es.id, es.student_id, ps.name AS workout_name, es.finished_at, es.local_date,
        es.duration_seconds, es.volume_kg, es.rpe,
        EXISTS (SELECT 1 FROM executed_items ei
          WHERE ei.session_id = es.id AND ei.substitute_exercise_id IS NOT NULL) AS has_substitutions,
        EXISTS (SELECT 1 FROM executed_items ei
          WHERE ei.session_id = es.id AND ei.note IS NOT NULL) AS has_notes
      FROM unnest(${studentIds}::uuid[]) AS s(student_id)
      CROSS JOIN LATERAL (
        SELECT e.* FROM executed_sessions e
        WHERE e.student_id = s.student_id AND e.status = 'FINISHED' AND e.deleted_at IS NULL
          ${position}
        ORDER BY e.finished_at DESC, e.id DESC
        LIMIT ${take}
      ) es
      JOIN prescribed_sessions ps ON ps.id = es.prescribed_session_id
      ORDER BY es.finished_at DESC, es.id DESC
      LIMIT ${take}`;
    return rows.map((row) => ({
      sessionId: row.id,
      studentId: row.student_id,
      workoutName: row.workout_name,
      finishedAt: row.finished_at,
      localDate: row.local_date.toISOString().slice(0, 10),
      durationSeconds: row.duration_seconds,
      volumeKg: row.volume_kg?.toNumber() ?? null,
      rpe: row.rpe,
      hasSubstitutions: row.has_substitutions,
      hasNotes: row.has_notes,
    }));
  }
}
