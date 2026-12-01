// tests/integration/04-ai-recommendations-alerts.test.js
// ─────────────────────────────────────────────────────────────────────────────
// Verifies:
//   1. Completed ML analysis creates Exercise_Recomendation rows for the
//      session owner (and is idempotent on retries).
//   2. Another user cannot read or log another user's recommendations.
//   3. Clinical restriction flag blocks recommendation generation & logging.
//   4. Sustained UNFAVORABLE posture creates an Alert row and user can dismiss it.
// ─────────────────────────────────────────────────────────────────────────────
import supertest from "supertest";
import app from "../../src/app.js";
import { analysisRepository } from "../../src/modules/analyses/analysis.repository.js";
import { alertService } from "../../src/modules/alerts/alert.service.js";
import {
  db,
  disconnectDB,
  clearDatabase,
  TRUSTED_ORIGIN,
  createVerifiedUser,
  provisionDevice,
  pairDevice,
  calibrateDevice,
} from "../helpers/setup.js";

const request = supertest(app);

jest.mock("../../src/utils/mailService.js", () => ({
  sendEmailVerificationOtp: jest.fn().mockResolvedValue(undefined),
  sendPasswordResetLink: jest.fn().mockResolvedValue(undefined),
}));

const SEED_EXERCISES = [
  {
    code: "POSTURE_RESET",
    title: "Seated Posture Reset & Shoulder Blade Squeeze",
    description: "Posture reset drill",
    target_area: "Upper Back & Shoulders",
    difficulty_level: "BEGINNER",
    duration_sec: 120,
  },
  {
    code: "UPPER_BACK_MOBILITY",
    title: "Gentle Thoracic Extension & Chest Opener",
    description: "Thoracic mobility drill",
    target_area: "Thoracic Spine & Chest",
    difficulty_level: "BEGINNER",
    duration_sec: 150,
  },
  {
    code: "BEND_AWARENESS",
    title: "Hip-Hinge & Bending Awareness Drill",
    description: "Bend awareness drill",
    target_area: "Lower Back & Core",
    difficulty_level: "BEGINNER",
    duration_sec: 120,
  },
  {
    code: "BREATHING_ALIGNMENT",
    title: "Standing Break & Diaphragmatic Alignment",
    description: "Alignment recovery break",
    target_area: "Full Spine & Core",
    difficulty_level: "BEGINNER",
    duration_sec: 180,
  },
];

beforeAll(async () => {
  for (const item of SEED_EXERCISES) {
    await db.exercise.upsert({
      where: { code: item.code },
      update: item,
      create: item,
    });
  }
});

beforeEach(async () => clearDatabase());
afterAll(async () => disconnectDB());

async function createFinalizedSessionForUser(email, serial) {
  const { cookie, user } = await createVerifiedUser(request, { email });
  const { serialNumber, setupCode } = await provisionDevice(serial);
  const { device, deviceAuthHeader } = await pairDevice(request, cookie, {
    serialNumber,
    setupCode,
  });
  await calibrateDevice(request, cookie, deviceAuthHeader, device.device_id);

  const sessionRes = await request
    .post("/api/sessions")
    .set("Cookie", cookie)
    .set("Origin", TRUSTED_ORIGIN)
    .send({ deviceId: device.device_id });
  const sessionId = sessionRes.body.data.session.session_id;

  await request
    .post(`/api/sessions/${sessionId}/complete`)
    .set("Cookie", cookie)
    .set("Origin", TRUSTED_ORIGIN);
  await request
    .post(`/api/device/sessions/${sessionId}/finalize`)
    .set("Authorization", deviceAuthHeader);

  const analysis = await db.sessionAnalysis.findUnique({
    where: { session_id: sessionId },
  });

  return { cookie, user, device, sessionId, analysisId: analysis.session_analysis_id };
}

function mockMlResult({ slouchPercent, bendPercent }) {
  const uprightPercent = Math.max(0, 100 - slouchPercent - bendPercent);
  return {
    modelVersion: "et-v1",
    windowCount: 10,
    slouchPercent,
    percentByLabel: {
      sit_upright: uprightPercent,
      sit_slouch: slouchPercent,
      bend: bendPercent,
    },
    windows: Array.from({ length: 10 }, (_, idx) => ({
      startMs: idx * 1000,
      label: idx < 5 ? "sit_slouch" : "sit_upright",
      activity: "SITTING",
      is_unfavorable: idx < 5,
      confidence: 0.9,
    })),
  };
}

