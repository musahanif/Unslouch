"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { dismissAlert, listSessionAlerts } from "@/lib/api/alert-api";
import { listSessionRecommendations } from "@/lib/api/exercise-api";
import {
  getSession,
  getSessionAnalysis,
  retrySessionAnalysis,
} from "@/lib/api/session-api";
import { BottomNav } from "@/components/shell/BottomNav";
import { ProgressRing } from "@/components/shell/ProgressRing";
import { TopBar } from "@/components/shell/TopBar";
import { useAuth } from "@/providers/AuthProvider";
import type {
  Alert,
  ExerciseRecommendation,
  Session,
  SessionAnalysis,
  SessionAnalysisWindow,
} from "@/types/api";

function formatDuration(sec: number | null): string {
  if (sec === null || sec < 0) return "0m";
  if (sec < 60) return `${sec}s`;
  return `${Math.round(sec / 60)}m`;
}

function formatLabelName(key: string): string {
  return key
    .replace(/_/g, " ")
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

export function SessionSummaryView({ sessionId }: { sessionId: string }) {
  const { toast } = useAuth();
  const [session, setSession] = useState<Session | null>(null);
  const [analysis, setAnalysis] = useState<SessionAnalysis | null>(null);
  const [recommendations, setRecommendations] = useState<ExerciseRecommendation[]>([]);
  const [safetyNotice, setSafetyNotice] = useState<string>("");
  const [restricted, setRestricted] = useState(false);
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [selectedWindow, setSelectedWindow] =
    useState<SessionAnalysisWindow | null>(null);
  const [loading, setLoading] = useState(true);
  const [retrying, setRetrying] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const inProgress =
    session?.status === "ACTIVE" ||
    session?.status === "FINISHING" ||
    session?.status === "PROCESSING" ||
    analysis?.status === "PENDING" ||
    analysis?.status === "PROCESSING";

  useEffect(() => {
    let active = true;

    const run = async () => {
      try {
        const sessRes = await getSession(sessionId);
        if (!active) return;
        setSession(sessRes.session);

        const [analysisRes, recRes, alertRes] = await Promise.allSettled([
          getSessionAnalysis(sessionId),
          listSessionRecommendations(sessionId),
          listSessionAlerts(sessionId),
        ]);
        if (!active) return;

        if (analysisRes.status === "fulfilled") {
          setAnalysis(analysisRes.value.analysis);
        }
        if (recRes.status === "fulfilled") {
          setRecommendations(recRes.value.recommendations);
          setSafetyNotice(recRes.value.safetyNotice);
          setRestricted(recRes.value.restricted);
        }
        if (alertRes.status === "fulfilled") {
          setAlerts(alertRes.value.alerts);
        }
      } catch (err) {
        if (active) {
          setError(
            err instanceof Error ? err.message : "Could not load session summary.",
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    };

    void run();
    if (!inProgress) {
      return () => {
        active = false;
      };
    }

    const timer = window.setInterval(() => {
      void run();
    }, 2500);

    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [sessionId, inProgress]);

  const handleRetryAnalysis = async () => {
    setRetrying(true);
    try {
      const res = await retrySessionAnalysis(sessionId);
      setAnalysis(res.analysis);
      setSession((prev) => (prev ? { ...prev, status: "PROCESSING" } : prev));
      toast("Analysis re-queued for ML processing.");
    } catch (err) {
      toast(
        err instanceof Error ? err.message : "Could not retry session analysis.",
      );
    } finally {
      setRetrying(false);
    }
  };

  const handleDismiss = async (alertId: string) => {
    try {
      await dismissAlert(alertId);
      setAlerts((prev) =>
        prev.map((a) =>
          a.alert_id === alertId ? { ...a, dismissed_or_corrected: true } : a,
        ),
      );
      toast("Alert marked dismissed.");
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not dismiss alert.");
    }
  };

  if (loading) {
    return (
      <section className="screen">
        <div className="content content--with-nav" style={{ gap: 16 }}>
          <TopBar title="Session Summary" backHref="/dashboard" />
          <p className="t-sub">Loading session report...</p>
        </div>
        <BottomNav active="insights" />
      </section>
    );
  }

  if (error || !session) {
    return (
      <section className="screen">
        <div className="content content--with-nav" style={{ gap: 16 }}>
          <TopBar title="Session Summary" backHref="/dashboard" />
          <div className="glass-card glass-card--danger">
            <p className="t-body-bold">Session unavailable</p>
            <p className="t-sub">{error ?? "Session could not be found."}</p>
            <Link href="/dashboard" className="app-btn app-btn--primary app-btn--48">
              Back to Insights
            </Link>
          </div>
        </div>
        <BottomNav active="insights" />
      </section>
    );
  }

  const goodPct =
    analysis?.slouch_percent !== null && analysis?.slouch_percent !== undefined
      ? Math.max(0, Math.min(100, Math.round(100 - analysis.slouch_percent)))
      : (() => {
          const g = session.total_good_posture_sec ?? 0;
          const b = session.total_slouch_sec ?? 0;
          return g + b > 0 ? Math.round((g / (g + b)) * 100) : null;
        })();

  const labelEntries = analysis?.percent_by_label
    ? Object.entries(analysis.percent_by_label)
    : [];

  return (
    <section className="screen">
      <div className="content content--with-nav" style={{ gap: 14 }}>
        <TopBar
          title="Session Summary"
          backHref="/dashboard"
          rightSlot={
            <Link
              href="/preview/share-physio"
              className="icon-badge icon-badge--glass"
              aria-label="Share preview"
            >
              <img src="/assets/icon-share.svg" width={18} height={18} alt="" />
            </Link>
          }
        />

        <p className="t-sub w-full">
          {session.start_time
            ? new Date(session.start_time).toLocaleString([], {
                dateStyle: "medium",
                timeStyle: "short",
              })
            : "Session"}{" "}
          · {session.status ?? "UNKNOWN"}
        </p>

        {inProgress && (
          <div className="glass-card glass-card--warn" style={{ gap: 8 }}>
            <div className="split-row">
              <p className="row__title">
                {session.status === "ACTIVE"
                  ? "Session is Active"
                  : session.status === "FINISHING"
                    ? "Waiting on Device Upload"
                    : analysis?.error_message
                      ? "Analysis Failed - will retry"
                      : "ML Analysis In Progress"}
              </p>
              <span className="pill pill--warn">{session.status}</span>
            </div>
            <p className="t-sub">
              {session.status === "FINISHING"
                ? "The ESP32 band is finishing queued LittleFS batch uploads before finalization."
                : analysis?.error_message
                  ? `Temporary ML service error (${analysis.error_message}). Raw data is preserved and the background worker will automatically retry.`
                  : "Classifying posture windows and evaluating exercise recommendations..."}
            </p>
            {session.status === "ACTIVE" && (
              <Link href="/live-session" className="app-btn app-btn--primary app-btn--48">
                Return to Live Session
              </Link>
            )}
          </div>
        )}

        {session.status === "FAILED" || analysis?.status === "FAILED" ? (
          <div className="glass-card glass-card--danger" style={{ gap: 10 }}>
            <p className="row__title">Analysis Failed</p>
            <p className="t-sub">
              {analysis?.error_message ||
                "Posture classification did not complete for this session."}
            </p>
            <button
              type="button"
              className="app-btn app-btn--primary app-btn--48"
              disabled={retrying}
              onClick={() => void handleRetryAnalysis()}
            >
              {retrying ? "Re-queueing..." : "Retry Analysis"}
            </button>
          </div>
        ) : null}

        {goodPct !== null && (
          <div className="center-row">
            <ProgressRing
              size={180}
              pct={goodPct}
              color={goodPct >= 75 ? "var(--green)" : "var(--warn)"}
            >
              <span className="t-num36">{goodPct}%</span>
              <span className="t-hint" style={{ color: "var(--peach)" }}>
                good posture
              </span>
            </ProgressRing>
          </div>
        )}

        <div className="stats-row">
          <div className="stat-box">
            <p className="stat-box__label">Good posture</p>
            <p className="stat-box__value">
              {formatDuration(session.total_good_posture_sec)}
            </p>
          </div>
          <div className="stat-box">
            <p className="stat-box__label">Slouching</p>
            <p className="stat-box__value">
              {formatDuration(session.total_slouch_sec)}
            </p>
          </div>
          <div className="stat-box">
            <p className="stat-box__label">Alerts</p>
            <p className="stat-box__value">{alerts.length}</p>
          </div>
        </div>

        {labelEntries.length > 0 && (
          <div className="glass-card" style={{ gap: 10 }}>
            <p className="t-caps">POSTURE &amp; ACTIVITY BREAKDOWN</p>
            {labelEntries.map(([label, pct]) => {
              const numericPct = Math.round(Number(pct) || 0);
              const isSlouch = label.toLowerCase().includes("slouch");
              return (
                <div className="meter-row" key={label}>
                  <span className="meter-row__label">{formatLabelName(label)}</span>
                  <div className="meter-row__bar bar bar--8">
                    <div
                      className={`bar__fill ${
                        isSlouch ? "bar__fill--warn" : "bar__fill--green"
                      }`}
                      style={{ width: `${Math.min(100, numericPct)}%` }}
                    />
                  </div>
                  <span className="meter-row__value">{numericPct}%</span>
                </div>
              );
            })}
            {analysis?.model_version && (
              <p className="t-hint">
                Model {analysis.model_version} · {analysis.window_count ?? 0} windows
              </p>
            )}
          </div>
        )}

        {analysis?.windows && analysis.windows.length > 0 && (
          <div className="glass-card" style={{ gap: 10 }}>
            <p className="t-caps">POSTURE TIMELINE (TAP A WINDOW)</p>
            <div className="timeline">
              {analysis.windows.slice(0, 30).map((win, idx) => {
                const cls = win.is_unfavorable
                  ? "tl--slouch"
                  : win.activity === "BENDING"
                    ? "tl--bend"
                    : "tl--good";
                const windowKey =
                  win.session_analysis_window_id ??
                  `${win.start_offset_ms}-${idx}`;
                const active = Boolean(
                  selectedWindow &&
                    selectedWindow.start_offset_ms === win.start_offset_ms &&
                    selectedWindow.session_analysis_window_id ===
                      win.session_analysis_window_id,
                );
                return (
                  <button
                    key={windowKey}
                    type="button"
                    className={`tl ${cls}${active ? " is-active" : ""}`}
                    aria-label={`${formatLabelName(win.label)} at ${Math.round(win.start_offset_ms / 1000)}s`}
                    onClick={() => setSelectedWindow(win)}
                  />
                );
              })}
            </div>
            <div className="legend">
              <span>
                <img src="/assets/legend-good.svg" width={10} height={10} alt="" /> Upright
              </span>
              <span>
                <img src="/assets/legend-slouch.svg" width={10} height={10} alt="" /> Unfavorable
              </span>
              <span>
                <img src="/assets/legend-bending.svg" width={10} height={10} alt="" /> Bending
              </span>
            </div>
            {selectedWindow && (
              <p className="row__sub">
                +{Math.round(selectedWindow.start_offset_ms / 1000)}s:{" "}
                <strong>{formatLabelName(selectedWindow.label)}</strong> (
                {Math.round(selectedWindow.confidence * 100)}% confidence)
              </p>
            )}
          </div>
        )}

        {alerts.length > 0 && (
          <div className="glass-card" style={{ gap: 10 }}>
            <p className="t-caps">ALERTS IN THIS SESSION</p>
            {alerts.map((alert) => (
              <div className="split-row" key={alert.alert_id}>
                <div className="row__text">
                  <p className="row__title">
                    {alert.trigger_reason ?? "Slouch alert"}
                  </p>
                  <p className="row__sub">
                    {alert.triggered_at
                      ? new Date(alert.triggered_at).toLocaleTimeString()
                      : ""}
                  </p>
                </div>
                {alert.dismissed_or_corrected ? (
                  <span className="pill pill--muted">Dismissed</span>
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

        <div className="glass-card glass-card--dark" style={{ gap: 10 }}>
          <p className="t-caps">RECOMMENDED EXERCISES</p>
          {safetyNotice && <p className="t-hint">{safetyNotice}</p>}
          {restricted ? (
            <p className="t-14-white">
              Exercise recommendations are currently paused under your safety settings. You can update this in Profile Settings.
            </p>
          ) : recommendations.length === 0 ? (
            <p className="t-14-white">
              No tailored recommendations generated yet. Browse the full guided exercise library anytime.
            </p>
          ) : (
            recommendations.map((rec) => (
              <Link
                key={rec.recommendation_id}
                href={`/exercises/${rec.exercise.exercise_id}?recommendationId=${rec.recommendation_id}`}
                className="row row--link"
                style={{ width: "100%" }}
              >
                <span className="icon-badge icon-badge--peach icon-badge--36">
                  <img src="/assets/icon-dumbbell-18.svg" width={18} height={18} alt="" />
                </span>
                <span className="row__text">
                  <span className="row__title" style={{ color: "var(--white)" }}>
                    {rec.exercise.title}
                  </span>
                  <span className="row__sub">
                    {rec.reason_pattern || rec.exercise.target_area || "Posture support"}
                  </span>
                </span>
                <span className="pill pill--peach">
                  {rec.exercise_logs.some((l) => l.is_completed) ? "Done" : "Start"}
                </span>
              </Link>
            ))
          )}
        </div>
      </div>
      <BottomNav active="insights" />
    </section>
  );
}
