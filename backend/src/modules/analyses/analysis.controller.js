import { sendSuccess } from "../../utils/apiResponse.js";
import { analysisRepository } from "./analysis.repository.js";
import { AppError } from "../../utils/AppError.js";

export const getSessionAnalysis = async (req, res) => {
  const analysis = await analysisRepository.findForOwnedSession(
    req.validatedParams.sessionId,
    req.user.user_id,
  );

  if (!analysis) {
    throw new AppError(
      "Analysis is not available for this session",
      404,
    );
  }

  return sendSuccess(res, {
    message: "Session analysis retrieved successfully",
    data: {
      analysis,
    },
  });
};

export const retrySessionAnalysis = async (req, res) => {
  const result = await analysisRepository.retryForOwnedSession(
    req.validatedParams.sessionId,
    req.user.user_id,
  );

  if (!result) {
    throw new AppError("Session analysis was not found", 404);
  }

  if (result.alreadyCompleted) {
    throw new AppError("Completed analysis cannot be retried", 409);
  }

  return sendSuccess(res, {
    message: result.alreadyQueued
      ? "Session analysis is already queued"
      : "Session analysis re-queued successfully",
    data: {
      analysis: result.analysis,
    },
  });
};