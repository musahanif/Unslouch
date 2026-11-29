"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { dismissAlert, listSessionAlerts } from "@/lib/api/alert-api";
import { getActiveCalibration } from "@/lib/api/calibration-api";
import { getDevice, listDevices } from "@/lib/api/pair-api";
import {
  completeSession,
  createSession,
  getSession,
  listSessions,
} from "@/lib/api/session-api";
import { usePostureStream } from "@/lib/ws/usePostureStream";
import { BottomNav } from "@/components/shell/BottomNav";
import { ProgressRing } from "@/components/shell/ProgressRing";
import { TopBar } from "@/components/shell/TopBar";
import { useAuth } from "@/providers/AuthProvider";
import type { Alert, Calibration, PairedDevice, Session } from "@/types/api";

const HARDWARE_ONLINE_WINDOW_MS = 20_000;

function playAlertChime() {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const notes = [587.33, 783.99];
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now + idx * 0.14);
      gain.gain.setValueAtTime(0.08, now + idx * 0.14);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.14 + 0.18);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.14);
      osc.stop(now + idx * 0.14 + 0.19);
    });
  } catch {
    // Ignore autoplay restrictions cleanly with zero console errors.
  }
}

function formatClock(sec: number): string {
  const s = Math.max(0, sec);
  const hh = String(Math.floor(s / 3600)).padStart(2, "0");
  const mm = String(Math.floor((s % 3600) / 60)).padStart(2, "0");
  const ss = String(s % 60).padStart(2, "0");
  return `${hh}:${mm}:${ss}`;
}

