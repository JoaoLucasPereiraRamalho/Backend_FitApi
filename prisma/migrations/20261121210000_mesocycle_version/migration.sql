-- AlterTable
ALTER TABLE "mesocycles" ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 1;

ALTER TABLE "mesocycles" ADD CONSTRAINT "mesocycles_version" CHECK ("version" >= 1);
