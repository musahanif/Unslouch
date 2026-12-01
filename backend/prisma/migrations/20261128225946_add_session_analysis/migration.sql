-- CreateEnum
CREATE TYPE "Analysis_Status" AS ENUM ('PENDING', 'PROCESSING', 'COMPLETED', 'FAILED');

-- CreateTable
CREATE TABLE "SessionAnalysis" (
    "session_analysis_id" TEXT NOT NULL,
    "session_id" TEXT NOT NULL,
    "status" "Analysis_Status" NOT NULL DEFAULT 'PENDING',
    "model_version" TEXT,
    "window_count" INTEGER,
    "slouch_percent" DOUBLE PRECISION,
    "percent_by_label" JSONB,
    "attempt_count" INTEGER NOT NULL DEFAULT 0,
    "processing_started_at" TIMESTAMP(3),
    "completed_at" TIMESTAMP(3),
    "error_message" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SessionAnalysis_pkey" PRIMARY KEY ("session_analysis_id")
);

-- CreateTable
CREATE TABLE "SessionAnalysisWindow" (
    "session_analysis_window_id" TEXT NOT NULL,
    "session_analysis_id" TEXT NOT NULL,
    "start_offset_ms" INTEGER NOT NULL,
    "label" TEXT NOT NULL,
    "activity" "Detected_activity" NOT NULL,
    "is_unfavorable" BOOLEAN NOT NULL,
    "confidence" DOUBLE PRECISION NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SessionAnalysisWindow_pkey" PRIMARY KEY ("session_analysis_window_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SessionAnalysis_session_id_key" ON "SessionAnalysis"("session_id");

-- CreateIndex
CREATE INDEX "SessionAnalysis_status_created_at_idx" ON "SessionAnalysis"("status", "created_at");

-- CreateIndex
CREATE INDEX "SessionAnalysisWindow_session_analysis_id_start_offset_ms_idx" ON "SessionAnalysisWindow"("session_analysis_id", "start_offset_ms");

-- CreateIndex
CREATE UNIQUE INDEX "SessionAnalysisWindow_session_analysis_id_start_offset_ms_key" ON "SessionAnalysisWindow"("session_analysis_id", "start_offset_ms");

-- AddForeignKey
ALTER TABLE "SessionAnalysis" ADD CONSTRAINT "SessionAnalysis_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "Session"("session_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SessionAnalysisWindow" ADD CONSTRAINT "SessionAnalysisWindow_session_analysis_id_fkey" FOREIGN KEY ("session_analysis_id") REFERENCES "SessionAnalysis"("session_analysis_id") ON DELETE CASCADE ON UPDATE CASCADE;