export function LiveSessionView() {
  const router = useRouter();
  const { toast } = useAuth();

  const [devices, setDevices] = useState<PairedDevice[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState("");
  const [selectedDevice, setSelectedDevice] = useState<PairedDevice | null>(
    null,
  );
  const [calibration, setCalibration] = useState<Calibration | null>(null);
  const [hardwareCheckedAtMs, setHardwareCheckedAtMs] = useState<number>(() =>
    Date.now(),
  );
  const [checkingHardware, setCheckingHardware] = useState(false);
  const [offlineConfirmed, setOfflineConfirmed] = useState(false);

  const [session, setSession] = useState<Session | null>(null);
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [elapsedSec, setElapsedSec] = useState(0);
  const lastChimedAlertIdRef = useRef<string | null>(null);

  const isRunning = session?.status === "ACTIVE";
  const isFinalizing =
    session?.status === "FINISHING" || session?.status === "PROCESSING";

  const {
    connected,
    subscribed,
    isStaleOrDisconnected,
    latestStatus,
    latestAlert,
    clearAlert,
  } = usePostureStream(session?.device_id ?? selectedDeviceId, Boolean(isRunning));

  const checkHardwareState = useCallback(async (deviceId: string) => {
    setCheckingHardware(true);
    setError(null);
    try {
      const [devRes, calRes] = await Promise.all([
        getDevice(deviceId),
        getActiveCalibration(deviceId),
      ]);
      const now = Date.now();
      setSelectedDevice(devRes.device);
      setCalibration(calRes.calibration);
      setHardwareCheckedAtMs(now);

      const seenMs = devRes.device.last_seen_at
        ? now - new Date(devRes.device.last_seen_at).getTime()
        : Number.POSITIVE_INFINITY;
      const isOnline =
        devRes.device.is_active && seenMs <= HARDWARE_ONLINE_WINDOW_MS;
      setOfflineConfirmed(!isOnline);
      return {
        device: devRes.device,
        calibration: calRes.calibration,
        isOnline,
      };
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not verify hardware readiness.",
      );
      return null;
    } finally {
      setCheckingHardware(false);
    }
  }, []);

  useEffect(() => {
    let active = true;

    const load = async () => {
      try {
        const [devRes, sessRes] = await Promise.all([
          listDevices(),
          listSessions(15),
        ]);
        if (!active) return;

        setDevices(devRes.devices);
        const firstDev = devRes.devices[0] ?? null;
        setSelectedDeviceId(firstDev?.device_id ?? "");
        setSelectedDevice(firstDev);

        const open = sessRes.sessions.find(
          (s) =>
            s.status === "ACTIVE" ||
            s.status === "FINISHING" ||
            s.status === "PROCESSING",
        );

        if (open) {
          setSession(open);
          setSelectedDeviceId(open.device_id);
          if (open.start_time) {
            setElapsedSec(
              Math.max(
                0,
                Math.floor((Date.now() - new Date(open.start_time).getTime()) / 1000),
              ),
            );
          }
          const alertRes = await listSessionAlerts(open.session_id);
          if (active) setAlerts(alertRes.alerts);
        } else if (firstDev) {
          await checkHardwareState(firstDev.device_id);
        }
      } catch (err) {
        if (active) {
          setError(
            err instanceof Error ? err.message : "Could not load session state.",
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    };

    void load();
    return () => {
      active = false;
    };
  }, [checkHardwareState]);

  // Tick elapsed timer while session is ACTIVE
  useEffect(() => {
    if (!isRunning) return;
    const timer = window.setInterval(() => {
      setElapsedSec((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isRunning]);

  // Refresh alerts list and play audio chime whenever a new WebSocket alert arrives
  useEffect(() => {
    if (!latestAlert || !session) return;
    if (lastChimedAlertIdRef.current !== latestAlert.alertId) {
      lastChimedAlertIdRef.current = latestAlert.alertId;
      playAlertChime();
    }
    void listSessionAlerts(session.session_id)
      .then((res) => setAlerts(res.alerts))
      .catch(() => undefined);
  }, [latestAlert, session]);

  // Poll session status while FINISHING or PROCESSING until COMPLETED or FAILED
  useEffect(() => {
    if (!session || !isFinalizing) return;

    const timer = window.setInterval(() => {
      void getSession(session.session_id)
        .then((res) => {
          setSession(res.session);
          if (
            res.session.status === "COMPLETED" ||
            res.session.status === "FAILED"
          ) {
            router.replace(`/sessions/${res.session.session_id}`);
          }
        })
        .catch(() => undefined);
    }, 2000);

    return () => window.clearInterval(timer);
  }, [session, isFinalizing, router]);

  const handleStartSession = async (allowOffline = false) => {
    if (!selectedDeviceId) return;
    setError(null);
    setBusy(true);
    try {
      const fresh = await checkHardwareState(selectedDeviceId);
      if (!fresh) return;

      if (!fresh.device.is_active) {
        setError("This device is marked inactive.");
        return;
      }
      if (!fresh.calibration) {
        setError("An active calibration is required before starting a session.");
        return;
      }
      if (!fresh.isOnline && !allowOffline) {
        setError(
          "Hardware check failed: your Unslouch Band has not checked in recently. Power it on, check Wi-Fi, and tap Recheck Hardware.",
        );
        return;
      }

      const res = await createSession(selectedDeviceId);
      setSession(res.session);
      setElapsedSec(0);
      setAlerts([]);
      toast("Posture session started.");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not start posture session.",
      );
    } finally {
      setBusy(false);
    }
  };

  const handleEndSession = async () => {
    if (!session) return;
    setError(null);
    setBusy(true);
    try {
      const res = await completeSession(session.session_id);
      setSession(res.session);
      toast("Finishing session — waiting for band telemetry upload.");
      if (
        res.session.status === "COMPLETED" ||
        res.session.status === "FAILED"
      ) {
        router.replace(`/sessions/${res.session.session_id}`);
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not stop posture session.",
      );
    } finally {
      setBusy(false);
    }
  };

  const handleDismissAlert = async (alertId: string) => {
    try {
      await dismissAlert(alertId);
      clearAlert();
      setAlerts((prev) =>
        prev.map((a) =>
          a.alert_id === alertId ? { ...a, dismissed_or_corrected: true } : a,
        ),
      );
      toast("Alert dismissed.");
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not dismiss alert.");
    }
  };

  if (loading) {
    return (
      <section className="screen">
        <div className="content content--with-nav" style={{ gap: 16 }}>
          <TopBar title="Live Session" backHref="/home" />
          <p className="t-sub">Loading session status...</p>
        </div>
        <BottomNav active="home" />
      </section>
    );
  }

  if (devices.length === 0) {
    return (
      <section className="screen">
        <div className="content content--with-nav" style={{ gap: 16 }}>
          <TopBar title="Live Session" backHref="/home" />
          <div className="empty-state">
            <p className="t-body-bold">No Paired Device</p>
            <p className="t-sub">
              Pair and calibrate your Unslouch Band before starting a session.
            </p>
            <Link href="/pairing" className="app-btn app-btn--primary app-btn--48">
              Pair Device
            </Link>
          </div>
        </div>
        <BottomNav active="home" />
      </section>
    );
  }

  if (!session) {
    const hardwareOnline =
      Boolean(selectedDevice?.is_active) &&
      Boolean(selectedDevice?.last_seen_at) &&
      hardwareCheckedAtMs -
        new Date(selectedDevice!.last_seen_at!).getTime() <=
        HARDWARE_ONLINE_WINDOW_MS;

    const hardwareReady = Boolean(selectedDevice?.is_active && calibration && hardwareOnline);

    return (
      <section className="screen">
        <div className="content content--with-nav" style={{ gap: 14 }}>
          <TopBar title="Start Session" backHref="/home" />

          {devices.length > 1 && (
            <div className="field">
              <label className="field__label" htmlFor="sess-dev">
                Select Band
              </label>
              <select
                id="sess-dev"
                className="app-input"
                value={selectedDeviceId}
                onChange={(e) => {
                  setSelectedDeviceId(e.target.value);
                  void checkHardwareState(e.target.value);
                }}
              >
                {devices.map((d) => (
                  <option key={d.device_id} value={d.device_id}>
                    {d.serial_number}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div
            className={`glass-card ${
              !calibration || !hardwareOnline ? "glass-card--warn" : ""
            }`}
            style={{ gap: 10 }}
          >
            <div className="split-row">
              <p className="t-caps" style={{ width: "auto" }}>
                HARDWARE READINESS CHECK
              </p>
              <span
                className={`pill ${
                  hardwareReady ? "pill--green" : "pill--warn"
                }`}
              >
                {checkingHardware
                  ? "Checking..."
                  : hardwareReady
                    ? "Hardware Ready"
                    : "Attention Needed"}
              </span>
            </div>

            <div className="split-row">
              <span className="row__sub">Device Active</span>
              <span className="row__title">
                {selectedDevice?.is_active ? "Yes" : "Inactive"}
              </span>
            </div>

            <div className="split-row">
              <span className="row__sub">Calibration</span>
              <span className="row__title">
                {calibration
                  ? `Ready (${calibration.baseline_pitch.toFixed(1)}° / ${calibration.baseline_roll.toFixed(1)}°)`
                  : "Uncalibrated"}
              </span>
            </div>

            <div className="split-row">
              <span className="row__sub">Hardware Online</span>
              <span className="row__title">
                {hardwareOnline
                  ? "Online (recent heartbeat)"
                  : selectedDevice?.last_seen_at
                    ? `Offline · last seen ${new Date(selectedDevice.last_seen_at).toLocaleTimeString()}`
                    : "Not seen yet"}
              </span>
            </div>

            <button
              type="button"
              className="app-btn app-btn--secondary app-btn--48"
              disabled={checkingHardware}
              onClick={() => void checkHardwareState(selectedDeviceId)}
            >
              {checkingHardware ? "Checking Hardware..." : "Recheck Hardware"}
            </button>
          </div>

          {!calibration && (
            <Link href="/calibration" className="app-btn app-btn--primary">
              Calibrate Band First
            </Link>
          )}

          {error && <p className="field-error">{error}</p>}

          {calibration && (
            <>
              <button
                type="button"
                className="app-btn app-btn--primary"
                disabled={busy || checkingHardware}
                onClick={() => void handleStartSession(false)}
              >
                {busy ? "Verifying Hardware..." : "Start Live Session"}
              </button>

              {offlineConfirmed && (
                <button
                  type="button"
                  className="app-btn app-btn--secondary app-btn--48"
                  disabled={busy}
                  onClick={() => void handleStartSession(true)}
                >
                  Start Anyway (Wait for Band)
                </button>
              )}
            </>
          )}
        </div>
        <BottomNav active="home" />
      </section>
    );
  }

  if (isFinalizing) {
    return (
      <section className="screen">
        <div
          className="content content--center content--with-nav"
          style={{ top: 76, gap: 16 }}
        >
          <div className="icon-badge icon-badge--xl icon-badge--peach">
            <img src="/assets/icon-clock-44.svg" width={44} height={44} alt="" />
          </div>
          <h1 className="t-h28 center w-full">
            {session.status === "FINISHING"
              ? "Uploading Telemetry…"
              : "Analyzing Posture…"}
          </h1>
          <p className="t-sub center w-full">
            {session.status === "FINISHING"
              ? "Waiting for your ESP32 band to flush every remaining LittleFS telemetry batch before finalization."
              : "Your telemetry is stored. Our ML service is classifying posture windows and generating exercise recommendations."}
          </p>
          <span className="pill pill--glass">Status: {session.status}</span>
          <Link
            href={`/sessions/${session.session_id}`}
            className="app-btn app-btn--secondary"
          >
            View Session Details
          </Link>
        </div>
        <BottomNav active="home" />
      </section>
    );
  }

  const disconnected = isStaleOrDisconnected || latestStatus?.status === "UNKNOWN";
  const pitchDev = disconnected ? null : latestStatus?.pitchDeviation ?? null;
  const rollDev = disconnected ? null : latestStatus?.rollDeviation ?? null;
  const maxDev =
    pitchDev !== null && rollDev !== null
      ? Math.max(Math.abs(pitchDev), Math.abs(rollDev))
      : null;

  const statusValue = disconnected
    ? "UNKNOWN"
    : latestStatus?.status ?? "UNKNOWN";
  const ringColor =
    statusValue === "NEUTRAL"
      ? "var(--green)"
      : statusValue === "UNFAVORABLE"
        ? "var(--warn)"
        : "var(--peach-strong)";
  const ringPct =
    maxDev !== null ? Math.max(8, Math.min(100, 100 - maxDev * 3.5)) : 28;

  const statusPillClass =
    statusValue === "NEUTRAL"
      ? "pill--green"
      : statusValue === "UNFAVORABLE"
        ? "pill--warn"
        : "pill--muted";

  const statusLabel =
    statusValue === "NEUTRAL"
      ? "Good Posture"
      : statusValue === "UNFAVORABLE"
        ? "Unfavorable"
        : "Unknown Device / Disconnected";

  return (
    <section className="screen">
      <div className="content content--with-nav" style={{ gap: 14 }}>
        <div className="split-row">
          <h1 className="t-h28">Live Session</h1>
          <span className="pill pill--rec">
            <img src="/assets/dot.svg" width={8} height={8} alt="" /> REC
          </span>
        </div>

        <p className="t-sub w-full">
          {formatClock(elapsedSec)} · Started{" "}
          {session.start_time
            ? new Date(session.start_time).toLocaleTimeString([], {
                hour: "2-digit",
                minute: "2-digit",
              })
            : "just now"}
        </p>

        <div className="center-row">
          <ProgressRing size={206} pct={ringPct} color={ringColor}>
            <span className="t-num48">
              {maxDev !== null ? `${Math.round(maxDev)}°` : "—"}
            </span>
            <span className="row__sub" style={{ color: "var(--peach)" }}>
              {disconnected ? "no live reading" : "from baseline"}
            </span>
            <span className={`pill ${statusPillClass}`}>{statusLabel}</span>
          </ProgressRing>
        </div>

        <div className="stats-row">
          <div className="stat-box">
            <p className="stat-box__label">Pitch dev</p>
            <p className="stat-box__value">
              {pitchDev !== null ? `${pitchDev.toFixed(1)}°` : "—"}
            </p>
          </div>
          <div className="stat-box">
            <p className="stat-box__label">Roll dev</p>
            <p className="stat-box__value">
              {rollDev !== null ? `${rollDev.toFixed(1)}°` : "—"}
            </p>
          </div>
          <div className="stat-box">
            <p className="stat-box__label">Alerts</p>
            <p className="stat-box__value">{alerts.length}</p>
          </div>
        </div>

        <div
          className={`glass-card ${disconnected ? "glass-card--warn" : ""}`}
          style={{ gap: 8 }}
        >
          <div className="split-row">
            <p className="t-caps">REALTIME STREAM</p>
            <span
              className={`pill ${
                !disconnected && connected && subscribed
                  ? "pill--green"
                  : "pill--warn"
              }`}
            >
              {disconnected
                ? "Unknown / Disconnected"
                : connected && subscribed
                  ? "WebSocket Live"
                  : "Connecting"}
            </span>
          </div>
          <p className="t-sub">
            {disconnected
              ? "Device signal lost (>10s without telemetry). No live angle is shown, and your session stays ACTIVE with data preserved."
              : latestStatus?.observedAt
                ? `Last band frame: ${new Date(latestStatus.observedAt).toLocaleTimeString()}`
                : "Keep your ESP32 band powered on and connected to Wi-Fi."}
          </p>
        </div>

        {error && <p className="field-error">{error}</p>}

        <button
          type="button"
          className="app-btn app-btn--primary"
          disabled={busy}
          onClick={handleEndSession}
        >
          {busy ? "Requesting Finish..." : "End Session"}
        </button>
      </div>

      {latestAlert && (
        <div className="overlay">
          <div className="scrim" onClick={clearAlert} />
          <div
            className="alert-dialog"
            role="alertdialog"
            aria-labelledby="slouch-title"
          >
            <div className="icon-badge icon-badge--warn icon-badge--64">
              <img src="/assets/icon-alert-30.svg" width={30} height={30} alt="" />
            </div>
            <h2 className="t-h26 center w-full" id="slouch-title">
              Sit Up Straight
            </h2>
            <p className="t-sub center w-full">
              {latestAlert.reason} ({latestAlert.slouchDurationSec}s sustained)
            </p>
            <button
              type="button"
              className="app-btn app-btn--primary app-btn--48"
              onClick={() => void handleDismissAlert(latestAlert.alertId)}
            >
              I&apos;ve Corrected (Dismiss)
            </button>
          </div>
        </div>
      )}

      <BottomNav active="home" />
    </section>
  );
}
