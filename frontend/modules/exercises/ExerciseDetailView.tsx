"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  listExerciseRecommendations,
  listExercises,
} from "@/lib/api/exercise-api";
import { TopBar } from "@/components/shell/TopBar";
import { ExerciseIllustration } from "@/components/exercises/ExerciseIllustration";
import type { Exercise, ExerciseRecommendation } from "@/types/api";

export function parseInstructions(instructions: string | null): string[] {
  if (!instructions) {
    return ["Sit or stand upright, move slowly within comfort, and breathe steadily."];
  }
  const lines = instructions
    .split(/\n+/)
    .map((line) => line.replace(/^\d+[\).\s-]+/, "").trim())
    .filter(Boolean);
  if (lines.length > 1) return lines;

  return instructions
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function ExerciseDetailView({ exerciseId }: { exerciseId: string }) {
  const searchParams = useSearchParams();
  const recommendationIdParam = searchParams.get("recommendationId");

  const [exercise, setExercise] = useState<Exercise | null>(null);
  const [recommendation, setRecommendation] =
    useState<ExerciseRecommendation | null>(null);
  const [restricted, setRestricted] = useState(false);
  const [safetyNotice, setSafetyNotice] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const [catRes, recRes] = await Promise.all([
          listExercises(),
          listExerciseRecommendations(50),
        ]);
        if (!active) return;

        setSafetyNotice(recRes.safetyNotice || catRes.safetyNotice);
        setRestricted(recRes.restricted);
        const found =
          catRes.exercises.find(
            (e) => e.exercise_id === exerciseId || e.code === exerciseId,
          ) ?? null;
        setExercise(found);

        const matchedRec = recommendationIdParam
          ? recRes.recommendations.find(
              (r) => r.recommendation_id === recommendationIdParam,
            ) ?? null
          : recRes.recommendations.find(
              (r) =>
                r.exercise_id === found?.exercise_id &&
                !r.exercise_logs.some((l) => l.is_completed),
            ) ?? null;
        setRecommendation(matchedRec);
      } catch (err) {
        if (active) {
          setError(
            err instanceof Error ? err.message : "Could not load exercise.",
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
  }, [exerciseId, recommendationIdParam]);

  if (loading) {
    return (
      <section className="screen">
        <div className="content" style={{ gap: 14 }}>
          <TopBar title="Exercise Details" backHref="/exercises" />
          <p className="t-sub">Loading exercise...</p>
        </div>
      </section>
    );
  }

  if (error || !exercise) {
    return (
      <section className="screen">
        <div className="content" style={{ gap: 14 }}>
          <TopBar title="Exercise Details" backHref="/exercises" />
          <div className="glass-card glass-card--danger">
            <p className="row__title">Exercise not found</p>
            <p className="t-sub">{error ?? "Could not find this exercise in the catalogue."}</p>
          </div>
        </div>
      </section>
    );
  }

  const steps = parseInstructions(exercise.instructions);
  const durationMin = Math.max(1, Math.round((exercise.duration_sec ?? 120) / 60));
  const completedLog = recommendation?.exercise_logs.find((l) => l.is_completed);
  const playHref = recommendation
    ? `/exercises/${exercise.exercise_id}/play?recommendationId=${recommendation.recommendation_id}`
    : `/exercises/${exercise.exercise_id}/play`;

  return (
    <section className="screen">
      <div className="content" style={{ gap: 14 }}>
        <TopBar title="Exercise Details" backHref="/exercises" />

        <h1 className="t-h26 w-full">{exercise.title}</h1>

        <div className="pill-row">
          <span className="pill pill--peach">{durationMin} min</span>
          <span className="pill pill--glass">
            {exercise.difficulty_level ?? "BEGINNER"}
          </span>
          {exercise.target_area && (
            <span className="pill pill--glass">{exercise.target_area}</span>
          )}
          {completedLog && (
            <span className="pill pill--green">Completed ✓</span>
          )}
        </div>

        {completedLog && (
          <div className="glass-card" style={{ gap: 6 }}>
            <p className="t-caps">COMPLETED</p>
            <p className="row__sub">
              Completed{" "}
              {completedLog.completed_at
                ? new Date(completedLog.completed_at).toLocaleString()
                : "previously"}
              . You can repeat this guided exercise anytime.
            </p>
          </div>
        )}

        <ExerciseIllustration exercise={exercise} />

        {(recommendation?.reason_pattern || exercise.description) && (
          <div className="glass-card" style={{ gap: 6 }}>
            <p className="t-caps">
              {recommendation?.reason_pattern
                ? "WHY THIS WAS RECOMMENDED"
                : "ABOUT THIS EXERCISE"}
            </p>
            <p className="row__sub">
              {recommendation?.reason_pattern ?? exercise.description}
            </p>
          </div>
        )}

        {(exercise.safety_note || safetyNotice) && (
          <div className="glass-card glass-card--warn" style={{ gap: 6 }}>
            <p className="t-caps">SAFETY NOTE</p>
            <p className="row__sub">{exercise.safety_note ?? safetyNotice}</p>
          </div>
        )}

        <div className="glass-card" style={{ gap: 10 }}>
          <p className="t-caps">STEP-BY-STEP INSTRUCTIONS</p>
          {steps.map((text, idx) => (
            <div className="row row--top" key={idx}>
              <div className="step-num step-num--28">{idx + 1}</div>
              <p className="row__sub" style={{ flex: 1 }}>
                {text}
              </p>
            </div>
          ))}
        </div>

        {restricted ? (
          <div className="glass-card glass-card--warn" style={{ gap: 8 }}>
            <p className="row__title">Guided Exercises Paused</p>
            <p className="row__sub">
              Exercise recommendations and guided completion logging are currently
              paused in your Profile Settings.
            </p>
            <Link href="/settings/profile" className="app-btn app-btn--secondary app-btn--48">
              Open Profile Settings
            </Link>
          </div>
        ) : (
          <Link href={playHref} className="app-btn app-btn--primary">
            Start Guided Timer
          </Link>
        )}
      </div>
    </section>
  );
}
