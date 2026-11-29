"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { loginUser } from "@/lib/api/auth-api";
import { ApiError } from "@/lib/api/client";
import { useAuth } from "@/providers/AuthProvider";
import { AuthDecor } from "@/modules/auth/AuthDecor";

export function Login() {
  const router = useRouter();
  const { setUser, toast } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [needsVerify, setNeedsVerify] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNeedsVerify(false);

    const trimmedEmail = email.trim().toLowerCase();
    if (!trimmedEmail || !trimmedEmail.includes("@")) {
      setError("Enter a valid email address.");
      return;
    }
    if (!password) {
      setError("Enter your password.");
      return;
    }

    setSubmitting(true);
    try {
      const { user } = await loginUser(trimmedEmail, password);
      setUser(user);
      toast(`Welcome back, ${user.name}`);
      router.replace("/home");
    } catch (err) {
      if (err instanceof ApiError && err.status === 403) {
        setNeedsVerify(true);
      }
      setError(err instanceof Error ? err.message : "Could not sign in.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="screen">
      <AuthDecor />
      <form className="auth-col" onSubmit={handleSubmit} noValidate>
        <Link href="/" className="back-link">
          <img src="/assets/icon-arrow-left.svg" width={20} height={20} alt="" />{" "}
          Welcome
        </Link>
        <div className="spacer" style={{ height: 24 }} />
        <h1 className="h-display">Sign In</h1>
        <p className="body-text" style={{ marginTop: 6 }}>
          Welcome back to your posture companion.
        </p>

        <div className="field-stack" style={{ marginTop: 28 }}>
          <input
            className="input"
            type="email"
            placeholder="Email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <input
            className="input"
            type="password"
            placeholder="Password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </div>

        <Link href="/forgot-password" className="forgot-link">
          Forgot password?
        </Link>

        {error && (
          <p className="field-error" style={{ marginTop: 12 }}>
            {error}
          </p>
        )}

        {needsVerify && (
          <div style={{ marginTop: 8, width: "100%" }}>
            <Link
              href={`/verify-email?email=${encodeURIComponent(email.trim().toLowerCase())}`}
              className="inline-link"
            >
              Verify your email with 6-digit OTP →
            </Link>
          </div>
        )}

        <button
          type="submit"
          className="btn btn--primary"
          style={{ marginTop: 22 }}
          disabled={submitting}
        >
          {submitting ? "Signing In..." : "Sign In"}
        </button>

        <p className="small-text center w-full" style={{ marginTop: 22 }}>
          New to Unslouch?{" "}
          <Link href="/register" className="inline-link">
            Create Account
          </Link>
        </p>
      </form>
    </section>
  );
}
