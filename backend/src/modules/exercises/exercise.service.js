import { AppError } from "../../utils/AppError.js";
import { sessionRepository } from "../sessions/session.repository.js";
import {
  CLINICAL_RESTRICTION_MESSAGE,
  EXERCISE_CODES,
  RECOMMENDATION_RULES,
  SAFETY_NOTICE,
} from "./exercise.config.js";
import { exerciseRepository } from "./exercise.repository.js";

const selectRuleMatches = ({ windowCount, slouchPercent, percentByLabel }) => {
  if (!Number.isFinite(windowCount) || windowCount < RECOMMENDATION_RULES.MIN_WINDOWS) {
    return [];
  }

  const bendPercent = Number(percentByLabel?.bend ?? 0);
  const matches = [];

  if (slouchPercent >= RECOMMENDATION_RULES.HIGH_SLOUCH_THRESHOLD_PERCENT) {
    matches.push({
      code: EXERCISE_CODES.POSTURE_RESET,
      reasonPattern: `High sitting slouch (${slouchPercent.toFixed(1)}%)`,
    });
    matches.push({
      code: EXERCISE_CODES.UPPER_BACK_MOBILITY,
      reasonPattern: `Sustained sitting slouch (${slouchPercent.toFixed(1)}%)`,
    });
  } else if (slouchPercent >= RECOMMENDATION_RULES.SLOUCH_THRESHOLD_PERCENT) {
    matches.push({
      code: EXERCISE_CODES.POSTURE_RESET,
      reasonPattern: `Elevated sitting slouch (${slouchPercent.toFixed(1)}%)`,
    });
  }

  if (bendPercent >= RECOMMENDATION_RULES.BEND_THRESHOLD_PERCENT) {
    matches.push({
      code: EXERCISE_CODES.BEND_AWARENESS,
      reasonPattern: `Frequent forward bending (${bendPercent.toFixed(1)}%)`,
    });
  }

  // Positive maintenance option when overall posture was good
  if (matches.length === 0) {
    matches.push({
      code: EXERCISE_CODES.BREATHING_ALIGNMENT,
      reasonPattern: "Good posture session — optional recovery alignment break",
    });
  }

  return matches.slice(0, RECOMMENDATION_RULES.MAX_RECOMMENDATIONS_PER_SESSION);
};

export const exerciseService = {
  async listCatalogue() {
    const exercises = await exerciseRepository.listCatalogue();
    return {
      exercises,
      safetyNotice: SAFETY_NOTICE,
    };
  },

  /**
   * Called inside analysisRepository.completeAnalysis() transaction.
   * Uses `tx` so analysis + recommendations + COMPLETED status commit atomically.
   */
  async createRecommendationsForCompletedAnalysis(tx, { sessionId, result }) {
    const session = await tx.session.findUnique({
      where: { session_id: sessionId },
      select: {
        session_id: true,
        user_id: true,
        user: {
          select: {
            exercise_guidance_restricted: true,
          },
        },
      },
    });

    if (!session || session.user.exercise_guidance_restricted) {
      return [];
    }

    const matches = selectRuleMatches({
      windowCount: result.windowCount,
      slouchPercent: result.slouchPercent,
      percentByLabel: result.percentByLabel,
    });

    if (matches.length === 0) {
      return [];
    }

    const exercises = await exerciseRepository.findByCodes(
      matches.map((m) => m.code),
      tx,
    );
    const idByCode = new Map(exercises.map((e) => [e.code, e.exercise_id]));

    const rows = matches
      .map((m) => {
        const exerciseId = idByCode.get(m.code);
        if (!exerciseId) return null;
        return {
          user_id: session.user_id,
          exercise_id: exerciseId,
          session_id: session.session_id,
          reason_pattern: m.reasonPattern,
        };
      })
      .filter(Boolean);

    if (rows.length > 0) {
      await exerciseRepository.upsertSessionRecommendations(rows, tx);
    }

    return rows;
  },

  async getSessionRecommendations(user, sessionId) {
    const session = await sessionRepository.findOwnedByUser(sessionId, user.user_id);
    if (!session) {
      throw new AppError("Session was not found", 404);
    }

    if (user.exercise_guidance_restricted) {
      return {
        recommendations: [],
        restricted: true,
        safetyNotice: CLINICAL_RESTRICTION_MESSAGE,
      };
    }

    const recommendations = await exerciseRepository.listForOwnedSession(
      sessionId,
      user.user_id,
    );

    return {
      recommendations,
      restricted: false,
      safetyNotice: SAFETY_NOTICE,
    };
  },

  async listUserRecommendations(user, limit) {
    const completedSessions = await sessionRepository.listForUser(
      user.user_id,
      50,
    );
    const hasCompletedSession = completedSessions.some(
      (s) => s.status === "COMPLETED",
    );

    if (user.exercise_guidance_restricted) {
      return {
        recommendations: [],
        hasCompletedSession,
        restricted: true,
        safetyNotice: CLINICAL_RESTRICTION_MESSAGE,
      };
    }

    const recommendations = await exerciseRepository.listForUser(user.user_id, limit);
    return {
      recommendations,
      hasCompletedSession,
      restricted: false,
      safetyNotice: SAFETY_NOTICE,
    };
  },

  async logCompletion(user, recommendationId, { durationPerformedSec, isCompleted }) {
    if (user.exercise_guidance_restricted) {
      throw new AppError(CLINICAL_RESTRICTION_MESSAGE, 403);
    }

    const recommendation = await exerciseRepository.findOwnedRecommendation(
      recommendationId,
      user.user_id,
    );

    if (!recommendation) {
      throw new AppError("Exercise recommendation was not found", 404);
    }

    return exerciseRepository.createExerciseLog({
      user_id: user.user_id,
      exercise_id: recommendation.exercise_id,
      recommendation_id: recommendation.recommendation_id,
      duration_performed_sec: durationPerformedSec ?? null,
      is_completed: isCompleted,
      completed_at: isCompleted ? new Date() : null,
    });
  },

  async logCatalogueCompletion(user, exerciseId, { durationPerformedSec, isCompleted }) {
    if (user.exercise_guidance_restricted) {
      throw new AppError(CLINICAL_RESTRICTION_MESSAGE, 403);
    }

    const exercise = await exerciseRepository.findExerciseById(exerciseId);
    if (!exercise) {
      throw new AppError("Exercise was not found", 404);
    }

    return exerciseRepository.createExerciseLog({
      user_id: user.user_id,
      exercise_id: exercise.exercise_id,
      recommendation_id: null,
      duration_performed_sec: durationPerformedSec ?? null,
      is_completed: isCompleted,
      completed_at: isCompleted ? new Date() : null,
    });
  },

  async listUserLogs(user, limit) {
    const logs = await exerciseRepository.listUserLogs(user.user_id, limit);
    return { logs };
  },
};