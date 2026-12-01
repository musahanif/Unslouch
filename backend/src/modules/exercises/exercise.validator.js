import { z } from "zod";
import { AppError } from "../../utils/AppError.js";

const validate = (schema, source, target) => (req, _res, next) => {
  const result = schema.safeParse(req[source]);

  if (!result.success) {
    const errors = {};
    for (const issue of result.error.issues) {
      const key = issue.path.join(".") || source;
      errors[key] ??= issue.message;
    }
    next(new AppError("Request validation failed", 400, errors));
    return;
  }

  req[target] = result.data;
  next();
};

const listRecommendationsQuerySchema = z
  .object({
    limit: z.coerce.number().int().min(1).max(100).default(50),
  })
  .strict();

const recommendationIdParamSchema = z
  .object({
    recommendationId: z.string().cuid("Recommendation ID is invalid"),
  })
  .strict();

const exerciseIdParamSchema = z
  .object({
    exerciseId: z.string().cuid("Exercise ID is invalid"),
  })
  .strict();

const createExerciseLogSchema = z
  .object({
    durationPerformedSec: z.number().int().min(1).max(7200).optional(),
    isCompleted: z.boolean().default(true),
  })
  .strict();

export const validateListRecommendations = validate(
  listRecommendationsQuerySchema,
  "query",
  "validatedQuery",
);

export const validateRecommendationIdParam = validate(
  recommendationIdParamSchema,
  "params",
  "validatedParams",
);

export const validateExerciseIdParam = validate(
  exerciseIdParamSchema,
  "params",
  "validatedParams",
);

export const validateCreateExerciseLog = validate(
  createExerciseLogSchema,
  "body",
  "validatedBody",
);
