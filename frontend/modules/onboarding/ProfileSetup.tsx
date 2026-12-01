"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { updateCurrentUser } from "@/lib/api/auth-api";
import { useAuth } from "@/providers/AuthProvider";
import { AuthDecor } from "@/modules/auth/AuthDecor";
import type { ScoliosisType } from "@/types/api";

const SCOLIOSIS_OPTIONS: Array<{ value: ScoliosisType | null; label: string }> = [
  { value: "THORACIC", label: "Thoracic" },
  { value: "LUMBAR", label: "Lumbar" },
  { value: "S_CURVE", label: "S-Curve" },
  { value: null, label: "Not specified" },
];

const GOAL_OPTIONS = [10, 15, 20, 30];
const ALERT_DELAY_OPTIONS = [15, 30, 60];

export function ProfileSetup() {
  const router = useRouter();
  const { user, setUser, toast } = useAuth();

  const [fullName, setFullName] = useState(user?.name ?? "");
  const [scoliosisType, setScoliosisType] = useState<ScoliosisType | null>(
    user?.scoliosis_type ?? "THORACIC",
  );
  const [goalMin, setGoalMin] = useState<number>(
    user?.target_daily_exercise_min ?? 15,
  );
  const [alertSec, setAlertSec] = useState<number>(
    user?.posture_alert_threshold_sec ?? 30,
  );
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmedName = fullName.trim();
    if (trimmedName.length < 2) {
      setError("Full name must contain at least 2 characters.");
      return;
    }

    setSubmitting(true);
    try {
      const updated = await updateCurrentUser({
        name: trimmedName,
        scoliosis_type: scoliosisType,
        target_daily_exercise_min: goalMin,
        posture_alert_threshold_sec: alertSec,
      });
      setUser(updated.user);
      toast("Profile preferences saved.");
      router.push("/all-set");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save profile.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="screen">
      <AuthDecor />
      <form className="flow-col" onSubmit={handleSubmit} noValidate>
        <p className="eyebrow">STEP 1 OF 2</p>
        <h1 className="h-display">Set Up Your Profile</h1>
        <p className="body-text">
          This helps Unslouch personalize your posture alerts and exercise plan.
        </p>

        <input
          className="input"
          type="text"
          placeholder="Full Name"
          autoComplete="name"
          value={fullName}
          onChange={(e) => setFullName(e.target.value)}
        />

        <fieldset className="option-group" style={{ marginTop: 4 }}>
          <legend>Scoliosis type</legend>
          <div className="chips">
            {SCOLIOSIS_OPTIONS.map((opt) => (
              <button
                key={opt.label}
                type="button"
                className={`chip${scoliosisType === opt.value ? " is-selected" : ""}`}
                onClick={() => setScoliosisType(opt.value)}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </fieldset>

        <fieldset className="option-group">
          <legend>Daily exercise goal</legend>
          <div className="chips">
            {GOAL_OPTIONS.map((mins) => (
              <button
                key={mins}
                type="button"
                className={`chip${goalMin === mins ? " is-selected" : ""}`}
                onClick={() => setGoalMin(mins)}
              >
                {mins} min
              </button>
            ))}
          </div>
        </fieldset>

        <fieldset className="option-group">
          <legend>Alert me after slouching for</legend>
          <div className="chips">
            {ALERT_DELAY_OPTIONS.map((sec) => (
              <button
                key={sec}
                type="button"
                className={`chip${alertSec === sec ? " is-selected" : ""}`}
                onClick={() => setAlertSec(sec)}
              >
                {sec} sec
              </button>
            ))}
          </div>
        </fieldset>

        {error && <p className="field-error">{error}</p>}

        <button
          type="submit"
          className="btn btn--primary"
          style={{ marginTop: 6 }}
          disabled={submitting}
        >
          {submitting ? "Saving..." : "Continue"}
        </button>
        <p className="hint center">You can change these anytime in Profile.</p>
      </form>
    </section>
  );
}
