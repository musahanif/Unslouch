"use client";

import { useState } from "react";
import type { Exercise } from "@/types/api";

export function ExerciseIllustration({
  exercise,
  compact = false,
}: {
  exercise: Exercise;
  compact?: boolean;
}) {
  const [imgFailed, setImgFailed] = useState(false);

  const area = (exercise.target_area ?? "").toLowerCase();
  const code = (exercise.code ?? "").toLowerCase();

  let badgeLabel = "Posture Alignment";
  let cue =
    "Keep spine stacked over hips, chin gently tucked, shoulders relaxed.";
  let highlight = "upper_back";

  if (area.includes("neck") || code.includes("neck")) {
    badgeLabel = "Cervical Alignment";
    cue = "Glide chin straight back and relax shoulders away from ears.";
    highlight = "neck";
  } else if (area.includes("breath") || code.includes("breath")) {
    badgeLabel = "Ribcage & Breathing";
    cue = "Expand ribs slowly in 360° while maintaining upright posture.";
    highlight = "ribs";
  } else if (
    area.includes("bend") ||
    area.includes("hip") ||
    code.includes("bend")
  ) {
    badgeLabel = "Hip-Hinge Awareness";
    cue =
      "Hinge from hips with a neutral spine instead of rounding upper back.";
    highlight = "hinge";
  }

  const showRealImage = Boolean(exercise.image_url && !imgFailed);

  return (
    <div
      className="glass-card"
      style={{
        gap: 10,
        padding: compact ? "12px 14px" : "16px 18px",
        alignItems: "center",
      }}
    >
      <div className="split-row">
        <span className="t-caps" style={{ width: "auto" }}>
          POSTURE GUIDE
        </span>
        <span className="pill pill--peach">{badgeLabel}</span>
      </div>

      {showRealImage ? (
        <div
          style={{
            width: "100%",
            height: compact ? 132 : 168,
            borderRadius: 16,
            overflow: "hidden",
            background: "var(--cream-soft)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <img
            src={exercise.image_url!}
            alt={`${exercise.title} posture guide`}
            onError={() => setImgFailed(true)}
            style={{
              width: "100%",
              height: "100%",
              objectFit: "contain",
            }}
          />
        </div>
      ) : (
        <svg
          width={compact ? 112 : 140}
          height={compact ? 92 : 112}
          viewBox="0 0 140 112"
          fill="none"
          aria-label={`${exercise.title} posture guide diagram`}
        >
          <rect x="8" y="6" width="124" height="100" rx="18" fill="#FFF6EE" />
          <line
            x1="70"
            y1="14"
            x2="70"
            y2="98"
            stroke="#45726D"
            strokeWidth="1.5"
            strokeDasharray="4 4"
          />
          <path
            d="M48 86C48 81.5817 51.5817 78 56 78H84C88.4183 78 92 81.5817 92 86V92H48V86Z"
            fill="#094A44"
            opacity="0.18"
          />
          {highlight === "hinge" ? (
            <path
              d="M70 84L82 50"
              stroke="#094A44"
              strokeWidth="6"
              strokeLinecap="round"
            />
          ) : (
            <path
              d="M70 84V44"
              stroke="#094A44"
              strokeWidth="6"
              strokeLinecap="round"
            />
          )}
          <path
            d={highlight === "hinge" ? "M66 52H98" : "M50 52H90"}
            stroke={
              highlight === "ribs" || highlight === "upper_back"
                ? "#10B981"
                : "#45726D"
            }
            strokeWidth="6"
            strokeLinecap="round"
          />
          <circle
            cx={highlight === "hinge" ? 74 : 70}
            cy={
              highlight === "neck"
                ? 34
                : highlight === "ribs"
                  ? 58
                  : highlight === "hinge"
                    ? 76
                    : 52
            }
            r="12"
            stroke="#F9A64A"
            strokeWidth="2.5"
            fill="#FFDBBD"
            fillOpacity="0.45"
          />
          <circle
            cx={highlight === "hinge" ? 86 : 70}
            cy={highlight === "hinge" ? 36 : 30}
            r="10"
            fill="#094A44"
          />
        </svg>
      )}

      <p className="row__sub center" style={{ textAlign: "center" }}>
        {cue}
      </p>
    </div>
  );
}
