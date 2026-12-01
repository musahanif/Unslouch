"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { listSessions } from "@/lib/api/session-api";
import {
  listExerciseLogs,
  listExerciseRecommendations,
} from "@/lib/api/exercise-api";
import { computeExerciseProgress } from "@/lib/utils/exercise-progress";
import { useAuth } from "@/providers/AuthProvider";
import { BottomNav } from "@/components/shell/BottomNav";
import type { Session } from "@/types/api";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function sessionScore(s: Session): number | null {
  const g = s.total_good_posture_sec ?? 0;
  const b = s.total_slouch_sec ?? 0;
  if (g + b === 0) return null;
  return Math.round((g / (g + b)) * 100);
}

export function DashboardView() {
  const { user } = useAuth();
  const [sessions, setSessions] = useState<Session[]>([]);
  const [exerciseMinutesToday, setExerciseMinutesToday] = useState(0);
  const [selectedDay, setSelectedDay] = useState<number>(
    (new Date().getDay() + 6) % 7,
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    const load = async () => {
      try {
        const [sessRes, recRes, logsRes] = await Promise.all([
          listSessions(50),
          listExerciseRecommendations(30),
          listExerciseLogs(100),
        ]);
        if (!active) return;
        setSessions(sessRes.sessions);

        const { minutesToday } = computeExerciseProgress(
          recRes.recommendations,
          logsRes.logs,
        );
        setExerciseMinutesToday(minutesToday);
      } catch (err) {
        if (active) {
          setError(
            err instanceof Error ? err.message : "Could not load insights.",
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

  const completed = sessions.filter((s) => s.status === "COMPLETED");
  const scores = completed
    .map(sessionScore)
    .filter((v): v is number => v !== null);
  const avgScore =
    scores.length > 0
      ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length)
      : null;

  const totalGoodMin = Math.round(
    completed.reduce((acc, s) => acc + (s.total_good_posture_sec ?? 0), 0) / 60,
  );

  const dayBuckets = WEEKDAYS.map((_, idx) => {
    const daySessions = completed.filter((s) => {
      if (!s.start_time) return false;
      const d = (new Date(s.start_time).getDay() + 6) % 7;
      return d === idx;
    });
    const dayScores = daySessions
      .map(sessionScore)
      .filter((v): v is number => v !== null);
    const val =
      dayScores.length > 0
        ? Math.round(dayScores.reduce((a, b) => a + b, 0) / dayScores.length)
        : 0;
    return { val, count: daySessions.length };
  });

  const targetMin = user?.target_daily_exercise_min ?? 15;
  const goalPct = Math.min(100, Math.round((exerciseMinutesToday / targetMin) * 100));

  return (
    <section className="screen">
      <div className="content content--with-nav" style={{ gap: 16 }}>
        <div className="split-row">
          <div>
            <h1 className="t-h30">Insights</h1>
            <p className="t-sub">Posture score &amp; session history</p>
          </div>
          <Link
            href="/notifications"
            className="icon-badge icon-badge--peach"
            aria-label="Notifications"
          >
            <img src="/assets/icon-bell-18.svg" width={18} height={18} alt="" />
          </Link>
        </div>

        {loading ? (
          <p className="t-sub">Loading posture history...</p>
        ) : error ? (
          <div className="glass-card glass-card--danger">
            <p className="row__title">Could not load insights</p>
            <p className="t-sub">{error}</p>
          </div>
        ) : sessions.length === 0 ? (
          <div className="empty-state">
            <div className="icon-badge icon-badge--peach icon-badge--48">
              <img src="/assets/icon-sparkles-24.svg" width={24} height={24} alt="" />
            </div>
            <p className="t-body-bold">No Sessions Yet</p>
            <p className="t-sub">
              Start a posture tracking session with your calibrated Unslouch Band
              to build your weekly insights.
            </p>
            <Link href="/live-session" className="app-btn app-btn--primary app-btn--48">
              Go to Live Session
            </Link>
          </div>
        ) : (
          <>
            <div className="stats-row">
              <div className="stat-box">
                <p className="stat-box__label">Avg Score</p>
                <p className="stat-box__value">
                  {avgScore !== null ? `${avgScore}%` : "—"}
                </p>
              </div>
              <div className="stat-box">
                <p className="stat-box__label">Good Posture</p>
                <p className="stat-box__value">{totalGoodMin}m</p>
              </div>
              <div className="stat-box">
                <p className="stat-box__label">Sessions</p>
                <p className="stat-box__value">{sessions.length}</p>
              </div>
            </div>

            <div className="glass-card" style={{ gap: 10 }}>
              <div className="split-row">
                <p className="t-caps">WEEKLY POSTURE AVERAGE</p>
                <p className="row__sub">
                  {WEEKDAYS[selectedDay]}:{" "}
                  {dayBuckets[selectedDay].count > 0
                    ? `${dayBuckets[selectedDay].val}%`
                    : "No data"}
                </p>
              </div>
              <div className="bar-chart">
                {WEEKDAYS.map((day, i) => {
                  const pct = dayBuckets[i].val;
                  return (
                    <button
                      key={day}
                      type="button"
                      className={`bar-col${selectedDay === i ? " is-selected" : ""}`}
                      onClick={() => setSelectedDay(i)}
                    >
                      <span
                        className="bar-col__value"
                        style={{ height: `${Math.max(8, Math.round(pct * 0.78))}px` }}
                      />
                      <span>{day}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="progress--flow">
              <div className="progress__head">
                <p className="progress__title">Today&apos;s Exercise Target</p>
                <p className="progress__pct">
                  {exerciseMinutesToday} / {targetMin} min ({goalPct}%)
                </p>
              </div>
              <div className="progress__track">
                <div className="progress__fill" style={{ width: `${goalPct}%` }} />
              </div>
            </div>

            <div className="glass-card" style={{ gap: 12 }}>
              <p className="t-caps">RECENT SESSIONS</p>
              {sessions.map((s) => {
                const score = sessionScore(s);
                const pillCls =
                  s.status === "COMPLETED"
                    ? "pill--green"
                    : s.status === "FAILED"
                      ? "pill--rec"
                      : "pill--warn";
                return (
                  <Link
                    key={s.session_id}
                    href={
                      s.status === "ACTIVE"
                        ? "/live-session"
                        : `/sessions/${s.session_id}`
                    }
                    className="row row--link"
                  >
                    <div className="row__text">
                      <p className="row__title">
                        {s.start_time
                          ? new Date(s.start_time).toLocaleString([], {
                              month: "short",
                              day: "numeric",
                              hour: "2-digit",
                              minute: "2-digit",
                            })
                          : "Session"}
                      </p>
                      <p className="row__sub">
                        {score !== null ? `${score}% good posture` : s.status}
                      </p>
                    </div>
                    <span className={`pill ${pillCls}`}>{s.status ?? "—"}</span>
                  </Link>
                );
              })}
            </div>
          </>
        )}
      </div>
      <BottomNav active="insights" />
    </section>
  );
}