describe("AI analysis -> user-specific exercise recommendations", () => {
  test("creates recommendations only for the session owner and prevents duplicates on retry", async () => {
    const owner = await createFinalizedSessionForUser("owner-ex@test.com", "UNSLOUCH-EX-1");
    const other = await createVerifiedUser(request, { email: "other-ex@test.com" });

    const mlResult = mockMlResult({ slouchPercent: 50, bendPercent: 10 });

    // Simulate worker completing analysis twice (retry safety check)
    await analysisRepository.completeAnalysis(owner.analysisId, mlResult);
    await analysisRepository.completeAnalysis(owner.analysisId, mlResult);

    // Session summary posture seconds should be populated alongside COMPLETED status
    const updatedSession = await db.session.findUnique({
      where: { session_id: owner.sessionId },
    });
    expect(updatedSession.status).toBe("COMPLETED");
    expect(updatedSession.total_slouch_sec).toBe(5);
    expect(updatedSession.total_good_posture_sec).toBe(5);

    // Owner sees 2 recommendations (POSTURE_RESET + UPPER_BACK_MOBILITY)
    const ownerRes = await request
      .get(`/api/sessions/${owner.sessionId}/recommendations`)
      .set("Cookie", owner.cookie);

    expect(ownerRes.status).toBe(200);
    expect(ownerRes.body.data.recommendations).toHaveLength(2);
    expect(
      ownerRes.body.data.recommendations.every((r) => r.user_id === owner.user.user_id),
    ).toBe(true);

    // Other user gets 404 on owner's session recommendations and empty list on their own history
    const otherSessionRes = await request
      .get(`/api/sessions/${owner.sessionId}/recommendations`)
      .set("Cookie", other.cookie);
    expect(otherSessionRes.status).toBe(404);

    const otherListRes = await request
      .get("/api/exercise-recommendations")
      .set("Cookie", other.cookie);
    expect(otherListRes.status).toBe(200);
    expect(otherListRes.body.data.recommendations).toHaveLength(0);

    // Owner can log completion; other user gets 404
    const recId = ownerRes.body.data.recommendations[0].recommendation_id;
    const otherLogRes = await request
      .post(`/api/exercise-recommendations/${recId}/logs`)
      .set("Cookie", other.cookie)
      .set("Origin", TRUSTED_ORIGIN)
      .send({ durationPerformedSec: 120, isCompleted: true });
    expect(otherLogRes.status).toBe(404);

    const ownerLogRes = await request
      .post(`/api/exercise-recommendations/${recId}/logs`)
      .set("Cookie", owner.cookie)
      .set("Origin", TRUSTED_ORIGIN)
      .send({ durationPerformedSec: 120, isCompleted: true });
    expect(ownerLogRes.status).toBe(201);
    expect(ownerLogRes.body.data.log.is_completed).toBe(true);
  });

  test("skips recommendations when user has exercise_guidance_restricted=true", async () => {
    const owner = await createFinalizedSessionForUser("restricted@test.com", "UNSLOUCH-EX-2");
    await db.user.update({
      where: { user_id: owner.user.user_id },
      data: { exercise_guidance_restricted: true },
    });

    await analysisRepository.completeAnalysis(
      owner.analysisId,
      mockMlResult({ slouchPercent: 60, bendPercent: 10 }),
    );

    const res = await request
      .get(`/api/sessions/${owner.sessionId}/recommendations`)
      .set("Cookie", owner.cookie);

    expect(res.status).toBe(200);
    expect(res.body.data.restricted).toBe(true);
    expect(res.body.data.recommendations).toHaveLength(0);
  });
});

describe("Live posture alerts -> persistence & dismissal", () => {
  test("creates an alert after sustained UNFAVORABLE posture and allows owner to dismiss", async () => {
    const { cookie, user, device } = await createVerifiedUser(request, {
      email: "alert@test.com",
    }).then(async ({ cookie, user }) => {
      const { serialNumber, setupCode } = await provisionDevice("UNSLOUCH-AL-1");
      const { device, deviceAuthHeader } = await pairDevice(request, cookie, {
        serialNumber,
        setupCode,
      });
      await calibrateDevice(request, cookie, deviceAuthHeader, device.device_id);
      return { cookie, user, device };
    });

    const sessionRes = await request
      .post("/api/sessions")
      .set("Cookie", cookie)
      .set("Origin", TRUSTED_ORIGIN)
      .send({ deviceId: device.device_id });
    const session = sessionRes.body.data.session;

    const t0 = new Date("2026-11-29T10:00:00.000Z");
    const t11 = new Date("2026-11-29T10:00:11.000Z");

    const first = await alertService.evaluatePostureStatus({
      session,
      status: "UNFAVORABLE",
      pitchDeviation: 20,
      rollDeviation: 1,
      observedAt: t0,
    });
    expect(first).toBeNull(); // below 10s default threshold

    const second = await alertService.evaluatePostureStatus({
      session,
      status: "UNFAVORABLE",
      pitchDeviation: 22.5,
      rollDeviation: 1.2,
      observedAt: t11,
    });
    expect(second).not.toBeNull();
    expect(second.type).toBe("posture_alert");

    const listRes = await request
      .get(`/api/sessions/${session.session_id}/alerts`)
      .set("Cookie", cookie);
    expect(listRes.status).toBe(200);
    expect(listRes.body.data.alerts).toHaveLength(1);

    const alertId = listRes.body.data.alerts[0].alert_id;
    const dismissRes = await request
      .patch(`/api/alerts/${alertId}/dismiss`)
      .set("Cookie", cookie)
      .set("Origin", TRUSTED_ORIGIN);
    expect(dismissRes.status).toBe(200);
    expect(dismissRes.body.data.alert.dismissed_or_corrected).toBe(true);
  });
});
