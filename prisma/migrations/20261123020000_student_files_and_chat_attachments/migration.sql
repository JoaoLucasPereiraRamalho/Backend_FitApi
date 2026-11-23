-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "FilePurpose" ADD VALUE 'CHAT_ATTACHMENT';
ALTER TYPE "FilePurpose" ADD VALUE 'STUDENT_UPLOAD';

-- CreateTable
CREATE TABLE "student_files" (
    "id" UUID NOT NULL,
    "file_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "student_files_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "student_files_file_id_key" ON "student_files"("file_id");

-- CreateIndex
CREATE INDEX "student_files_student_id_created_at_idx" ON "student_files"("student_id", "created_at");

-- AddForeignKey
ALTER TABLE "student_files" ADD CONSTRAINT "student_files_file_id_fkey" FOREIGN KEY ("file_id") REFERENCES "files"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_files" ADD CONSTRAINT "student_files_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

