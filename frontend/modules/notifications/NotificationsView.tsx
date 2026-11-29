"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { dismissAlert, listSessionAlerts } from "@/lib/api/alert-api";
import { listSessions } from "@/lib/api/session-api";
import { BottomNav } from "@/components/shell/BottomNav";
import { TopBar } from "@/components/shell/TopBar";
import { useAuth } from "@/providers/AuthProvider";
import type { Alert } from "@/types/api";

export function NotificationsView() {
  const { toast } = useAuth();
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const sessRes = await listSessions(10);
        const results = await Promise.all(
          sessRes.sessions.slice(0, 6).map((s) => listSessionAlerts(s.session_id)),
        );
        if (!active) return;

        const merged = results
          .flatMap((r) => r.alerts)
          .sort((a, b) => {
            const ta = a.triggered_at ? new Date(a.triggered_at).getTime() : 0;
            const tb = b.triggered_at ? new Date(b.triggered_at).getTime() : 0;
            return tb - ta;
          });
        setAlerts(merged);
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : "Could not load alerts.");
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

  const handleDismiss = async (alertId: string) => {
    try {
      await dismissAlert(alertId);
      setAlerts((prev) =>
        prev.map((a) =>
          a.alert_id === alertId ? { ...a, dismissed_or_corrected: true } : a,
        ),
      );
      toast("Alert dismissed.");
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to dismiss alert.");
    }
  };

  return (
    <section className="screen">
      <div className="content content--with-nav" style={{ gap: 14 }}>
        <TopBar title="Alerts & Activity" backHref="/home" />

        {loading ? (
          <p className="t-sub">Loading posture alerts...</p>
        ) : error ? (
          <div className="glass-card glass-card--danger">
            <p className="row__title">Could not load notifications</p>
            <p className="t-sub">{error}</p>
          </div>
        ) : alerts.length === 0 ? (
          <div className="empty-state">
            <div className="icon-badge icon-badge--peach icon-badge--48">
              <img src="/assets/icon-bell-18.svg" width={22} height={22} alt="" />
            </div>
            <p className="t-body-bold">No Alerts Yet</p>
            <p className="t-sub">
              Sustained posture alerts from your live sessions appear here.
            </p>
          </div>
        ) : (
          <div className="glass-card" style={{ gap: 12 }}>
            <p className="t-caps">RECENT POSTURE ALERTS</p>
            {alerts.map((alert) => (
              <div className="row row--top" key={alert.alert_id}>
                <div className="icon-badge icon-badge--warn icon-badge--36">
                  <img src="/assets/notif-warning.svg" width={18} height={18} alt="" />
                </div>
                <div className="row__text">
                  <p className="row__title">
                    {alert.trigger_reason || "Slouch alert"}
                  </p>
                  <p className="row__sub">
                    {alert.triggered_at
                      ? new Date(alert.triggered_at).toLocaleString()
                      : ""}{" "}
                    ·{" "}
                    <Link
                      href={`/sessions/${alert.session_id}`}
                      className="inline-link"
                      style={{ color: "var(--teal-600)", fontSize: 12 }}
                    >
                      View session
                    </Link>
                  </p>
                </div>
                {alert.dismissed_or_corrected ? (
                  <span className="pill pill--muted">Done</span>
                ) : (
                  <button
                    type="button"
                    className="pill pill--peach"
                    onClick={() => void handleDismiss(alert.alert_id)}
                  >
                    Dismiss
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
      <BottomNav active="home" />
    </section>
  );
}
