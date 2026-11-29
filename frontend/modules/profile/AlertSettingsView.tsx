"use client";

import { useState, type FormEvent } from "react";
import { updateCurrentUser } from "@/lib/api/auth-api";
import { TopBar } from "@/components/shell/TopBar";
import { useAuth } from "@/providers/AuthProvider";

const DELAY_PRESETS = [10, 15, 30, 60, 120];

export function AlertSettingsView() {
  const { user, setUser, toast } = useAuth();
  const [thresholdSec, setThresholdSec] = useState<number>(
    user?.posture_alert_threshold_sec ?? 10,
  );
  const [saving, setSaving] = useState(false);

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await updateCurrentUser({
        posture_alert_threshold_sec: thresholdSec,
      });
      setUser(res.user);
      toast(`Slouch alert delay saved (${thresholdSec}s).`);
    } catch (err) {
      toast(
        err instanceof Error ? err.message : "Could not save alert settings.",
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="screen">
      <form className="content" style={{ gap: 14 }} onSubmit={handleSave}>
        <TopBar title="Alert Settings" backHref="/settings" />

        <div className="glass-card" style={{ gap: 12 }}>
          <div className="split-row">
            <p className="row__title">Alert Delay</p>
            <span className="pill pill--peach">{thresholdSec} sec</span>
          </div>
          <p className="row__sub">
            Choose how many seconds of sustained unfavorable posture trigger a
            live alert (backend allows 3–300 seconds).
          </p>

          <div className="chips">
            {DELAY_PRESETS.map((sec) => (
              <button
                key={sec}
                type="button"
                className={`app-chip${thresholdSec === sec ? " is-selected" : ""}`}
                onClick={() => setThresholdSec(sec)}
              >
                {sec < 60 ? `${sec} sec` : `${sec / 60} min`}
              </button>
            ))}
          </div>

          <input
            type="range"
            className="range"
            min={3}
            max={300}
            value={thresholdSec}
            onChange={(e) => setThresholdSec(Number(e.target.value))}
            aria-label="Slouch threshold in seconds"
          />
          <div className="split-row row__sub">
            <span>3s (strict)</span>
            <span>300s (relaxed)</span>
          </div>
        </div>

        <div className="glass-card" style={{ gap: 8, opacity: 0.72 }}>
          <div className="split-row">
            <p className="row__title">Band Vibration &amp; Quiet Hours</p>
            <span className="pill pill--muted">Coming soon</span>
          </div>
          <p className="row__sub">
            Hardware haptic motor tuning and quiet-hours schedules are planned
            for a future firmware release.
          </p>
        </div>

        <button type="submit" className="app-btn app-btn--primary" disabled={saving}>
          {saving ? "Saving..." : "Save Alert Threshold"}
        </button>
      </form>
    </section>
  );
}
