/*
  Warnings:

  - A unique constraint covering the columns `[code]` on the table `Exercise` will be added. If there are existing duplicate values, this will fail.
  - A unique constraint covering the columns `[session_id,exercise_id]` on the table `Exercise_Recomendation` will be added. If there are existing duplicate values, this will fail.
  - Added the required column `code` to the `Exercise` table without a default value. This is not possible if the table is not empty.

*/
-- AlterTable
ALTER TABLE "Exercise" ADD COLUMN     "code" TEXT NOT NULL,
ADD COLUMN     "instructions" TEXT,
ADD COLUMN     "safety_note" TEXT;

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "exercise_guidance_restricted" BOOLEAN NOT NULL DEFAULT false;

-- CreateIndex
CREATE UNIQUE INDEX "Exercise_code_key" ON "Exercise"("code");

-- CreateIndex
CREATE INDEX "Exercise_Log_user_id_completed_at_idx" ON "Exercise_Log"("user_id", "completed_at");

-- CreateIndex
CREATE INDEX "Exercise_Log_recommendation_id_idx" ON "Exercise_Log"("recommendation_id");

-- CreateIndex
CREATE INDEX "Exercise_Recomendation_user_id_created_at_idx" ON "Exercise_Recomendation"("user_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "Exercise_Recomendation_session_id_exercise_id_key" ON "Exercise_Recomendation"("session_id", "exercise_id");
