import { prisma } from "../../config/db.js";
import { env } from "../../config/env.js";
import { exerciseService } from "../exercises/exercise.service.js";

const analysisSelect = {
  session_analysis_id: true,
  session_id: true,
  status: true,
  model_version: true,
  window_count: true,
  slouch_percent: true,
  percent_by_label: true,
  attempt_count: true,
  processing_started_at: true,
  completed_at: true,
  error_message: true,
  created_at: true,
  updated_at: true,
};

export const analysisRepository = {
  createPendingForSession(sessionId) {
    return prisma.sessionAnalysis.upsert({
      where: {
        session_id: sessionId,
      },
      update: {},
      create: {
        session_id: sessionId,
        status: "PENDING",
      },
      select: analysisSelect,
    });
  },

  findForOwnedSession(sessionId, userId) {
    return prisma.sessionAnalysis.findFirst({
      where: {
        session_id: sessionId,
        session: {
          user_id: userId,
        },
      },
      select: {
        ...analysisSelect,
        windows: {
          orderBy: {
            start_offset_ms: "asc",
          },
          select: {
            start_offset_ms: true,
            label: true,
            activity: true,
            is_unfavorable: true,
            confidence: true,
          },
        },
      },
    });
  },

  async claimNextPending() {
    const staleBefore = new Date(Date.now() - env.ML_SERVICE_TIMEOUT_MS * 2);

    await prisma.sessionAnalysis.updateMany({
      where: {
        status: "PROCESSING",
        processing_started_at: {
          lt: staleBefore,
        },
        attempt_count: {
          lt: env.ANALYSIS_MAX_ATTEMPTS,
        },
      },
      data: {
        status: "PENDING",
        processing_started_at: null,
      },
    });

    const candidate = await prisma.sessionAnalysis.findFirst({
      where: {
        status: "PENDING",
        attempt_count: {
          lt: env.ANALYSIS_MAX_ATTEMPTS,
        },
      },
      orderBy: {
        created_at: "asc",
      },
      select: {
        session_analysis_id: true,
        session_id: true,
      },
    });

    if (!candidate) {
      return null;
    }

    const claimed = await prisma.sessionAnalysis.updateMany({
      where: {
        session_analysis_id: candidate.session_analysis_id,
        status: "PENDING",
        attempt_count: {
          lt: env.ANALYSIS_MAX_ATTEMPTS,
        },
      },
      data: {
        status: "PROCESSING",
        processing_started_at: new Date(),
        attempt_count: {
          increment: 1,
        },
        error_message: null,
      },
    });

    return claimed.count === 1 ? candidate : null;
  },

  getSessionSamples(sessionId) {
    return prisma.rawSensorSample.findMany({
      where: {
        batch: {
          session_id: sessionId,
        },
      },
      orderBy: [
        {
          batch: {
            started_at: "asc",
          },
        },
        {
          sample_index: "asc",
        },
      ],
      select: {
        offset_ms: true,
        ax: true,
        ay: true,
        az: true,
        gx: true,
        gy: true,
        gz: true,
        batch: {
          select: {
            started_at: true,
          },
        },
      },
    });
  },

  async completeAnalysis(analysisId, result) {
    await prisma.$transaction(async (tx) => {
      await tx.sessionAnalysisWindow.deleteMany({
        where: {
          session_analysis_id: analysisId,
        },
      });

      await tx.sessionAnalysisWindow.createMany({
        data: result.windows.map((window) => ({
          session_analysis_id: analysisId,
          start_offset_ms: window.startMs,
          label: window.label,
          activity: window.activity,
          is_unfavorable: window.is_unfavorable,
          confidence: window.confidence,
        })),
      });

      const analysis = await tx.sessionAnalysis.update({
        where: {
          session_analysis_id: analysisId,
        },
        data: {
          status: "COMPLETED",
          model_version: result.modelVersion,
          window_count: result.windowCount,
          slouch_percent: result.slouchPercent,
          percent_by_label: result.percentByLabel,
          completed_at: new Date(),
          processing_started_at: null,
          error_message: null,
        },
        select: {
          session_id: true,
        },
      });

      await exerciseService.createRecommendationsForCompletedAnalysis(tx, {
        sessionId: analysis.session_id,
        result,
      });

      await tx.session.update({
        where: {
          session_id: analysis.session_id,
        },
        data: {
          status: "COMPLETED",
        },
      });
    });
  },

  async failAnalysis(analysisId, errorMessage) {
    const analysis = await prisma.sessionAnalysis.findUnique({
      where: {
        session_analysis_id: analysisId,
      },
      select: {
        session_id: true,
        attempt_count: true,
      },
    });

    if (!analysis) {
      return;
    }

    const finalFailure = analysis.attempt_count >= env.ANALYSIS_MAX_ATTEMPTS;

    await prisma.$transaction(async (tx) => {
      await tx.sessionAnalysis.update({
        where: {
          session_analysis_id: analysisId,
        },
        data: {
          status: finalFailure ? "FAILED" : "PENDING",
          processing_started_at: null,
          error_message: errorMessage.slice(0, 1_000),
        },
      });

      if (finalFailure) {
        await tx.session.update({
          where: {
            session_id: analysis.session_id,
          },
          data: {
            status: "FAILED",
          },
        });
      }
    });
  },
};
