import { prisma } from "../../config/db.js";

const exerciseSelect = {
  exercise_id: true,
  code: true,
  title: true,
  description: true,
  target_area: true,
  difficulty_level: true,
  duration_sec: true,
  instructions: true,
  safety_note: true,
  image_url: true,
};

const recommendationSelect = {
  recommendation_id: true,
  user_id: true,
  exercise_id: true,
  session_id: true,
  reason_pattern: true,
  created_at: true,
  exercise: {
    select: exerciseSelect,
  },
  exercise_logs: {
    orderBy: { completed_at: "desc" },
    select: {
      log_id: true,
      completed_at: true,
      duration_performed_sec: true,
      is_completed: true,
    },
  },
};

export const exerciseRepository = {
  listCatalogue() {
    return prisma.exercise.findMany({
      select: exerciseSelect,
      orderBy: { title: "asc" },
    });
  },

  findByCodes(codes, db = prisma) {
    return db.exercise.findMany({
      where: { code: { in: codes } },
      select: {
        exercise_id: true,
        code: true,
      },
    });
  },

  upsertSessionRecommendations(rows, db = prisma) {
    return db.exercise_Recomendation.createMany({
      data: rows,
      skipDuplicates: true, // relies on @@unique([session_id, exercise_id])
    });
  },

  listForOwnedSession(sessionId, userId) {
    return prisma.exercise_Recomendation.findMany({
      where: {
        session_id: sessionId,
        user_id: userId,
      },
      select: recommendationSelect,
      orderBy: { created_at: "asc" },
    });
  },

  listForUser(userId, limit = 50) {
    return prisma.exercise_Recomendation.findMany({
      where: { user_id: userId },
      select: recommendationSelect,
      orderBy: { created_at: "desc" },
      take: limit,
    });
  },

  findExerciseById(exerciseId) {
    return prisma.exercise.findUnique({
      where: { exercise_id: exerciseId },
      select: exerciseSelect,
    });
  },

  findOwnedRecommendation(recommendationId, userId) {
    return prisma.exercise_Recomendation.findFirst({
      where: {
        recommendation_id: recommendationId,
        user_id: userId,
      },
      select: {
        recommendation_id: true,
        user_id: true,
        exercise_id: true,
        session_id: true,
      },
    });
  },

  createExerciseLog(data) {
    return prisma.exercise_Log.create({
      data,
      select: {
        log_id: true,
        user_id: true,
        exercise_id: true,
        recommendation_id: true,
        completed_at: true,
        duration_performed_sec: true,
        is_completed: true,
      },
    });
  },

  listUserLogs(userId, limit = 100) {
    return prisma.exercise_Log.findMany({
      where: { user_id: userId, is_completed: true },
      orderBy: { completed_at: "desc" },
      take: limit,
      select: {
        log_id: true,
        user_id: true,
        exercise_id: true,
        recommendation_id: true,
        completed_at: true,
        duration_performed_sec: true,
        is_completed: true,
        exercise: {
          select: exerciseSelect,
        },
      },
    });
  },
};
