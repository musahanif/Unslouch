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