-- DropForeignKey
ALTER TABLE "Exercise_Log" DROP CONSTRAINT "Exercise_Log_recommendation_id_fkey";

-- AlterTable
ALTER TABLE "Exercise_Log" ALTER COLUMN "recommendation_id" DROP NOT NULL;

-- AddForeignKey
ALTER TABLE "Exercise_Log" ADD CONSTRAINT "Exercise_Log_recommendation_id_fkey" FOREIGN KEY ("recommendation_id") REFERENCES "Exercise_Recomendation"("recommendation_id") ON DELETE SET NULL ON UPDATE CASCADE;
