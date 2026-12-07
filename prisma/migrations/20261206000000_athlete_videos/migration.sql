-- CreateEnum
CREATE TYPE "AthleteVideoStatus" AS ENUM ('UPLOADING', 'PENDING_REVIEW', 'REVIEWED');

-- AlterEnum
ALTER TYPE "NotificationType" ADD VALUE 'VIDEO_SUBMITTED';
ALTER TYPE "NotificationType" ADD VALUE 'VIDEO_REVIEWED';

-- CreateTable
CREATE TABLE "athlete_videos" (
    "id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL,
    "student_id" UUID NOT NULL,
    "trainer_id" UUID NOT NULL,
    "exercise_id" UUID NOT NULL,
    "note" TEXT,
    "content_type" TEXT NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "duration_seconds" INTEGER NOT NULL,
    "storage_key" TEXT NOT NULL,
    "multipart_upload" TEXT,
    "status" "AthleteVideoStatus" NOT NULL DEFAULT 'UPLOADING',
    "submitted_at" TIMESTAMPTZ,
    "reviewed_at" TIMESTAMPTZ,
    "feedback" TEXT,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "athlete_videos_pkey" PRIMARY KEY ("id","created_at")
) PARTITION BY RANGE ("created_at");

-- CreateIndex
CREATE INDEX "athlete_videos_trainer_id_created_at_id_idx" ON "athlete_videos"("trainer_id", "created_at" DESC, "id" DESC);

-- CreateIndex
CREATE INDEX "athlete_videos_student_id_created_at_id_idx" ON "athlete_videos"("student_id", "created_at" DESC, "id" DESC);

-- CreateIndex
CREATE INDEX "athlete_videos_status_updated_at_idx" ON "athlete_videos"("status", "updated_at");

-- AddForeignKey
ALTER TABLE "athlete_videos" ADD CONSTRAINT "athlete_videos_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "athlete_videos" ADD CONSTRAINT "athlete_videos_trainer_id_fkey" FOREIGN KEY ("trainer_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "athlete_videos" ADD CONSTRAINT "athlete_videos_exercise_id_fkey" FOREIGN KEY ("exercise_id") REFERENCES "exercises"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Partições mensais (o Prisma não descreve partições; elas vivem só no SQL). Cada mês é uma tabela
-- athlete_videos_aaaa_mm com os índices da tabela principal; a DEFAULT só recebe linhas se o job
-- videos-partitions atrasar, para o envio nunca falhar por falta de partição.
CREATE FUNCTION "ensure_athlete_video_partition"(month_start DATE) RETURNS VOID
LANGUAGE plpgsql AS $$
DECLARE
  first_day DATE := date_trunc('month', month_start)::DATE;
  partition_name TEXT := format('athlete_videos_%s', to_char(first_day, 'YYYY_MM'));
BEGIN
  EXECUTE format(
    'CREATE TABLE IF NOT EXISTS %I PARTITION OF "athlete_videos" FOR VALUES FROM (%L) TO (%L)',
    partition_name,
    (first_day::TEXT || ' 00:00:00+00'),
    ((first_day + INTERVAL '1 month')::DATE::TEXT || ' 00:00:00+00')
  );
END;
$$;

CREATE TABLE "athlete_videos_default" PARTITION OF "athlete_videos" DEFAULT;

SELECT "ensure_athlete_video_partition"((date_trunc('month', now()) + make_interval(months => n))::DATE)
FROM generate_series(0, 3) AS n;
