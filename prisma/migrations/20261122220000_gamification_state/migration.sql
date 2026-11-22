-- AlterTable
ALTER TABLE "student_badges" ADD COLUMN     "evidence" JSONB;

-- CreateTable
CREATE TABLE "training_days" (
    "id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "local_date" DATE NOT NULL,
    "valid" BOOLEAN NOT NULL,
    "session_ids" UUID[],
    "reason" TEXT,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "training_days_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "gamification_states" (
    "student_id" UUID NOT NULL,
    "current_streak" INTEGER NOT NULL,
    "best_streak" INTEGER NOT NULL,
    "completed_weeks" INTEGER NOT NULL,
    "counted_sessions" INTEGER NOT NULL,
    "total_volume_kg" DECIMAL(12,2) NOT NULL,
    "closed_through" DATE,
    "streak_at_risk_notified_on" DATE,
    "recalculated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "gamification_states_pkey" PRIMARY KEY ("student_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "training_days_student_id_local_date_key" ON "training_days"("student_id", "local_date");

-- CreateIndex
CREATE INDEX "gamification_states_closed_through_idx" ON "gamification_states"("closed_through");

-- AddForeignKey
ALTER TABLE "training_days" ADD CONSTRAINT "training_days_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gamification_states" ADD CONSTRAINT "gamification_states_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

