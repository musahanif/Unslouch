// tests/integration/05-backend-hardening.test.js
// ─────────────────────────────────────────────────────────────────────────────
// Verifies:
//   1. PATCH /api/auth/me profile & posture-alert threshold updates
//   2. Rate limiter middleware returns 429 + Retry-After when limit exceeded
//   3. analysisRepository.failAnalysis transitions session to FAILED after max attempts
//   4. WebSocket /ws/device -> /ws/user relays posture_status, posture_alert, and UNKNOWN on close
// ─────────────────────────────────────────────────────────────────────────────
import { createServer } from "node:http";
import express from "express";
import supertest from "supertest";
import WebSocket from "ws";

import app from "../../src/app.js";
import { env } from "../../src/config/env.js";
import { createRateLimiter } from "../../src/middlewares/rateLimitMiddleware.js";
import { errorMiddleware } from "../../src/middlewares/errorMiddleware.js";
import { analysisRepository } from "../../src/modules/analyses/analysis.repository.js";
import { attachRealtimeServer } from "../../src/realtime/realtimeServer.js";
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

beforeEach(async () => clearDatabase());
afterAll(async () => disconnectDB());

const waitForMessage = (ws, predicate, timeoutMs = 4000) =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      ws.off("message", onMessage);
      reject(new Error("Timed out waiting for WebSocket message"));
    }, timeoutMs);

    function onMessage(raw) {
      const msg = JSON.parse(raw.toString());
      if (predicate(msg)) {
        clearTimeout(timer);
        ws.off("message", onMessage);
        resolve(msg);
      }
    }

    ws.on("message", onMessage);
  });

describe("PATCH /api/auth/me — Profile & Posture Settings", () => {
  test("updates posture_alert_threshold_sec, scoliosis_type, and exercise_guidance_restricted", async () => {
    const { cookie } = await createVerifiedUser(request, { email: "profile@test.com" });

    const res = await request
      .patch("/api/auth/me")
      .set("Cookie", cookie)
      .set("Origin", TRUSTED_ORIGIN)
      .send({
        name: "Updated Name",
        scoliosis_type: "THORACIC",
        target_daily_exercise_min: 20,
        posture_alert_threshold_sec: 15,
        exercise_guidance_restricted: true,
      });

    expect(res.status).toBe(200);
    expect(res.body.data.user).toMatchObject({
      name: "Updated Name",
      scoliosis_type: "THORACIC",
      target_daily_exercise_min: 20,
      posture_alert_threshold_sec: 15,
      exercise_guidance_restricted: true,
    });
  });

  test("rejects empty update body with 400 and unauthenticated request with 401", async () => {
    const { cookie } = await createVerifiedUser(request, { email: "profile2@test.com" });

    const emptyRes = await request
      .patch("/api/auth/me")
      .set("Cookie", cookie)
      .set("Origin", TRUSTED_ORIGIN)
      .send({});
    expect(emptyRes.status).toBe(400);

    const unauthRes = await request
      .patch("/api/auth/me")
      .set("Origin", TRUSTED_ORIGIN)
      .send({ name: "Hacker" });
    expect(unauthRes.status).toBe(401);
  });
});

describe("Rate limiter middleware", () => {
  test("returns 429 with Retry-After header after exceeding max requests", async () => {
    const miniApp = express();
    miniApp.post(
      "/limited",
      createRateLimiter({ windowMs: 60_000, max: 2, keyPrefix: "test", skipInTest: false }),
      (_req, res) => res.status(200).json({ ok: true }),
    );
    miniApp.use(errorMiddleware);

    const miniReq = supertest(miniApp);
    expect((await miniReq.post("/limited")).status).toBe(200);
    expect((await miniReq.post("/limited")).status).toBe(200);

    const blocked = await miniReq.post("/limited");
    expect(blocked.status).toBe(429);
    expect(blocked.headers["retry-after"]).toBeDefined();
  });
});

