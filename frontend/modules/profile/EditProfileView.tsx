"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { updateCurrentUser } from "@/lib/api/auth-api";
import { TopBar } from "@/components/shell/TopBar";
import { useAuth } from "@/providers/AuthProvider";
import type { ScoliosisType } from "@/types/api";

const SCOLIOSIS_OPTIONS: Array<{ value: ScoliosisType | null; label: string }> = [
  { value: "THORACIC", label: "Thoracic" },
  { value: "LUMBAR", label: "Lumbar" },
  { value: "S_CURVE", label: "S-Curve" },
  { value: null, label: "Not specified" },
];

const GOALS = [10, 15, 20, 30, 45];

export function EditProfileView() {
  const router = useRouter();
  const { user, setUser, toast } = useAuth();

  const [name, setName] = useState(user?.name ?? "");
  const [scoliosisType, setScoliosisType] = useState<ScoliosisType | null>(
    user?.scoliosis_type ?? null,
  );
  const [goalMin, setGoalMin] = useState<number>(
    user?.target_daily_exercise_min ?? 15,
  );
  const [restricted, setRestricted] = useState<boolean>(
    user?.exercise_guidance_restricted ?? false,
  );
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    if (name.trim().length < 2) {
      setError("Name must contain at least 2 characters.");
      return;
    }

    setSaving(true);
    try {
      const updated = await updateCurrentUser({
        name: name.trim(),
        scoliosis_type: scoliosisType,
        target_daily_exercise_min: goalMin,
        exercise_guidance_restricted: restricted,
      });
      setUser(updated.user);
      toast("Profile updated.");
      router.push("/profile");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update profile.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="screen">
      <form className="content" style={{ gap: 14 }} onSubmit={handleSave} noValidate>
        <TopBar title="Edit Profile" backHref="/settings" />

        <div className="field">
          <label className="field__label" htmlFor="ep-name">
            Full Name
          </label>
          <input
            id="ep-name"
            className="app-input"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </div>

        <div className="field">
          <span className="field__label">Email (verified account)</span>
          <input className="app-input" value={user?.email ?? ""} disabled />
        </div>

        <div className="field">
          <span className="field__label">Scoliosis Type</span>
          <div className="chips">
            {SCOLIOSIS_OPTIONS.map((opt) => (
              <button
                key={opt.label}
                type="button"
                className={`app-chip${scoliosisType === opt.value ? " is-selected" : ""}`}
                onClick={() => setScoliosisType(opt.value)}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="field">
          <span className="field__label">Daily Exercise Goal</span>
          <div className="chips">
            {GOALS.map((m) => (
              <button
                key={m}
                type="button"
                className={`app-chip${goalMin === m ? " is-selected" : ""}`}
                onClick={() => setGoalMin(m)}
              >
                {m} min
              </button>
            ))}
          </div>
        </div>

        <div className="glass-card" style={{ gap: 8 }}>
          <div className="split-row">
            <div className="row__text">
              <p className="row__title">Pause Exercise Recommendations</p>
              <p className="row__sub">
                Enable if a clinician advised avoiding self-guided exercise prompts.
              </p>
            </div>
            <button
              type="button"
              className={`app-chip${restricted ? " is-selected" : ""}`}
              onClick={() => setRestricted((v) => !v)}
            >
              {restricted ? "Paused" : "Active"}
            </button>
          </div>
        </div>

        {error && <p className="field-error">{error}</p>}

        <button type="submit" className="app-btn app-btn--primary" disabled={saving}>
          {saving ? "Saving..." : "Save Changes"}
        </button>

        <button
          type="button"
          className="text-link w-full"
          style={{ color: "var(--danger)" }}
          onClick={() => toast("Account deletion is not available in this version.")}
        >
          Delete Account (Coming soon)
        </button>
      </form>
    </section>
  );
}
