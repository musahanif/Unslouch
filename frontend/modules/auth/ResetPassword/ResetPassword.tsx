"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { resetPassword } from "@/lib/api/auth-api";
import { useAuth } from "@/providers/AuthProvider";
import { AuthDecor } from "@/modules/auth/AuthDecor";

export function ResetPassword() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { toast } = useAuth();

  const [token, setToken] = useState(searchParams.get("token") ?? "");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const hasMinLen = password.length >= 8;
  const hasNumber = /\d/.test(password);
  const hasUpper = /[A-Z]/.test(password);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmedToken = token.trim();
    if (trimmedToken.length < 32) {
      setError("Paste the full reset token from your email link.");
      return;
    }
    if (!hasMinLen) {
      setError("Password must contain at least 8 characters.");
      return;
    }
    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }

    setSubmitting(true);
    try {
      await resetPassword(trimmedToken, password);
      toast("Password updated. Sign in with your new password.");
      router.replace("/login");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not reset password.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="screen">
      <AuthDecor />
      <form className="flow-col" onSubmit={handleSubmit} noValidate>
        <Link href="/login" className="back-link">
          <img src="/assets/icon-arrow-left.svg" width={20} height={20} alt="" />{" "}
          Back to Sign In
        </Link>
        <div className="spacer" style={{ height: 18 }} />
        <h1 className="h-display">Set New Password</h1>
        <p className="body-text">
          Create a new password you haven&apos;t used before.
        </p>

        <div className="field-stack" style={{ marginTop: 8 }}>
          {!searchParams.get("token") && (
            <input
              className="input"
              type="text"
              placeholder="Reset token from email"
              value={token}
              onChange={(e) => setToken(e.target.value)}
            />
          )}
          <input
            className="input"
            type="password"
            placeholder="New Password"
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <input
            className="input"
            type="password"
            placeholder="Confirm New Password"
            autoComplete="new-password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
          />
        </div>

        <ul className="requirements">
          <li className={hasMinLen ? "is-met" : undefined}>
            <img
              src={hasMinLen ? "/assets/icon-check-16.svg" : "/assets/icon-circle.svg"}
              width={16}
              height={16}
              alt=""
            />
            At least 8 characters
          </li>
          <li className={hasNumber ? "is-met" : undefined}>
            <img
              src={hasNumber ? "/assets/icon-check-16.svg" : "/assets/icon-circle.svg"}
              width={16}
              height={16}
              alt=""
            />
            Contains a number
          </li>
          <li className={hasUpper ? "is-met" : undefined}>
            <img
              src={hasUpper ? "/assets/icon-check-16.svg" : "/assets/icon-circle.svg"}
              width={16}
              height={16}
              alt=""
            />
            Contains an uppercase letter
          </li>
        </ul>

        {error && <p className="field-error">{error}</p>}

        <button
          type="submit"
          className="btn btn--primary"
          style={{ marginTop: 12 }}
          disabled={submitting}
        >
          {submitting ? "Updating..." : "Update Password"}
        </button>
      </form>
    </section>
  );
}