describe("Analysis failure & retry handling", () => {
  test("marks SessionAnalysis and Session FAILED once max attempts are reached", async () => {
    const { cookie } = await createVerifiedUser(request, { email: "fail@test.com" });
    const { serialNumber, setupCode } = await provisionDevice("UNSLOUCH-FAIL-1");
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

    const pending = await db.sessionAnalysis.findUnique({ where: { session_id: sessionId } });
    await db.sessionAnalysis.update({
      where: { session_analysis_id: pending.session_analysis_id },
      data: { attempt_count: env.ANALYSIS_MAX_ATTEMPTS, status: "PROCESSING" },
    });

    await analysisRepository.failAnalysis(
      pending.session_analysis_id,
      "ML analysis service is unavailable",
    );

    const failedAnalysis = await db.sessionAnalysis.findUnique({
      where: { session_analysis_id: pending.session_analysis_id },
    });
    const failedSession = await db.session.findUnique({ where: { session_id: sessionId } });

    expect(failedAnalysis.status).toBe("FAILED");
    expect(failedAnalysis.error_message).toMatch(/unavailable/i);
    expect(failedSession.status).toBe("FAILED");
  });
});

describe("WebSocket /ws/device -> /ws/user realtime relay & posture alerts", () => {
  test("relays posture_status, triggers posture_alert after threshold, and emits UNKNOWN on disconnect", async () => {
    const { cookie } = await createVerifiedUser(request, { email: "ws@test.com" });
    await request
      .patch("/api/auth/me")
      .set("Cookie", cookie)
      .set("Origin", TRUSTED_ORIGIN)
      .send({ posture_alert_threshold_sec: 3 });

    const { serialNumber, setupCode } = await provisionDevice("UNSLOUCH-WS-1");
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
    const session = sessionRes.body.data.session;

    const httpServer = createServer(app);
    const realtime = attachRealtimeServer(httpServer);
    await new Promise((resolve) => httpServer.listen(0, "127.0.0.1", resolve));
    const port = httpServer.address().port;

    const userCookie = Array.isArray(cookie) ? cookie[0].split(";")[0] : cookie;
    const userWs = new WebSocket(`ws://127.0.0.1:${port}/ws/user`, {
      headers: { Cookie: userCookie, Origin: TRUSTED_ORIGIN },
    });
    const deviceWs = new WebSocket(`ws://127.0.0.1:${port}/ws/device`, {
      headers: { Authorization: deviceAuthHeader },
    });

    try {
      await Promise.all([
        waitForMessage(userWs, (m) => m.type === "connected"),
        waitForMessage(deviceWs, (m) => m.type === "connected"),
      ]);

      userWs.send(JSON.stringify({ type: "subscribe", deviceId: device.device_id }));
      await waitForMessage(userWs, (m) => m.type === "subscribed");

      // Send first UNFAVORABLE update (t=0s)
      const statusPromise = waitForMessage(
        userWs,
        (m) => m.type === "posture_status" && m.status === "UNFAVORABLE",
      );
      deviceWs.send(
        JSON.stringify({
          type: "posture_status",
          sessionId: session.session_id,
          calibrationId: session.calibration_id,
          status: "UNFAVORABLE",
          pitchDeviation: 21.5,
          rollDeviation: 1.0,
          observedAt: "2026-11-29T10:00:00.000Z",
        }),
      );
      const relayed = await statusPromise;
      expect(relayed.pitchDeviation).toBe(21.5);

      // Wait >750ms server throttle, then send UNFAVORABLE at t+4s (> 3s threshold)
      await new Promise((r) => setTimeout(r, 850));
      const alertPromise = waitForMessage(userWs, (m) => m.type === "posture_alert");
      deviceWs.send(
        JSON.stringify({
          type: "posture_status",
          sessionId: session.session_id,
          calibrationId: session.calibration_id,
          status: "UNFAVORABLE",
          pitchDeviation: 23.0,
          rollDeviation: 1.1,
          observedAt: "2026-11-29T10:00:04.000Z",
        }),
      );
      const alertMsg = await alertPromise;
      expect(alertMsg.slouchDurationSec).toBe(4);

      // Disconnecting device must notify subscribed user with UNKNOWN
      const unknownPromise = waitForMessage(
        userWs,
        (m) => m.type === "posture_status" && m.status === "UNKNOWN",
      );
      deviceWs.close();
      const unknownMsg = await unknownPromise;
      expect(unknownMsg.deviceId).toBe(device.device_id);
    } finally {
      userWs.close();
      deviceWs.close();
      await realtime.close();
      await new Promise((resolve) => httpServer.close(resolve));
    }
  });
});
