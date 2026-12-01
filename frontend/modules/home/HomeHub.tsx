"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { listDevices } from "@/lib/api/pair-api";
import { getActiveCalibration } from "@/lib/api/calibration-api";
import { listSessions } from "@/lib/api/session-api";
import {
  listExerciseLogs,
  listExerciseRecommendations,
} from "@/lib/api/exercise-api";
import { computeExerciseProgress } from "@/lib/utils/exercise-progress";
import { usePostureStream } from "@/lib/ws/usePostureStream";
import { useAuth } from "@/providers/AuthProvider";
import { BottomNav } from "@/components/shell/BottomNav";
import type { Calibration, PairedDevice, Session } from "@/types/api";

const DEVICE_ONLINE_WINDOW_MS = 20_000;

function formatRelativeTime(iso: string | null, nowMs: number): string {
  if (!iso) return "Never synced";
  const diffSec = Math.max(
    0,
    Math.floor((nowMs - new Date(iso).getTime()) / 1000),
  );
  if (diffSec < 60) return "Just now";
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return new Date(iso).toLocaleDateString();
}

export function HomeHub() {
  const { user } = useAuth();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [devices, setDevices] = useState<PairedDevice[]>([]);
  const [calibration, setCalibration] = useState<Calibration | null>(null);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [exerciseMinutesToday, setExerciseMinutesToday] = useState(0);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const [devRes, sessRes, recRes, logsRes] = await Promise.all([
          listDevices(),
          listSessions(20),
          listExerciseRecommendations(20),
          listExerciseLogs(100),
        ]);
        if (!active) return;

        setDevices(devRes.devices);
        setSessions(sessRes.sessions);

        const { minutesToday } = computeExerciseProgress(
          recRes.recommendations,
          logsRes.logs,
        );
        setExerciseMinutesToday(minutesToday);

        if (devRes.devices.length > 0) {
          const calRes = await getActiveCalibration(devRes.devices[0].device_id);
          if (active) {
            setCalibration(calRes.calibration);
          }
        }
      } catch (err) {
        if (active) {
          setError(
            err instanceof Error ? err.message : "Could not load dashboard.",
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    };

    void load();

    const refreshTimer = window.setInterval(() => {
      if (!active) return;
      setNowMs(Date.now());
      void listDevices()
        .then((devRes) => {
          if (active) setDevices(devRes.devices);
        })
        .catch(() => undefined);
    }, 10_000);

    return () => {
      active = false;
      window.clearInterval(refreshTimer);
    };
  }, []);

  const primaryDevice = devices[0] ?? null;
  const openSession = sessions.find(
    (s) =>
      s.status === "ACTIVE" ||
      s.status === "FINISHING" ||
      s.status === "PROCESSING",
  );
  const latestCompleted = sessions.find((s) => s.status === "COMPLETED");

  const { isStaleOrDisconnected, latestStatus } = usePostureStream(
    primaryDevice?.device_id,
    openSession?.status === "ACTIVE",
  );

  const goodSec = latestCompleted?.total_good_posture_sec ?? 0;
  const slouchSec = latestCompleted?.total_slouch_sec ?? 0;
  const totalSec = goodSec + slouchSec;
  const latestScore =
    totalSec > 0 ? Math.round((goodSec / totalSec) * 100) : null;

  const targetMin = user?.target_daily_exercise_min ?? 15;
  const goalPct = Math.min(
    100,
    Math.round((exerciseMinutesToday / targetMin) * 100),
  );

  const liveActiveDisconnected =
    openSession?.status === "ACTIVE" &&
    (isStaleOrDisconnected || latestStatus?.status === "UNKNOWN");

  const isDeviceOnline = Boolean(
    primaryDevice?.is_active &&
      primaryDevice?.last_seen_at &&
      nowMs - new Date(primaryDevice.last_seen_at).getTime() <=
        DEVICE_ONLINE_WINDOW_MS,
  );

  const deviceStatusPill = !primaryDevice?.is_active
    ? { cls: "pill--rec", label: "Inactive" }
    : !isDeviceOnline
      ? { cls: "pill--warn", label: "Offline" }
      : !calibration
        ? { cls: "pill--warn", label: "Uncalibrated" }
        : { cls: "pill--green", label: "Ready" };

  return (
    <section className="screen">
      {loading ? (
        <div className="content content--with-nav" style={{ top: 140, gap: 14 }}>
          <h1 className="t-h30 w-full center">Loading Your Posture...</h1>
          <p className="t-sub w-full center">
            Checking paired devices &amp; recent sessions.
          </p>
        </div>
      ) : error ? (
        <div className="content content--with-nav" style={{ gap: 14 }}>
          <h1 className="t-h28">Home</h1>
          <div className="glass-card glass-card--danger">
            <p className="t-body-bold">Could not load your posture data</p>
            <p className="t-sub">{error}</p>
            <button
              type="button"
              className="app-btn app-btn--primary app-btn--48"
              onClick={() => window.location.reload()}
            >
              Retry
            </button>
          </div>
        </div>
      ) : !primaryDevice ? (
        <div
          className="content content--center content--with-nav"
          style={{ gap: 14 }}
        >
          <h1 className="t-h30 center w-full">Connect Your Device</h1>
          <p className="t-sub center w-full">
            Pair your Unslouch Band to start tracking your posture in real time.
          </p>
          <div className="orb" aria-hidden="true">
            <span className="orb__wave" />
            <span className="orb__wave" />
            <span className="orb__wave" />
            <span className="orb__sweep" />
            <span className="orb__track" />
            <div className="orb__core">
              <span className="orb__icon">
                <img src="/assets/icon-bluetooth-32.svg" width={32} height={32} alt="" />
              </span>
            </div>
          </div>
          <p className="orb-status" role="status">
            <span className="orb-status__dot" />
            Ready to pair · keep your band nearby
          </p>
          <Link href="/pairing" className="app-btn app-btn--primary">
            Pair Device
          </Link>
          <Link href="/browser-unsupported" className="app-btn app-btn--secondary">
            Bluetooth Help
          </Link>
        </div>
      ) : (
        <div className="content content--with-nav" style={{ gap: 16 }}>
          <div className="split-row">
            <div>
              <h1 className="t-h30">Your Posture</h1>
              <p className="t-sub">
                {primaryDevice.device_model || "Unslouch Band"} ·{" "}
                {primaryDevice.serial_number}
              </p>
            </div>
            <Link
              href="/notifications"
              className="icon-badge icon-badge--peach"
              aria-label="Notifications"
            >
              <img src="/assets/icon-bell-18.svg" width={18} height={18} alt="" />
            </Link>
          </div>

          {openSession?.status === "ACTIVE" && (
            <div
              className={`glass-card ${
                liveActiveDisconnected ? "glass-card--warn" : "glass-card--dark"
              }`}
              style={{ gap: 8 }}
            >
              <div className="split-row">
                <p className="t-caps" style={{ width: "auto" }}>
                  ACTIVE SESSION
                </p>
                <span
                  className={`pill ${
                    liveActiveDisconnected ? "pill--warn" : "pill--green"
                  }`}
                >
                  {liveActiveDisconnected
                    ? "Unknown Device / Disconnected"
                    : latestStatus?.status === "NEUTRAL"
                      ? "Good Posture"
                      : latestStatus?.status === "UNFAVORABLE"
                        ? "Unfavorable"
                        : "Live"}
                </span>
              </div>
              <p className="t-sub">
                {liveActiveDisconnected
                  ? "No live reading shown (>10s without device signal). Your session is NOT lost and remains active."
                  : latestStatus?.pitchDeviation !== null &&
                      latestStatus?.pitchDeviation !== undefined
                    ? `Live deviation: pitch ${latestStatus.pitchDeviation.toFixed(1)}° · roll ${latestStatus.rollDeviation?.toFixed(1) ?? "—"}°`
                    : "Waiting for live band telemetry..."}
              </p>
            </div>
          )}

          <div className="glass-card" style={{ gap: 14 }}>
            <div className="split-row">
              <div className="row" style={{ width: "auto" }}>
                <div className="icon-badge icon-badge--peach icon-badge--48">
                  <img src="/assets/icon-bluetooth.svg" width={24} height={24} alt="" />
                </div>
                <div>
                  <p className="t-body-bold">
                    {primaryDevice.device_model || "Unslouch Band"}
                  </p>
                  <p className="t-hint">
                    Last seen: {formatRelativeTime(primaryDevice.last_seen_at, nowMs)}
                    {primaryDevice.battery_level !== null
                      ? ` · ${primaryDevice.battery_level}%`
                      : ""}
                  </p>
                </div>
              </div>
              <span className={`pill ${deviceStatusPill.cls}`}>
                {deviceStatusPill.label}
              </span>
            </div>

            <div style={{ width: "100%", textAlign: "center", padding: "6px 0" }}>
              <p className="t-sub">
                {latestScore !== null
                  ? "Latest Session Score"
                  : "No Completed Sessions Yet"}
              </p>
              <p className="t-num48">
                {latestScore !== null ? `${latestScore}%` : "—"}
              </p>
              <p className="t-hint">
                {latestCompleted
                  ? latestCompleted.start_time
                    ? `Session on ${new Date(latestCompleted.start_time).toLocaleDateString()}`
                    : "Latest completed session"
                  : "Calibrate and run a posture session to unlock your score."}
              </p>
            </div>

            <div className="stats-row">
              <div className="stat-box">
                <p className="stat-box__label">Good Time</p>
                <p className="stat-box__value">
                  {latestCompleted ? `${Math.round(goodSec / 60)}m` : "0m"}
                </p>
              </div>
              <div className="stat-box">
                <p className="stat-box__label">Total Sessions</p>
                <p className="stat-box__value">{sessions.length}</p>
              </div>
            </div>
          </div>

          {!calibration && (
            <div className="glass-card glass-card--warn" style={{ gap: 10 }}>
              <p className="row__title">Calibration Needed</p>
              <p className="t-sub">
                Calibrate your neutral upright posture before starting your first live session.
              </p>
              <Link href="/calibration" className="app-btn app-btn--primary app-btn--48">
                Calibrate Band
              </Link>
            </div>
          )}

          <div className="progress--flow">
            <div className="progress__head">
              <p className="progress__title">Daily Exercise Goal</p>
              <p className="progress__pct">
                {exerciseMinutesToday} / {targetMin} min ({goalPct}%)
              </p>
            </div>
            <div className="progress__track">
              <div className="progress__fill" style={{ width: `${goalPct}%` }} />
            </div>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 10, width: "100%" }}>
            {openSession ? (
              <Link href="/live-session" className="app-btn app-btn--primary">
                {openSession.status === "ACTIVE"
                  ? "Open Live Session"
                  : `View Session (${openSession.status})`}
              </Link>
            ) : calibration ? (
              <Link href="/live-session" className="app-btn app-btn--primary">
                Start Posture Session
              </Link>
            ) : (
              <Link href="/calibration" className="app-btn app-btn--primary">
                Start Calibration
              </Link>
            )}

            <div className="btn-row">
              <Link href="/dashboard" className="app-btn app-btn--secondary app-btn--48">
                View Insights
              </Link>
              <Link href="/calibration" className="app-btn app-btn--secondary app-btn--48">
                Recalibrate
              </Link>
            </div>
          </div>
        </div>
      )}

      <BottomNav active="home" />
    </section>
  );
}
