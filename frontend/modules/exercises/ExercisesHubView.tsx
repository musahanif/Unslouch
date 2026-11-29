"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  listExerciseLogs,
  listExerciseRecommendations,
  listExercises,
  type ExerciseLogWithExercise,
} from "@/lib/api/exercise-api";
import { listSessions } from "@/lib/api/session-api";
import { computeExerciseProgress } from "@/lib/utils/exercise-progress";
import { useAuth } from "@/providers/AuthProvider";
import { BottomNav } from "@/components/shell/BottomNav";
import type { Exercise, ExerciseRecommendation } from "@/types/api";

function formatMins(sec: number | null): string {
  if (!sec) return "2 min";
  const m = Math.max(1, Math.round(sec / 60));
  return `${m} min`;
}

export function ExercisesHubView() {
  const { user } = useAuth();
  const [exercises, setExercises] = useState<Exercise[]>([]);
  const [recommendations, setRecommendations] = useState<
    ExerciseRecommendation[]
  >([]);
  const [directLogs, setDirectLogs] = useState<ExerciseLogWithExercise[]>([]);
  const [hasCompletedSession, setHasCompletedSession] = useState(false);
  const [restricted, setRestricted] = useState(false);
  const [safetyNotice, setSafetyNotice] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const [catRes, recRes, sessRes, logsRes] = await Promise.all([
          listExercises(),
          listExerciseRecommendations(50),
          listSessions(10),
          listExerciseLogs(100),
        ]);
        if (!active) return;
        setExercises(catRes.exercises);
        setSafetyNotice(recRes.safetyNotice || catRes.safetyNotice);
        setRecommendations(recRes.recommendations);
        setDirectLogs(logsRes.logs);
        setRestricted(recRes.restricted);
        const completed =
          recRes.hasCompletedSession ??
          sessRes.sessions.some((s) => s.status === "COMPLETED");
        setHasCompletedSession(completed);
      } catch (err) {
        if (active) {
          setError(
            err instanceof Error ? err.message : "Could not load exercises.",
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

  const {
    minutesToday,
    completedLogs,
    completedExerciseIds,
    completedTodayExerciseIds,
  } = computeExerciseProgress(recommendations, directLogs);

  const targetMin = user?.target_daily_exercise_min ?? 15;
  const pct = Math.min(100, Math.round((minutesToday / targetMin) * 100));

  // Deduplicate by exercise_id keeping the most recent session recommendation per exercise.
  const latestByExercise: ExerciseRecommendation[] = [];
  const seenExerciseIds = new Set<string>();
  for (const rec of recommendations) {
    if (!seenExerciseIds.has(rec.exercise_id)) {
      seenExerciseIds.add(rec.exercise_id);
      latestByExercise.push(rec);
    }
  }

  return (
    <section className="screen">
      <div className="content content--with-nav" style={{ gap: 14 }}>
        <div className="split-row">
          <div>
            <h1 className="t-h30">Exercises</h1>
            <p className="t-sub">
              Clinician-reviewed posture &amp; mobility breaks
            </p>
          </div>
        </div>

        <div className="progress--flow">
          <div className="progress__head">
            <p className="progress__title">Today&apos;s Recovery Goal</p>
            <p className="progress__pct">
              {minutesToday} / {targetMin} min
            </p>
          </div>
          <div className="progress__track">
            <div className="progress__fill" style={{ width: `${pct}%` }} />
          </div>
        </div>

        {safetyNotice && (
          <div
            className="glass-card glass-card--warn"
            style={{ gap: 6, padding: 14 }}
          >
            <p className="t-caps">CLINICAL SAFETY NOTICE</p>
            <p className="row__sub">{safetyNotice}</p>
          </div>
        )}

        {loading ? (
          <p className="t-sub">Loading exercises...</p>
        ) : error ? (
          <div className="glass-card glass-card--danger">
            <p className="row__title">Could not load exercises</p>
            <p className="t-sub">{error}</p>
          </div>
        ) : (
          <>
            <div className="split-row">
              <p className="t-caps" style={{ width: "auto" }}>
                EXERCISE RECOMMENDATIONS
              </p>
              <Link href="/exercises/library" className="text-link">
                Browse Library ({exercises.length})
              </Link>
            </div>

            {!hasCompletedSession ? (
              <div className="glass-card glass-card--danger" style={{ gap: 10 }}>
                <div className="split-row">
                  <p className="row__title">Complete a Session First</p>
                  <span className="pill pill--rec">Locked</span>
                </div>
                <p className="row__sub">
                  Personalized exercise recommendations are unavailable until you
                  complete at least one analyzed posture session.
                </p>
                <Link
                  href="/live-session"
                  className="app-btn app-btn--primary app-btn--48"
                >
                  Start Posture Session
                </Link>
              </div>
            ) : restricted ? (
              <div className="glass-card" style={{ gap: 8 }}>
                <p className="row__title">Exercise Guidance Restricted</p>
                <p className="t-sub">
                  Personalized exercise recommendations are currently turned off
                  in your profile. You can manage this in Edit Profile.
                </p>
                <Link
                  href="/settings/profile"
                  className="app-btn app-btn--secondary app-btn--48"
                >
                  Open Profile Settings
                </Link>
              </div>
            ) : latestByExercise.length === 0 ? (
              <div className="empty-state">
                <p className="t-body-bold">No Recommendations Generated Yet</p>
                <p className="t-sub">
                  Completed sessions with posture recommendations will appear here.
                </p>
              </div>
            ) : (
              latestByExercise.slice(0, 5).map((rec) => {
                const doneThisSession = rec.exercise_logs.some(
                  (l) => l.is_completed,
                );
                const doneEarlier =
                  !doneThisSession && completedExerciseIds.has(rec.exercise_id);
                const doneEarlierToday =
                  !doneThisSession &&
                  completedTodayExerciseIds.has(rec.exercise_id);

                return (
                  <Link
                    key={rec.recommendation_id}
                    href={`/exercises/${rec.exercise.exercise_id}?recommendationId=${rec.recommendation_id}`}
                    className="glass-card glass-card--dark"
                    style={{ gap: 10, padding: 16 }}
                  >
                    <div className="row row--top">
                      <span className="icon-badge icon-badge--peach icon-badge--44">
                        <img
                          src="/assets/icon-dumbbell-20.svg"
                          width={20}
                          height={20}
                          alt=""
                        />
                      </span>
                      <span className="row__text">
                        <span className="row__title">{rec.exercise.title}</span>
                        <span className="row__sub">
                          {formatMins(rec.exercise.duration_sec)} ·{" "}
                          {rec.exercise.target_area ?? "Posture"}
                        </span>
                      </span>
                      <span
                        className={`pill ${
                          doneThisSession
                            ? "pill--green"
                            : doneEarlier
                              ? "pill--warn"
                              : "pill--peach"
                        }`}
                      >
                        {doneThisSession
                          ? "Completed"
                          : doneEarlier
                            ? "Do Again"
                            : "Start"}
                      </span>
                    </div>
                    <p className="t-reason">
                      {doneEarlierToday
                        ? `Completed earlier today · Recommended again (${rec.reason_pattern ?? "latest session"})`
                        : doneEarlier
                          ? `Completed previously · Recommended again (${rec.reason_pattern ?? "latest session"})`
                          : rec.reason_pattern || "Recommended from your posture analysis"}
                    </p>
                  </Link>
                );
              })
            )}

            <div className="split-row" style={{ marginTop: 4 }}>
              <p className="t-caps" style={{ width: "auto" }}>
                REVIEWED CATALOGUE
              </p>
              <Link href="/exercises/library" className="text-link">
                See all
              </Link>
            </div>

            <div className="glass-card" style={{ gap: 10 }}>
              {exercises.length === 0 ? (
                <p className="t-sub">No exercises in catalogue yet.</p>
              ) : (
                exercises.slice(0, 4).map((ex, idx) => {
                  const isDone = completedExerciseIds.has(ex.exercise_id);
                  const latestLog = completedLogs.find(
                    (entry) => entry.exercise.exercise_id === ex.exercise_id,
                  )?.log;

                  return (
                    <div key={ex.exercise_id} style={{ width: "100%" }}>
                      {idx > 0 && (
                        <div className="divider" style={{ marginBottom: 10 }} />
                      )}
                      <Link
                        href={`/exercises/${ex.exercise_id}`}
                        className="row row--top row--link"
                      >
                        <span className="icon-badge icon-badge--peach icon-badge--36">
                          <img
                            src="/assets/icon-person-18.svg"
                            width={18}
                            height={18}
                            alt=""
                          />
                        </span>
                        <span className="row__text">
                          <span className="row__title">{ex.title}</span>
                          <span className="row__sub">
                            {formatMins(ex.duration_sec)} ·{" "}
                            {ex.target_area ?? "General"} ·{" "}
                            {ex.difficulty_level ?? "BEGINNER"}
                            {latestLog?.completed_at
                              ? ` · Last done ${new Date(latestLog.completed_at).toLocaleDateString()}`
                              : ""}
                          </span>
                        </span>
                        {isDone ? (
                          <span className="pill pill--green">Completed</span>
                        ) : (
                          <img
                            src="/assets/icon-chevron.svg"
                            width={20}
                            height={20}
                            alt=""
                          />
                        )}
                      </Link>
                    </div>
                  );
                })
              )}
            </div>
          </>
        )}
      </div>
      <BottomNav active="exercises" />
    </section>
  );
}
