-- AlterTable
ALTER TABLE "executed_sessions" ADD COLUMN     "finish_received_at" TIMESTAMPTZ;


-- Sessões já finalizadas antes desta coluna foram recebidas a tempo: vale o fim informado.
UPDATE "executed_sessions" SET "finish_received_at" = "finished_at" WHERE "finished_at" IS NOT NULL;
