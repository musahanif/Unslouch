"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { listDevices } from "@/lib/api/pair-api";
import { useAuth } from "@/providers/AuthProvider";
import { BottomNav } from "@/components/shell/BottomNav";
import type { PairedDevice } from "@/types/api";

const DEVICE_ONLINE_WINDOW_MS = 20_000;

function formatScoliosis(type: string | null): string {
  if (type === "THORACIC") return "Thoracic";
  if (type === "LUMBAR") return "Lumbar";
  if (type === "S_CURVE") return "S-Curve";
  return "Not specified";
}

export function ProfileView() {
  const { user } = useAuth();
  const [devices, setDevices] = useState<PairedDevice[]>([]);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    let active = true;
    const refresh = () => {
      void listDevices()
        .then((res) => {
          if (active) {
            setDevices(res.devices);
            setNowMs(Date.now());
          }
        })
        .catch(() => undefined);
    };
    refresh();
    const timer = window.setInterval(refresh, 10_000);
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

  return (
    <section className="screen">
      <div className="content content--with-nav" style={{ gap: 16 }}>
        <div className="split-row">
          <h1 className="t-h30">Profile</h1>
          <Link href="/settings" className="text-link">
            All settings
          </Link>
        </div>

        <div
          className="center-row"
          style={{ flexDirection: "column", alignItems: "center", gap: 8 }}
        >
          <div className="icon-badge icon-badge--peach icon-badge--64">
            <img src="/assets/icon-user-48.svg" width={40} height={40} alt="" />
          </div>
          <p className="t-22-bold">{user?.name}</p>
          <p className="t-sub">{user?.email}</p>
          <div className="pill-row" style={{ justifyContent: "center" }}>
            <span className="pill pill--glass">
              {formatScoliosis(user?.scoliosis_type ?? null)}
            </span>
            <span className="pill pill--glass">
              Goal: {user?.target_daily_exercise_min ?? 15} min/day
            </span>
          </div>
        </div>

        <div className="glass-card" style={{ gap: 10 }}>
          <p className="t-caps">PAIRED DEVICE</p>
          {primary ? (
            <>
              <div className="split-row">
                <div className="row" style={{ width: "auto" }}>
                  <div className="icon-badge icon-badge--peach icon-badge--44">
                    <img
                      src="/assets/icon-bluetooth-24.svg"
                      width={22}
                      height={22}
                      alt=""
                    />
                  </div>
                  <div>
                    <p className="row__title">
                      {primary.device_model || "Unslouch Band"}
                    </p>
                    <p className="row__sub">
                      {primary.serial_number}
                      {primary.battery_level !== null
                        ? ` · ${primary.battery_level}%`
                        : ""}
                    </p>
                  </div>
                </div>
                <span className={`pill ${statusPill.cls}`}>
                  {statusPill.label}
                </span>
              </div>
              <Link
                href="/settings/device"
                className="app-btn app-btn--secondary app-btn--48"
              >
                Manage Device
              </Link>
            </>
          ) : (
            <>
              <p className="row__sub">No device paired yet.</p>
              <Link href="/pairing" className="app-btn app-btn--primary app-btn--48">
                Pair Device
              </Link>
            </>
          )}
        </div>

        <Link href="/settings/alerts" className="glass-card" style={{ gap: 6 }}>
          <div className="split-row">
            <div>
              <p className="row__title">Posture Alert Delay</p>
              <p className="row__sub">
                Notify after {user?.posture_alert_threshold_sec ?? 10}s of
                sustained slouching
              </p>
            </div>
            <img src="/assets/icon-chevron.svg" width={20} height={20} alt="" />
          </div>
        </Link>

        <Link href="/settings/profile" className="glass-card" style={{ gap: 6 }}>
          <div className="split-row">
            <div>
              <p className="row__title">Edit Profile &amp; Safety</p>
              <p className="row__sub">
                Name, scoliosis curve, goal, guidance restriction
              </p>
            </div>
            <img src="/assets/icon-chevron.svg" width={20} height={20} alt="" />
          </div>
        </Link>
      </div>
      <BottomNav active="profile" />
    </section>
  );
}
