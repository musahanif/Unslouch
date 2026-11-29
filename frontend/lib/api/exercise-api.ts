import { request } from "@/lib/api/client";
import type {
  Exercise,
  ExerciseLog,
  ExerciseRecommendation,
} from "@/types/api";

export type ExerciseLogWithExercise = ExerciseLog & {
  exercise_id: string;
  recommendation_id: string | null;
  exercise: Exercise;
};

export const listExercises = () =>
  request<{ exercises: Exercise[]; safetyNotice: string }>("/api/exercises");

export const listExerciseRecommendations = (limit = 50) =>
  request<{
    recommendations: ExerciseRecommendation[];
    hasCompletedSession?: boolean;
    restricted: boolean;
    safetyNotice: string;
  }>(`/api/exercise-recommendations?limit=${limit}`);

export const listSessionRecommendations = (sessionId: string) =>
  request<{
    recommendations: ExerciseRecommendation[];
    restricted: boolean;
    safetyNotice: string;
  }>(`/api/sessions/${sessionId}/recommendations`);

export const listExerciseLogs = (limit = 100) =>
  request<{ logs: ExerciseLogWithExercise[] }>(
    `/api/exercises/logs?limit=${limit}`,
  );

export const logExerciseRecommendation = (
  recommendationId: string,
  payload: { durationPerformedSec?: number; isCompleted?: boolean } = {
    isCompleted: true,
  },
) =>
  request<{ log: ExerciseLog }>(
    `/api/exercise-recommendations/${recommendationId}/logs`,
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
  );

export const logCatalogueExercise = (
  exerciseId: string,
  payload: { durationPerformedSec?: number; isCompleted?: boolean } = {
    isCompleted: true,
  },
) =>
  request<{ log: ExerciseLog }>(`/api/exercises/${exerciseId}/logs`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
