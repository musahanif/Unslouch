"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { getActiveCalibration } from "@/lib/api/calibration-api";
import {
  listDevices,
  rotateDeviceCredential,
  unpairDevice,
} from "@/lib/api/pair-api";
import { TopBar } from "@/components/shell/TopBar";
import { useAuth } from "@/providers/AuthProvider";
import type { Calibration, DeviceCredential, PairedDevice } from "@/types/api";

const DEVICE_ONLINE_WINDOW_MS = 20_000;

export function ManageDeviceView() {
  const { toast } = useAuth();
  const [devices, setDevices] = useState<PairedDevice[]>([]);
  const [calibration, setCalibration] = useState<Calibration | null>(null);
  const [rotatedCred, setRotatedCred] = useState<DeviceCredential | null>(null);
  const [confirmUnpair, setConfirmUnpair] = useState(false);
  const [unpairing, setUnpairing] = useState(false);
  const [unpairedResult, setUnpairedResult] = useState<{
    serialNumber: string;
    setupCode: string;
  } | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [loading, setLoading] = useState(true);
  const [rotating, setRotating] = useState(false);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const res = await listDevices();
        if (!active) return;
        setDevices(res.devices);
        setNowMs(Date.now());
        if (res.devices.length > 0) {
          const cal = await getActiveCalibration(res.devices[0].device_id);
          if (active) setCalibration(cal.calibration);
        }
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();

    const timer = window.setInterval(() => {
      void listDevices()
        .then((res) => {
          if (active) {
            setDevices(res.devices);
            setNowMs(Date.now());
          }
        })
        .catch(() => undefined);
    }, 10_000);

    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);

  const primary = devices[0] ?? null;

  const isOnline = Boolean(
    primary?.is_active &&
      primary?.last_seen_at &&
      nowMs - new Date(primary.last_seen_at).getTime() <=
        DEVICE_ONLINE_WINDOW_MS,
  );
  const statusPill = !primary?.is_active
    ? { cls: "pill--rec", label: "Inactive" }
    : isOnline
      ? { cls: "pill--green", label: "Online" }
      : { cls: "pill--warn", label: "Offline" };

  const handleRotate = async () => {
    if (!primary) return;
    setRotating(true);
    try {
      const res = await rotateDeviceCredential(primary.device_id);
      setRotatedCred(res.credential);
      toast("Pending credential issued — apply it to your device.");
    } catch (err) {
      toast(
        err instanceof Error
          ? err.message
          : "Could not rotate device credential.",
      );
    } finally {
      setRotating(false);
    }
  };

  const handleUnpair = async () => {
    if (!primary) return;
    setUnpairing(true);
    try {
      const res = await unpairDevice(primary.device_id);
      setUnpairedResult({
        serialNumber: primary.serial_number,
        setupCode: res.setupCode,
      });
      setDevices((prev) =>
        prev.filter((d) => d.device_id !== primary.device_id),
      );
      setCalibration(null);
      setRotatedCred(null);
      setConfirmUnpair(false);
      toast("Band unpaired. A fresh setup code was issued.");
    } catch (err) {
      toast(
        err instanceof Error ? err.message : "Could not unpair device.",
      );
    } finally {
      setUnpairing(false);
    }
  };

  return (
    <section className="screen">
      <div className="content" style={{ gap: 14 }}>
        <TopBar title="Manage Device" backHref="/settings" />

        {loading ? (
          <p className="t-sub">Loading paired devices...</p>
        ) : unpairedResult ? (
          <div className="glass-card glass-card--dark" style={{ gap: 12 }}>
            <p className="t-caps">BAND UNPAIRED</p>
            <p className="row__title" style={{ color: "var(--white)" }}>
              {unpairedResult.serialNumber} Released
            </p>
            <p className="t-14-white">
              Ownership and active device credentials were revoked. When powered
              on near Wi-Fi, your ESP32 automatically clears saved credentials
              and returns to Bluetooth pairing mode.
            </p>
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                gap: 6,
                padding: "12px 14px",
                borderRadius: 14,
                background: "rgba(255, 255, 255, 0.08)",
                border: "1px solid rgba(255, 219, 189, 0.3)",
              }}
            >
              <p className="t-caps">NEW ONE-TIME SETUP CODE</p>
              <p
                className="row__title"
                style={{ wordBreak: "break-all", fontSize: 18, letterSpacing: "0.04em" }}
              >
                {unpairedResult.setupCode}
              </p>
              <p className="row__sub">
                Save this code to re-pair {unpairedResult.serialNumber} to this
                or another account.
              </p>
            </div>
            <button
              type="button"
              className="app-btn app-btn--secondary app-btn--48"
              onClick={async () => {
                await navigator.clipboard.writeText(
                  `SERIAL=${unpairedResult.serialNumber}\nSETUP_CODE=${unpairedResult.setupCode}`,
                );
                toast("Serial & new setup code copied.");
              }}
            >
              Copy New Setup Code
            </button>
            <Link href="/pairing" className="app-btn app-btn--primary app-btn--48">
              Pair Band Again
            </Link>
          </div>
        ) : !primary ? (
          <div className="empty-state">
            <p className="t-body-bold">No Paired Device</p>
            <p className="t-sub">
              Pair your Unslouch Band to manage calibration and Wi-Fi.
            </p>
            <Link href="/pairing" className="app-btn app-btn--primary app-btn--48">
              Pair Device
            </Link>
          </div>
        ) : (
          <>
            <div className="glass-card" style={{ gap: 12 }}>
              <div className="row">
                <div className="icon-badge icon-badge--peach icon-badge--48">
                  <img
                    src="/assets/icon-bluetooth-24b.svg"
                    width={24}
                    height={24}
                    alt=""
                  />
                </div>
                <div className="row__text">
                  <p className="row__title">
                    {primary.device_model || "Unslouch Band"}
                  </p>
                  <p className="row__sub">{primary.serial_number}</p>
                </div>
                <span className={`pill ${statusPill.cls}`}>
                  {statusPill.label}
                </span>
              </div>

              <div className="stats-row">
                <div className="stat-box">
                  <p className="stat-box__label">Battery</p>
                  <p className="stat-box__value">
                    {primary.battery_level !== null
                      ? `${primary.battery_level}%`
                      : "—"}
                  </p>
                </div>
                <div className="stat-box">
                  <p className="stat-box__label">Firmware</p>
                  <p className="stat-box__value">
                    {primary.firmware_version || "1.1.0"}
                  </p>
                </div>
                <div className="stat-box">
                  <p className="stat-box__label">Last seen</p>
                  <p className="stat-box__value" style={{ fontSize: 14 }}>
                    {primary.last_seen_at
                      ? new Date(primary.last_seen_at).toLocaleTimeString([], {
                          hour: "2-digit",
                          minute: "2-digit",
                        })
                      : "Never"}
                  </p>
                </div>
              </div>
            </div>

            <div className="glass-card" style={{ gap: 10 }}>
              <p className="t-caps">POSTURE BASELINE</p>
              <p className="row__sub">
                {calibration
                  ? `Pitch ${calibration.baseline_pitch.toFixed(1)}° · Roll ${calibration.baseline_roll.toFixed(1)}° (${new Date(calibration.calibrated_at).toLocaleDateString()})`
                  : "Not calibrated yet."}
              </p>
              <Link
                href="/calibration"
                className="app-btn app-btn--secondary app-btn--48"
              >
                {calibration ? "Recalibrate Baseline" : "Calibrate Now"}
              </Link>
            </div>

            <div className="glass-card" style={{ gap: 10 }}>
              <p className="t-caps">WI-FI &amp; CREDENTIALS</p>
              <p className="row__sub">
                Moving to a new Wi-Fi network? Hold the ESP32 BOOT button for 3
                seconds while idle, then open BLE Wi-Fi Update.
              </p>
              <Link
                href="/pairing?mode=ble"
                className="app-btn app-btn--primary app-btn--48"
              >
                Update Wi-Fi Over Bluetooth
              </Link>
              <button
                type="button"
                className="app-btn app-btn--secondary app-btn--48"
                disabled={rotating}
                onClick={() => void handleRotate()}
              >
                {rotating ? "Rotating..." : "Rotate Device Credential"}
              </button>
            </div>

            {rotatedCred && (
              <div className="glass-card glass-card--dark" style={{ gap: 8 }}>
                <p className="t-caps">PENDING CREDENTIAL ISSUED</p>
                <p className="t-14-white">
                  Your old secret stays active until the band activates this new
                  credential. Copy and keep it safe now.
                </p>
                <p className="t-hint" style={{ wordBreak: "break-all" }}>
                  Secret: {rotatedCred.secret}
                </p>
              </div>
            )}

            {confirmUnpair ? (
              <div className="glass-card glass-card--danger" style={{ gap: 10 }}>
                <p className="row__title">Unpair {primary.serial_number}?</p>
                <p className="t-sub">
                  Your past posture sessions stay saved. The device credential
                  is revoked immediately, a fresh setup code is issued, and the
                  ESP32 automatically resets into Bluetooth mode on next poll.
                </p>
                <div className="btn-row">
                  <button
                    type="button"
                    className="app-btn app-btn--secondary app-btn--48"
                    disabled={unpairing}
                    onClick={() => setConfirmUnpair(false)}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="app-btn app-btn--danger app-btn--48"
                    disabled={unpairing}
                    onClick={() => void handleUnpair()}
                  >
                    {unpairing ? "Unpairing..." : "Confirm Unpair"}
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                className="app-btn app-btn--danger app-btn--48"
                onClick={() => setConfirmUnpair(true)}
              >
                Unpair Device
              </button>
            )}
          </>
        )}
      </div>
    </section>
  );
}
