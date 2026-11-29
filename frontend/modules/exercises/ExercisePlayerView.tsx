"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  listExercises,
  logCatalogueExercise,
  logExerciseRecommendation,
} from "@/lib/api/exercise-api";
import { parseInstructions } from "@/modules/exercises/ExerciseDetailView";
import { ProgressRing } from "@/components/shell/ProgressRing";
import { TopBar } from "@/components/shell/TopBar";
import { ExerciseIllustration } from "@/components/exercises/ExerciseIllustration";
import { useAuth } from "@/providers/AuthProvider";
import type { Exercise } from "@/types/api";

function fmtTimer(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

type PlayerTimerState = {
  stepIdx: number;
  remainingSec: number;
  totalPerformedSec: number;
  guideFinished: boolean;
};

export function ExercisePlayerView({ exerciseId }: { exerciseId: string }) {
  const searchParams = useSearchParams();
  const recommendationId = searchParams.get("recommendationId");
  const { toast } = useAuth();

  const [exercise, setExercise] = useState<Exercise | null>(null);
  const [steps, setSteps] = useState<string[]>([]);
  const [stepTotalSec, setStepTotalSec] = useState(30);
  const [paused, setPaused] = useState(false);
  const [player, setPlayer] = useState<PlayerTimerState>({
    stepIdx: 0,
    remainingSec: 30,
    totalPerformedSec: 0,
    guideFinished: false,
  });

  const [completed, setCompleted] = useState(false);
  const [logging, setLogging] = useState(false);
  const [logError, setLogError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    void listExercises()
      .then((res) => {
        if (!active) return;
        const found =
          res.exercises.find(
            (e) => e.exercise_id === exerciseId || e.code === exerciseId,
          ) ?? null;
        if (found) {
          setExercise(found);
          const parsed = parseInstructions(found.instructions);
          setSteps(parsed);
          const perStep = Math.max(
            15,
            Math.round((found.duration_sec ?? 90) / Math.max(1, parsed.length)),
          );
          setStepTotalSec(perStep);
          setPlayer({
            stepIdx: 0,
            remainingSec: perStep,
            totalPerformedSec: 0,
            guideFinished: false,
          });
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [exerciseId]);

  useEffect(() => {
    if (
      loading ||
      !exercise ||
      paused ||
      player.guideFinished ||
      completed ||
      steps.length === 0
    ) {
      return;
    }

    const timer = window.setInterval(() => {
      setPlayer((prev) => {
        if (prev.guideFinished) return prev;
        const nextTotal = prev.totalPerformedSec + 1;

        if (prev.remainingSec <= 1) {
          if (prev.stepIdx + 1 >= steps.length) {
            return {
              stepIdx: steps.length - 1,
              remainingSec: 0,
              totalPerformedSec: nextTotal,
              guideFinished: true,
            };
          }
          return {
            stepIdx: Math.min(steps.length - 1, prev.stepIdx + 1),
            remainingSec: stepTotalSec,
            totalPerformedSec: nextTotal,
            guideFinished: false,
          };
        }

        return {
          ...prev,
          remainingSec: prev.remainingSec - 1,
          totalPerformedSec: nextTotal,
        };
      });
    }, 1000);

    return () => window.clearInterval(timer);
  }, [
    loading,
    exercise,
    paused,
    player.guideFinished,
    completed,
    steps.length,
    stepTotalSec,
  ]);

  const handleTapComplete = async () => {
    if (!exercise) return;
    setLogError(null);
    setLogging(true);
    const durationSec = Math.max(
      1,
      player.totalPerformedSec || exercise.duration_sec || 60,
    );

    try {
      if (recommendationId) {
        await logExerciseRecommendation(recommendationId, {
          durationPerformedSec: durationSec,
          isCompleted: true,
        });
      } else {
        await logCatalogueExercise(exercise.exercise_id, {
          durationPerformedSec: durationSec,
          isCompleted: true,
        });
      }
      setCompleted(true);
      toast("Exercise completion saved to your recovery log.");
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : "Could not log exercise completion.";
      setLogError(msg);
      toast(msg);
    } finally {
      setLogging(false);
    }
  };

  if (loading) {
    return (
      <section className="screen">
        <div className="content" style={{ gap: 14 }}>
          <TopBar title="Guided Player" backHref="/exercises" />
          <p className="t-sub">Preparing routine...</p>
        </div>
      </section>
    );
  }

  if (!exercise) {
    return (
      <section className="screen">
        <div className="content" style={{ gap: 14 }}>
          <TopBar title="Guided Player" backHref="/exercises" />
          <div className="glass-card glass-card--danger">
            <p className="row__title">Exercise not found</p>
          </div>
        </div>
      </section>
    );
  }

  if (completed) {
    return (
      <section className="screen">
        <div className="content content--center" style={{ top: 88, gap: 16 }}>
          <div className="icon-badge icon-badge--xl icon-badge--green">
            <img src="/assets/icon-check.svg" width={44} height={44} alt="" />
          </div>
          <h1 className="t-h28 center w-full">Well Done!</h1>
          <p className="t-sub center w-full">
            {exercise.title} completed in{" "}
            {fmtTimer(Math.max(1, player.totalPerformedSec))}.
          </p>

          <div className="glass-card" style={{ gap: 8 }}>
            <p className="t-caps">COMPLETION SAVED</p>
            <p className="row__sub">
              Logged to your Exercise History and added to today&apos;s daily
              exercise target.
            </p>
          </div>

          <Link href="/exercises" className="app-btn app-btn--primary">
            Back to Exercises
          </Link>
          <Link href="/dashboard" className="app-btn app-btn--secondary">
            View Insights &amp; Target
          </Link>
        </div>
      </section>
    );
  }

  const safeStepIdx = Math.min(player.stepIdx, Math.max(0, steps.length - 1));
  const pct = player.guideFinished
    ? 100
    : Math.round((player.remainingSec / Math.max(1, stepTotalSec)) * 100);

  return (
    <section className="screen">
      <div className="content" style={{ gap: 14 }}>
        <TopBar
          title={exercise.title}
          backHref={`/exercises/${exercise.exercise_id}`}
        />

        <div className="step-progress">
          {steps.map((_, i) => (
            <span
              key={i}
              className={
                player.guideFinished || i <= safeStepIdx ? "is-done" : undefined
              }
            />
          ))}
        </div>

        <p className="t-caps">
          {player.guideFinished
            ? "ALL STEPS COMPLETE"
            : `STEP ${safeStepIdx + 1} OF ${steps.length}`}
        </p>

        <div className="center-row">
          <ProgressRing
            size={172}
            pct={pct}
            color={player.guideFinished ? "var(--green)" : "var(--peach)"}
          >
            <span className="t-num48">
              {player.guideFinished ? "0:00" : fmtTimer(player.remainingSec)}
            </span>
            <span className="t-hint" style={{ color: "var(--peach)" }}>
              {player.guideFinished
                ? "Timer finished!"
                : paused
                  ? "Paused"
                  : "Move slowly"}
            </span>
          </ProgressRing>
        </div>

        <ExerciseIllustration exercise={exercise} compact />

        <div className="glass-card" style={{ gap: 8 }}>
          <p className="t-caps">
            {player.guideFinished ? "READY TO COMPLETE" : "GUIDED INSTRUCTION"}
          </p>
          <p className="row__title" style={{ fontWeight: 500, lineHeight: 1.5 }}>
            {player.guideFinished
              ? "Great work finishing every guided step. Tap Complete below to save your progress."
              : steps[safeStepIdx]}
          </p>
        </div>

        {logError && <p className="field-error">{logError}</p>}

        {player.guideFinished ? (
          <button
            type="button"
            className="app-btn app-btn--primary"
            disabled={logging}
            onClick={() => void handleTapComplete()}
          >
            {logging ? "Saving..." : "Complete"}
          </button>
        ) : (
          <div className="btn-row">
            <button
              type="button"
              className="app-btn app-btn--secondary app-btn--48"
              disabled={safeStepIdx === 0}
              onClick={() =>
                setPlayer((prev) => ({
                  ...prev,
                  stepIdx: Math.max(0, prev.stepIdx - 1),
                  remainingSec: stepTotalSec,
                }))
              }
            >
              Previous
            </button>
            <button
              type="button"
              className="app-btn app-btn--secondary app-btn--48"
              onClick={() => setPaused((p) => !p)}
            >
              {paused ? "Resume" : "Pause"}
            </button>
            <button
              type="button"
              className="app-btn app-btn--primary app-btn--48"
              onClick={() =>
                setPlayer((prev) => {
                  if (prev.stepIdx + 1 >= steps.length) {
                    return {
                      ...prev,
                      stepIdx: Math.max(0, steps.length - 1),
                      remainingSec: 0,
                      guideFinished: true,
                    };
                  }
                  return {
                    ...prev,
                    stepIdx: prev.stepIdx + 1,
                    remainingSec: stepTotalSec,
                  };
                })
              }
            >
              {safeStepIdx + 1 >= steps.length ? "Finish Guide" : "Next"}
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
