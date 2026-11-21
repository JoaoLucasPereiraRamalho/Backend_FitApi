-- AlterTable
ALTER TABLE "exercises" ADD COLUMN     "seed_key" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "exercises_seed_key_key" ON "exercises"("seed_key");

-- A chave do seed identifica só exercício base; personalizado nunca tem.
ALTER TABLE "exercises" ADD CONSTRAINT "exercises_seed_key_only_base" CHECK ("seed_key" IS NULL OR "owner_id" IS NULL);
