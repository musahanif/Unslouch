import { prisma } from "../../config/db.js";
import { AppError } from "../../utils/AppError.js";

const DEFAULT_ALERT_THRESHOLD_SEC = 10;
const ALERT_COOLDOWN_MS = 30_000;

// In-memory state per sessionId: { startedAtMs, lastAlertAtMs }
const slouchStates = new Map();

export const alertService = {
  async evaluatePostureStatus({
    session,
    status,
    pitchDeviation,
    rollDeviation,
    observedAt,
  }) {
    const sessionId = session.session_id;
    const observedMs = observedAt.getTime();

    if (status !== "UNFAVORABLE") {
      slouchStates.delete(sessionId);
      return null;
    }

    let state = slouchStates.get(sessionId);
    if (!state) {
      state = { startedAtMs: observedMs, lastAlertAtMs: 0 };
      slouchStates.set(sessionId, state);
    }

    const slouchDurationSec = Math.max(
      0,
      Math.floor((observedMs - state.startedAtMs) / 1000),
    );

    const user = await prisma.user.findUnique({
      where: { user_id: session.user_id },
      select: { posture_alert_threshold_sec: true },
    });

    const thresholdSec =
      user?.posture_alert_threshold_sec ?? DEFAULT_ALERT_THRESHOLD_SEC;

    if (slouchDurationSec < thresholdSec) {
      return null;
    }

    if (
      state.lastAlertAtMs > 0 &&
      observedMs - state.lastAlertAtMs < ALERT_COOLDOWN_MS
    ) {
      return null;
    }

    state.lastAlertAtMs = observedMs;

    const triggerReason =
      Math.abs(pitchDeviation) >= Math.abs(rollDeviation)
        ? `Forward slouch (${pitchDeviation.toFixed(1)} deg) for ${slouchDurationSec}s`
        : `Side lean (${rollDeviation.toFixed(1)} deg) for ${slouchDurationSec}s`;

    const alert = await prisma.alert.create({
      data: {
        session_id: sessionId,
        user_id: session.user_id,
        triggered_at: observedAt,
        trigger_reason: triggerReason,
        slouch_duration_sec: slouchDurationSec,
        dismissed_or_corrected: false,
      },
    });

    return {
      type: "posture_alert",
      alertId: alert.alert_id,
      sessionId: alert.session_id,
      deviceId: session.device_id,
      reason: alert.trigger_reason,
      slouchDurationSec: alert.slouch_duration_sec,
      triggeredAt: alert.triggered_at.toISOString(),
    };
  },

  clearSessionState(sessionId) {
    if (sessionId) {
      slouchStates.delete(sessionId);
    }
  },

  async listForOwnedSession(sessionId, userId) {
    const session = await prisma.session.findFirst({
      where: { session_id: sessionId, user_id: userId },
      select: { session_id: true },
    });

    if (!session) {
      throw new AppError("Session was not found", 404);
    }

    return prisma.alert.findMany({
      where: { session_id: sessionId, user_id: userId },
      orderBy: { triggered_at: "desc" },
    });
  },

  async dismissOwnedAlert(alertId, userId) {
    const updated = await prisma.alert.updateMany({
      where: { alert_id: alertId, user_id: userId },
      data: { dismissed_or_corrected: true },
    });

    if (updated.count === 0) {
      throw new AppError("Alert was not found", 404);
    }

    return prisma.alert.findUnique({ where: { alert_id: alertId } });
  },
};
