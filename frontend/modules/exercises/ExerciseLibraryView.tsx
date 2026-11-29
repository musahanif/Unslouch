"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { listExerciseLogs, listExercises } from "@/lib/api/exercise-api";
import { BottomNav } from "@/components/shell/BottomNav";
import { TopBar } from "@/components/shell/TopBar";
import type { Exercise } from "@/types/api";

const DIFFICULTIES = ["ALL", "BEGINNER", "INTERMEDIATE", "ADVANCED"] as const;

export function ExerciseLibraryView() {
  const [exercises, setExercises] = useState<Exercise[]>([]);
  const [completedIds, setCompletedIds] = useState<Set<string>>(new Set());
  const [safetyNotice, setSafetyNotice] = useState("");
  const [difficulty, setDifficulty] = useState<(typeof DIFFICULTIES)[number]>("ALL");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void Promise.all([listExercises(), listExerciseLogs(100)])
      .then(([res, logsRes]) => {
        if (!active) return;
        setExercises(res.exercises);
        setSafetyNotice(res.safetyNotice);
        setCompletedIds(new Set(logsRes.logs.map((l) => l.exercise_id)));
      })
      .catch((err) => {
        if (active) {
          setError(err instanceof Error ? err.message : "Could not load library.");
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const filtered = exercises.filter((ex) => {
    const matchDiff = difficulty === "ALL" || ex.difficulty_level === difficulty;
    const q = search.trim().toLowerCase();
    const matchSearch =
      !q ||
      ex.title.toLowerCase().includes(q) ||
      (ex.target_area ?? "").toLowerCase().includes(q) ||
      (ex.description ?? "").toLowerCase().includes(q);
    return matchDiff && matchSearch;
  });

  return (
    <section className="screen">
      <div className="content content--with-nav" style={{ gap: 14 }}>
        <TopBar title="Exercise Library" backHref="/exercises" />

        <input
          className="app-input"
          type="search"
          placeholder="Search exercises or target area..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />

        <div className="pill-row">
          {DIFFICULTIES.map((lvl) => (
            <button
              key={lvl}
              type="button"
              className={`app-chip${difficulty === lvl ? " is-selected" : ""}`}
              onClick={() => setDifficulty(lvl)}
            >
              {lvl === "ALL" ? "All" : lvl[0] + lvl.slice(1).toLowerCase()}
            </button>
          ))}
        </div>

        {safetyNotice && (
          <p className="t-hint">{safetyNotice}</p>
        )}

        {loading ? (
          <p className="t-sub">Loading catalogue...</p>
        ) : error ? (
          <div className="glass-card glass-card--danger">
            <p className="t-sub">{error}</p>
          </div>
        ) : filtered.length === 0 ? (
          <div className="empty-state">
            <p className="t-body-bold">No matching exercises</p>
            <p className="t-sub">Try clearing your search or difficulty filter.</p>
          </div>
        ) : (
          <div className="glass-card" style={{ gap: 10 }}>
            {filtered.map((ex, idx) => (
              <div key={ex.exercise_id} style={{ width: "100%" }}>
                {idx > 0 && <div className="divider" style={{ marginBottom: 10 }} />}
                <Link
                  href={`/exercises/${ex.exercise_id}`}
                  className="row row--top row--link"
                >
                  <span className="icon-badge icon-badge--peach icon-badge--36">
                    <img src="/assets/icon-dumbbell-18.svg" width={18} height={18} alt="" />
                  </span>
                  <span className="row__text">
                    <span className="row__title">{ex.title}</span>
                    <span className="row__sub">
                      {ex.duration_sec ? `${Math.max(1, Math.round(ex.duration_sec / 60))} min` : "2 min"} ·{" "}
                      {ex.target_area ?? "General"} · {ex.difficulty_level ?? "BEGINNER"}
                    </span>
                  </span>
                  {completedIds.has(ex.exercise_id) ? (
                    <span className="pill pill--green">Completed</span>
                  ) : (
                    <img src="/assets/icon-chevron.svg" width={20} height={20} alt="" />
                  )}
                </Link>
              </div>
            ))}
          </div>
        )}
      </div>
      <BottomNav active="exercises" />
    </section>
  );
}
