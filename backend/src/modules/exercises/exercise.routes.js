import { Router } from "express";
import { authenticate } from "../../middlewares/authMiddleware.js";
import { asyncHandler } from "../../utils/asyncHandler.js";
import {
  listExercises,
  listUserRecommendations,
  logExerciseCompletion,
} from "./exercise.controller.js";
import {
  validateCreateExerciseLog,
  validateListRecommendations,
  validateRecommendationIdParam,
} from "./exercise.validator.js";

const exerciseRoutes = Router();
const recommendationRoutes = Router();

/**
 * @swagger
 * tags:
 *   - name: Exercises
 *     description: Curated posture exercise catalogue and user recommendations
 */

/**
 * @swagger
 * /api/exercises:
 *   get:
 *     summary: Browse available posture exercises
 *     tags: [Exercises]
 *     security:
 *       - cookieAuth: []
 *     responses:
 *       200:
 *         description: Exercises retrieved successfully
 *       401:
 *         description: Authentication required
 */
exerciseRoutes.get("/", authenticate, asyncHandler(listExercises));

/**
 * @swagger
 * /api/exercise-recommendations:
 *   get:
 *     summary: List exercise recommendations for the authenticated user
 *     tags: [Exercises]
 *     security:
 *       - cookieAuth: []
 *     parameters:
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *           minimum: 1
 *           maximum: 100
 *           default: 50
 *     responses:
 *       200:
 *         description: Recommendations retrieved successfully
 */
recommendationRoutes.get(
  "/",
  authenticate,
  validateListRecommendations,
  asyncHandler(listUserRecommendations),
);

/**
 * @swagger
 * /api/exercise-recommendations/{recommendationId}/logs:
 *   post:
 *     summary: Mark a recommended exercise as completed
 *     tags: [Exercises]
 *     security:
 *       - cookieAuth: []
 *     parameters:
 *       - in: path
 *         name: recommendationId
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: false
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               durationPerformedSec:
 *                 type: integer
 *                 example: 120
 *               isCompleted:
 *                 type: boolean
 *                 default: true
 *     responses:
 *       201:
 *         description: Exercise completion logged
 *       403:
 *         description: Exercise guidance restricted for user
 *       404:
 *         description: Recommendation not found
 */
recommendationRoutes.post(
  "/:recommendationId/logs",
  authenticate,
  validateRecommendationIdParam,
  validateCreateExerciseLog,
  asyncHandler(logExerciseCompletion),
);

export { exerciseRoutes, recommendationRoutes };
