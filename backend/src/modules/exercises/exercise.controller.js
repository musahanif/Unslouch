import { sendSuccess } from "../../utils/apiResponse.js";
import { exerciseService } from "./exercise.service.js";

export const listExercises = async (_req, res) => {
  const data = await exerciseService.listCatalogue();
  return sendSuccess(res, {
    message: "Exercises retrieved successfully",
    data,
  });
};

export const getSessionRecommendations = async (req, res) => {
  const data = await exerciseService.getSessionRecommendations(
    req.user,
    req.validatedParams.sessionId,
  );
  return sendSuccess(res, {
    message: "Session exercise recommendations retrieved successfully",
    data,
  });
};

export const listUserRecommendations = async (req, res) => {
  const data = await exerciseService.listUserRecommendations(
    req.user,
    req.validatedQuery.limit,
  );
  return sendSuccess(res, {
    message: "Exercise recommendations retrieved successfully",
    data,
  });
};

export const logExerciseCompletion = async (req, res) => {
  const log = await exerciseService.logCompletion(
    req.user,
    req.validatedParams.recommendationId,
    req.validatedBody,
  );
  return sendSuccess(res, {
    statusCode: 201,
    message: "Exercise log recorded successfully",
    data: { log },
  });
};

export const logCatalogueExerciseCompletion = async (req, res) => {
  const log = await exerciseService.logCatalogueCompletion(
    req.user,
    req.validatedParams.exerciseId,
    req.validatedBody,
  );
  return sendSuccess(res, {
    statusCode: 201,
    message: "Exercise log recorded successfully",
    data: { log },
  });
};

export const listUserExerciseLogs = async (req, res) => {
  const data = await exerciseService.listUserLogs(
    req.user,
    req.validatedQuery.limit,
  );
  return sendSuccess(res, {
    message: "Exercise logs retrieved successfully",
    data,
  });
};
