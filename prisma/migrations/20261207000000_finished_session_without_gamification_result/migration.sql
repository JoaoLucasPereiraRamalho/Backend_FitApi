-- A sessão é gravada como FINISHED antes de a gamificação avaliar, na mesma transação, e o
-- resultado fica nulo quando a avaliação falha (o worker recalcula depois; docs/API.md, seção 6).
-- A regra original exigia counted_for_gamification já no FINISHED e recusava toda finalização.
ALTER TABLE "executed_sessions" DROP CONSTRAINT "executed_sessions_status_fields";
ALTER TABLE "executed_sessions" ADD CONSTRAINT "executed_sessions_status_fields" CHECK (
  ("status" = 'IN_PROGRESS' AND "finished_at" IS NULL AND "closed_by" IS NULL)
  OR ("status" = 'FINISHED' AND "finished_at" IS NOT NULL AND "closed_by" IS NOT NULL
      AND "duration_seconds" IS NOT NULL AND "volume_kg" IS NOT NULL
      AND "completed_sets" IS NOT NULL AND "prescribed_sets" IS NOT NULL)
);
