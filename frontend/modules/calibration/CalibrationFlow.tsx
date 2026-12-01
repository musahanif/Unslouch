"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  cancelCalibrationRequest,
  getActiveCalibration,
  getLatestCalibrationRequest,
  requestCalibration,
} from "@/lib/api/calibration-api";
import { getDevice, listDevices } from "@/lib/api/pair-api";
import { listSessions } from "@/lib/api/session-api";
import { ProgressRing } from "@/components/shell/ProgressRing";
import { TopBar } from "@/components/shell/TopBar";
import { useAuth } from "@/providers/AuthProvider";
import type { Calibration, PairedDevice, Session } from "@/types/api";

type Phase = "intro" | "waiting" | "interrupted" | "complete";
const DEVICE_ONLINE_WINDOW_MS = 20_000;

export function CalibrationFlow() {
  const { toast } = useAuth();
  const [devices, setDevices] = useState<PairedDevice[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>("");
  const [selectedDevice, setSelectedDevice] = useState<PairedDevice | null>(
    null,
  );
  const [calibration, setCalibration] = useState<Calibration | null>(null);
  const [openSession, setOpenSession] = useState<Session | null>(null);
  const [phase, setPhase] = useState<Phase>("intro");
  const [interruptReason, setInterruptReason] = useState<string>(
    "Calibration was interrupted by movement or disconnection.",
  );
  const [checkedAtMs, setCheckedAtMs] = useState<number>(() => Date.now());
  const [checkingHardware, setCheckingHardware] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [elapsedPollSec, setElapsedPollSec] = useState(0);

  const baselineBeforeRequestRef = useRef<string | null>(null);
  const activeCommandIdRef = useRef<string | null>(null);

  const refreshDeviceHardware = useCallback(async (deviceId: string) => {
    setCheckingHardware(true);
    setError(null);
    try {
      const [devRes, calRes, sessRes] = await Promise.all([
        getDevice(deviceId),
        getActiveCalibration(deviceId),
        listSessions(20),
      ]);
      const now = Date.now();
      setSelectedDevice(devRes.device);
      setCalibration(calRes.calibration);
      setOpenSession(
        sessRes.sessions.find(
          (s) =>
            s.device_id === deviceId &&
            (s.status === "ACTIVE" || s.status === "FINISHING"),
        ) ?? null,
      );
      setCheckedAtMs(now);

      const seenMs = devRes.device.last_seen_at
        ? now - new Date(devRes.device.last_seen_at).getTime()
        : Number.POSITIVE_INFINITY;
      return {
        device: devRes.device,
        isOnline: devRes.device.is_active && seenMs <= DEVICE_ONLINE_WINDOW_MS,
      };
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not check device readiness.",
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
        const res = await listDevices();
        if (!active) return;
        setDevices(res.devices);
        if (res.devices.length > 0) {
          const first = res.devices[0];
          setSelectedDeviceId(first.device_id);
          setSelectedDevice(first);
          setCheckedAtMs(Date.now());
          const [calRes, sessRes] = await Promise.all([
            getActiveCalibration(first.device_id),
            listSessions(20),
          ]);
          if (active) {
            setCalibration(calRes.calibration);
            setOpenSession(
              sessRes.sessions.find(
                (s) =>
                  s.device_id === first.device_id &&
                  (s.status === "ACTIVE" || s.status === "FINISHING"),
              ) ?? null,
            );
          }
        }
      } catch (err) {
        if (active) {
          setError(
            err instanceof Error
              ? err.message
              : "Could not load device calibration state.",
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
  }, []);

  useEffect(() => {
    if (phase !== "waiting" || !selectedDeviceId) return;

    const timer = window.setInterval(() => {
      setElapsedPollSec((prev) => {
        const nextSec = prev + 2;

        void Promise.allSettled([
          getActiveCalibration(selectedDeviceId),
          getLatestCalibrationRequest(selectedDeviceId),
          getDevice(selectedDeviceId),
        ]).then(([calRes, cmdRes, devRes]) => {
          const nextCal =
            calRes.status === "fulfilled" ? calRes.value.calibration : null;
          if (
            nextCal &&
            nextCal.calibration_id !== baselineBeforeRequestRef.current
          ) {
            setCalibration(nextCal);
            setPhase("complete");
            toast("Baseline calibration saved!");
            return;
          }

          const latestCmd =
            cmdRes.status === "fulfilled" ? cmdRes.value.command : null;
          if (
            latestCmd &&
            (!activeCommandIdRef.current ||
              latestCmd.command_id === activeCommandIdRef.current)
          ) {
            if (latestCmd.status === "CANCELLED") {
              setInterruptReason(
                "Calibration was interrupted due to movement (>3.0° stability variance) or an MPU6050 sensor read error. Keep still and verify sensor wiring.",
              );
              setPhase("interrupted");
              return;
            }
            if (latestCmd.status === "EXPIRED") {
              setInterruptReason(
                "Calibration command expired before your band could finish. Check Wi-Fi connection and retry.",
              );
              setPhase("interrupted");
              return;
            }
            if (
              latestCmd.last_delivered_at &&
              Date.now() - new Date(latestCmd.last_delivered_at).getTime() >
                25_000
            ) {
              setInterruptReason(
                "Band received the command but stopped responding during sampling (possible disconnection). Verify hardware and retry.",
              );
              setPhase("interrupted");
              return;
            }
          }

          const latestDev =
            devRes.status === "fulfilled" ? devRes.value.device : null;
          if (latestDev) {
            setSelectedDevice(latestDev);
            setCheckedAtMs(Date.now());
            const seenMs = latestDev.last_seen_at
              ? Date.now() - new Date(latestDev.last_seen_at).getTime()
              : Number.POSITIVE_INFINITY;
            if (nextSec >= 8 && seenMs > DEVICE_ONLINE_WINDOW_MS) {
              setInterruptReason(
                "Hardware disconnected or offline while waiting for calibration. Check band power & Wi-Fi.",
              );
              setPhase("interrupted");
              return;
            }
          }

          if (nextSec >= 30) {
            setInterruptReason(
              latestCmd?.last_delivered_at
                ? "Band picked up the calibration request but did not finish submitting within 30s. Check Arduino Serial Monitor and retry."
                : "Band did not pick up the calibration command within 30s. Check Arduino Serial Monitor (send STATUS) for queued batches or errors, then retry.",
            );
            setPhase("interrupted");
          }
        });

        return nextSec;
      });
    }, 2000);

    return () => window.clearInterval(timer);
  }, [phase, selectedDeviceId, toast]);

  const handleStartCalibration = async () => {
    if (!selectedDeviceId) return;
    setError(null);
    setBusy(true);
    baselineBeforeRequestRef.current = calibration?.calibration_id ?? null;

    try {
      const fresh = await refreshDeviceHardware(selectedDeviceId);
      if (!fresh) return;

      if (!fresh.device.is_active) {
        setError("This device is marked inactive.");
        return;
      }

      if (!fresh.isOnline) {
        setError(
          "Hardware is offline — power on your Unslouch Band, verify Wi-Fi, and tap Recheck Hardware before calibrating.",
        );
        return;
      }

      if (phase === "interrupted") {
        await cancelCalibrationRequest(selectedDeviceId).catch(() => undefined);
      }

      const res = await requestCalibration(selectedDeviceId, {
        sampleCount: 150,
        samplingRateHz: 50,
      });
      activeCommandIdRef.current = res.command.command_id;
      setElapsedPollSec(0);
      setPhase("waiting");
      toast("Calibration command queued. Stand upright and hold still.");
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Could not request calibration.";
      if (msg.toLowerCase().includes("already pending")) {
        activeCommandIdRef.current = null;
        setElapsedPollSec(0);
        setPhase("waiting");
        toast("Waiting on your pending calibration command...");
      } else {
        setError(msg);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleCancelWaiting = async () => {
    if (selectedDeviceId) {
      await cancelCalibrationRequest(selectedDeviceId).catch(() => undefined);
    }
    setPhase("intro");
    toast("Calibration cancelled.");
  };

  if (loading) {
    return (
      <section className="screen">
        <div className="content" style={{ gap: 16 }}>
          <TopBar title="Calibration" backHref="/home" />
          <p className="t-sub">Loading calibration state...</p>
        </div>
      </section>
    );
  }

  if (devices.length === 0) {
    return (
      <section className="screen">
        <div className="content" style={{ gap: 16 }}>
          <TopBar title="Calibration" backHref="/home" />
          <div className="empty-state">
            <p className="t-body-bold">No Paired Device</p>
            <p className="t-sub">
              Pair your Unslouch Band before calibrating your neutral posture
              baseline.
            </p>
            <Link href="/pairing" className="app-btn app-btn--primary app-btn--48">
              Pair Device
            </Link>
          </div>
        </div>
      </section>
    );
  }

  if (phase === "interrupted") {
    return (
      <section className="screen">
        <div className="content content--center" style={{ top: 76, gap: 16 }}>
          <div
            className="icon-badge icon-badge--xl"
            style={{ background: "rgba(255, 122, 107, 0.22)" }}
          >
            <img src="/assets/icon-warning-44.svg" width={44} height={44} alt="" />
          </div>
          <h1 className="t-h28 center w-full">Calibration Interrupted</h1>
          <p className="t-sub center w-full">{interruptReason}</p>

          <div className="glass-card glass-card--warn" style={{ gap: 8 }}>
            <p className="t-caps">QUICK CHECKLIST</p>
            <p className="row__sub">
              1. Ensure the band is powered on and online on Wi-Fi.
              <br />
              2. Stand upright without moving for 5 seconds.
            </p>
          </div>

          <button
            type="button"
            className="app-btn app-btn--primary"
            disabled={busy}
            onClick={handleStartCalibration}
          >
            {busy ? "Checking Hardware..." : "Retry Calibration"}
          </button>
          <button
            type="button"
            className="app-btn app-btn--secondary"
            onClick={() => setPhase("intro")}
          >
            Back to Instructions
          </button>
        </div>
      </section>
    );
  }

  if (phase === "waiting") {
    const pct = Math.min(92, Math.max(15, (elapsedPollSec % 16) * 6 + 15));
    return (
      <section className="screen">
        <div className="content content--center" style={{ top: 64, gap: 16 }}>
          <h1 className="t-h28 center w-full">Hold Upright &amp; Still…</h1>
          <p className="t-sub center w-full">
            Stand upright with feet shoulder-width apart, shoulders relaxed, and
            look straight ahead while the band captures 50 Hz baseline samples.
          </p>

          <ProgressRing size={210} pct={pct} color="var(--peach)">
            <p className="t-num36">{elapsedPollSec}s</p>
            <p className="t-hint">waiting on band</p>
          </ProgressRing>

          <div className="glass-card" style={{ gap: 10 }}>
            <p className="t-caps">CALIBRATION STATUS</p>
            <p className="t-sub">
              Do not move while measuring. If movement or disconnection occurs,
              you will be prompted to retry cleanly.
            </p>
          </div>

          <button
            type="button"
            className="app-btn app-btn--secondary"
            onClick={() => void handleCancelWaiting()}
          >
            Cancel Calibration
          </button>
        </div>
      </section>
    );
  }

  if (phase === "complete" && calibration) {
    return (
      <section className="screen">
        <div className="content content--center" style={{ top: 74, gap: 16 }}>
          <div className="icon-badge icon-badge--xl icon-badge--green">
            <img src="/assets/icon-check.svg" width={44} height={44} alt="" />
          </div>
          <h1 className="t-h28 center w-full">Baseline Saved!</h1>
          <p className="t-sub center w-full">
            From now on, Unslouch measures your posture relative to your
            calibrated upright baseline.
          </p>

          <div className="glass-card" style={{ gap: 12 }}>
            <p className="t-caps">SAVED BASELINE</p>
            <div className="stats-row">
              <div className="stat-box">
                <p className="stat-box__label">Pitch</p>
                <p className="stat-box__value">
                  {calibration.baseline_pitch.toFixed(1)}°
                </p>
              </div>
              <div className="stat-box">
                <p className="stat-box__label">Roll</p>
                <p className="stat-box__value">
                  {calibration.baseline_roll.toFixed(1)}°
                </p>
              </div>
            </div>
            <p className="row__sub">
              Stability SD: pitch {calibration.pitch_std_dev?.toFixed(2) ?? "—"}° ·
              roll {calibration.roll_std_dev?.toFixed(2) ?? "—"}°
            </p>
            <p className="row__sub">
              Calibrated {new Date(calibration.calibrated_at).toLocaleString()}
            </p>
          </div>

          <Link href="/live-session" className="app-btn app-btn--primary">
            Start Posture Session
          </Link>
          <button
            type="button"
            className="app-btn app-btn--secondary"
            onClick={() => setPhase("intro")}
          >
            Recalibrate
          </button>
        </div>
      </section>
    );
  }

  const hardwareOnline = Boolean(
    selectedDevice?.is_active &&
      selectedDevice?.last_seen_at &&
      checkedAtMs - new Date(selectedDevice.last_seen_at).getTime() <=
        DEVICE_ONLINE_WINDOW_MS,
  );

  return (
    <section className="screen">
      <div className="content" style={{ gap: 14 }}>
        <TopBar title="Calibration" backHref="/home" />

        <div
          className={`glass-card ${!hardwareOnline ? "glass-card--warn" : ""}`}
          style={{ gap: 8 }}
        >
          <div className="split-row">
            <p className="t-caps" style={{ width: "auto" }}>
              HARDWARE STATUS
            </p>
            <span
              className={`pill ${hardwareOnline ? "pill--green" : "pill--warn"}`}
            >
              {checkingHardware
                ? "Checking..."
                : hardwareOnline
                  ? "Band Online"
                  : "Band Offline"}
            </span>
          </div>
          <p className="row__sub">
            {hardwareOnline
              ? "Your Unslouch Band checked in recently and is ready to calibrate."
              : selectedDevice?.last_seen_at
                ? `Last seen ${new Date(selectedDevice.last_seen_at).toLocaleTimeString()}. Power on your band on Wi-Fi first.`
                : "Band has not checked in yet. Power it on and wait a moment."}
          </p>
          <button
            type="button"
            className="app-btn app-btn--secondary app-btn--48"
            disabled={checkingHardware}
            onClick={() => void refreshDeviceHardware(selectedDeviceId)}
          >
            {checkingHardware ? "Checking Hardware..." : "Recheck Hardware"}
          </button>
        </div>

        <h1 className="t-h26 w-full">Let&apos;s Find Your Baseline</h1>

        {devices.length > 1 && (
          <div className="field">
            <label className="field__label" htmlFor="cal-dev">
              Target Device
            </label>
            <select
              id="cal-dev"
              className="app-input"
              value={selectedDeviceId}
              onChange={(e) => {
                setSelectedDeviceId(e.target.value);
                void refreshDeviceHardware(e.target.value);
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

        <div className="glass-card" style={{ gap: 10 }}>
          <div className="row row--top">
            <div className="step-num">1</div>
            <div className="row__text">
              <p className="row__title">Wear the band</p>
              <p className="row__sub">
                Clip it securely onto your upper back between shoulder blades
              </p>
            </div>
          </div>
          <div className="row row--top">
            <div className="step-num">2</div>
            <div className="row__text">
              <p className="row__title">Stand upright (Neutral Pose)</p>
              <p className="row__sub">
                Feet shoulder-width apart, shoulders relaxed, looking straight
                ahead
              </p>
            </div>
          </div>
          <div className="row row--top">
            <div className="step-num">3</div>
            <div className="row__text">
              <p className="row__title">Hold still (~3–5 seconds)</p>
              <p className="row__sub">
                Wait while the band records stable samples without moving
              </p>
            </div>
          </div>
        </div>

        {calibration && (
          <div className="glass-card" style={{ gap: 6, padding: "12px 16px" }}>
            <p className="t-caps">CURRENT BASELINE</p>
            <p className="row__sub">
              Pitch {calibration.baseline_pitch.toFixed(1)}° · Roll{" "}
              {calibration.baseline_roll.toFixed(1)}° (
              {new Date(calibration.calibrated_at).toLocaleDateString()})
            </p>
          </div>
        )}

        {openSession && (
          <div className="glass-card glass-card--warn" style={{ gap: 8 }}>
            <p className="row__title">Active Session Running</p>
            <p className="row__sub">
              The band pauses calibration while a session is {openSession.status}.
              Stop your active session first, then return here to calibrate.
            </p>
            <Link
              href={
                openSession.status === "ACTIVE"
                  ? "/live-session"
                  : `/sessions/${openSession.session_id}`
              }
              className="app-btn app-btn--secondary app-btn--48"
            >
              Go to Active Session
            </Link>
          </div>
        )}

        {error && <p className="field-error">{error}</p>}

        <button
          type="button"
          className="app-btn app-btn--primary"
          disabled={busy || checkingHardware || !hardwareOnline || Boolean(openSession)}
          onClick={handleStartCalibration}
        >
          {busy
            ? "Sending Command..."
            : openSession
              ? "Stop Active Session First"
              : hardwareOnline
                ? "Start Calibration"
                : "Band Offline — Recheck Above"}
        </button>
      </div>
    </section>
  );
}
