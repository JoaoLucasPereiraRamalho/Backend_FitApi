-- CreateTable
CREATE TABLE "notification_preferences" (
    "user_id" UUID NOT NULL,
    "new_workout" BOOLEAN NOT NULL DEFAULT true,
    "messages" BOOLEAN NOT NULL DEFAULT true,
    "workout_reminder" BOOLEAN NOT NULL DEFAULT true,
    "streak_at_risk" BOOLEAN NOT NULL DEFAULT true,
    "achievements" BOOLEAN NOT NULL DEFAULT true,
    "reminder_time" TEXT,
    "reminder_weekdays" TEXT[],
    "quiet_hours_start" TEXT,
    "quiet_hours_end" TEXT,
    "message_preview" BOOLEAN NOT NULL DEFAULT true,
    "reminder_sent_on" DATE,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "notification_preferences_pkey" PRIMARY KEY ("user_id")
);

-- AddForeignKey
ALTER TABLE "notification_preferences" ADD CONSTRAINT "notification_preferences_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

