"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { requestPasswordReset } from "@/lib/api/auth-api";
import { useAuth } from "@/providers/AuthProvider";
import { AuthDecor } from "@/modules/auth/AuthDecor";

export function ForgotPassword() {
  const { toast } = useAuth();
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setInterval(() => {
      setCooldown((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldown]);

  const sendLink = async () => {
    const trimmed = email.trim().toLowerCase();
    if (!trimmed || !trimmed.includes("@")) {
      setError("Enter a valid email address.");
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      await requestPasswordReset(trimmed);
      setSent(true);
      setCooldown(45);
      toast("Reset link requested.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Request failed.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void sendLink();
  };

  if (sent) {
    return (
      <section className="screen">
        <AuthDecor />
        <div className="flow-col flow-col--center" style={{ top: 140 }}>
          <div className="badge">
            <img src="/assets/icon-mail.svg" width={44} height={44} alt="" />
          </div>
          <div className="spacer" style={{ height: 8 }} />
          <h1 className="h-display center">Check Your Email</h1>
          <p className="body-text center">
            If an account exists for <strong>{email}</strong>, we sent a
            password reset link.
          </p>
          <div className="spacer" style={{ height: 12 }} />
          <Link href="/reset-password" className="btn btn--primary">
            I Have a Reset Token
          </Link>
          <p className="small-text center" style={{ marginTop: 6 }}>
            Didn&apos;t receive it?{" "}
            <button
              type="button"
              className="inline-link"
              disabled={cooldown > 0 || submitting}
              onClick={sendLink}>
              {cooldown > 0
                ? `Resend in 0:${String(cooldown).padStart(2, "0")}`
                : "Resend now"}
            </button>
          </p>
          <Link href="/login" className="back-link" style={{ marginTop: 8 }}>
            <img
              src="/assets/icon-arrow-left.svg"
              width={20}
              height={20}
              alt=""
            />{" "}
            Back to Sign In
          </Link>
        </div>
      </section>
    );
  }

  return (
    <section className="screen">
      <AuthDecor />
      <form className="flow-col" onSubmit={handleSubmit} noValidate>
        <Link href="/login" className="back-link">
          <img
            src="/assets/icon-arrow-left.svg"
            width={20}
            height={20}
            alt=""
          />{" "}
          Back to Sign In
        </Link>
        <div className="spacer" style={{ height: 22 }} />
        <h1 className="h-display">Forgot Password</h1>
        <p className="body-text">
          Enter the email linked to your Unslouch account and we&apos;ll send
          you a link to reset your password.
        </p>
        <div className="spacer" style={{ height: 8 }} />
        <input
          className="input"
          type="email"
          placeholder="Email"
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        {error && <p className="field-error">{error}</p>}
        <div className="spacer" style={{ height: 6 }} />
        <button
          type="submit"
          className="btn btn--primary"
          disabled={submitting}>
          {submitting ? "Sending..." : "Send Reset Link"}
        </button>
        <p className="small-text center w-full" style={{ marginTop: 6 }}>
          Remembered your password?{" "}
          <Link href="/login" className="inline-link">
            Sign In
          </Link>
        </p>
      </form>
    </section>
  );
}
