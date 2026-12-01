import type { ExerciseLogWithExercise } from "@/lib/api/exercise-api";
import type { Exercise, ExerciseLog, ExerciseRecommendation } from "@/types/api";

export function localDateKey(dateInput: Date | string): string {
  const d = typeof dateInput === "string" ? new Date(dateInput) : dateInput;
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export type CompletedExerciseEntry = {
  log: ExerciseLog;
  exercise: Exercise;
  recommendationId: string | null;
};

/**
 * Aggregates Exercise_Log completion records (both recommendation-linked and
 * catalogue-completed logs) using local calendar dates.
 */
export function computeExerciseProgress(
  recommendations: ExerciseRecommendation[],
  directLogs: ExerciseLogWithExercise[] = [],
) {
  const todayKey = localDateKey(new Date());
  let totalSecToday = 0;
  const seenLogIds = new Set<string>();
  const completedLogs: CompletedExerciseEntry[] = [];
  const completedExerciseIds = new Set<string>();
  const completedTodayExerciseIds = new Set<string>();

  const recordLog = (
    log: ExerciseLog,
    exercise: Exercise,
    recommendationId: string | null,
  ) => {
    if (!log.is_completed || seenLogIds.has(log.log_id)) return;
    seenLogIds.add(log.log_id);

    completedExerciseIds.add(exercise.exercise_id);
    completedLogs.push({ log, exercise, recommendationId });

    if (log.completed_at && localDateKey(log.completed_at) === todayKey) {
      completedTodayExerciseIds.add(exercise.exercise_id);
      totalSecToday += log.duration_performed_sec ?? exercise.duration_sec ?? 60;
    }
  };

  for (const row of directLogs) {
    recordLog(row, row.exercise, row.recommendation_id);
  }

  for (const rec of recommendations) {
    for (const log of rec.exercise_logs) {
      recordLog(log, rec.exercise, rec.recommendation_id);
    }
  }

  completedLogs.sort((a, b) => {
    const ta = a.log.completed_at ? new Date(a.log.completed_at).getTime() : 0;
    const tb = b.log.completed_at ? new Date(b.log.completed_at).getTime() : 0;
    return tb - ta;
  });

  const minutesToday =
    totalSecToday > 0 ? Math.max(1, Math.round(totalSecToday / 60)) : 0;

  return {
    totalSecToday,
    minutesToday,
    completedLogs,
    completedExerciseIds,
    completedTodayExerciseIds,
  };
}
