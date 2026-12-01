"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { resendVerificationOtp, verifyEmailOtp } from "@/lib/api/auth-api";
import { useAuth } from "@/providers/AuthProvider";
import { AuthDecor } from "@/modules/auth/AuthDecor";

export function VerifyEmail() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { setUser, toast } = useAuth();

  const [email, setEmail] = useState(searchParams.get("email") ?? "");
  const [otp, setOtp] = useState("");
  const [cooldown, setCooldown] = useState(45);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [resending, setResending] = useState(false);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setInterval(() => {
      setCooldown((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldown]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmedEmail = email.trim().toLowerCase();
    const cleanedOtp = otp.trim();

    if (!trimmedEmail || !trimmedEmail.includes("@")) {
      setError("Enter the email address you registered with.");
      return;
    }
    if (!/^\d{6}$/.test(cleanedOtp)) {
      setError("Enter the 6-digit numeric verification code.");
      return;
    }

    setSubmitting(true);
    try {
      const { user } = await verifyEmailOtp(trimmedEmail, cleanedOtp);
      setUser(user);
      toast("Email verified! Let's personalize your profile.");
      if (!user.scoliosis_type && !user.target_daily_exercise_min) {
        router.replace("/onboarding");
      } else {
        router.replace("/home");
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not verify OTP code.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleResend = async () => {
    const trimmedEmail = email.trim().toLowerCase();
    if (!trimmedEmail || !trimmedEmail.includes("@")) {
      setError("Enter your email address first to resend the code.");
      return;
    }
    setResending(true);
    setError(null);
    try {
      await resendVerificationOtp(trimmedEmail);
      setCooldown(45);
      toast("If unverified, a fresh 6-digit code has been sent.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not resend code.");
    } finally {
      setResending(false);
    }
  };

  return (
    <section className="screen">
      <AuthDecor />
      <form className="flow-col flow-col--center" onSubmit={handleSubmit} noValidate>
        <div className="spacer" style={{ height: 24 }} />
        <div className="badge">
          <img src="/assets/icon-mail.svg" width={44} height={44} alt="" />
        </div>
        <div className="spacer" style={{ height: 6 }} />
        <h1 className="h-display center">Verify Your Email</h1>
        <p className="body-text center">
          Enter the 6-digit code sent to{" "}
          <strong>{email || "your inbox"}</strong> to activate your account.
        </p>

        <div className="field-stack" style={{ marginTop: 8 }}>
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
            type="text"
            inputMode="numeric"
            maxLength={6}
            placeholder="6-digit OTP code"
            value={otp}
            onChange={(e) => setOtp(e.target.value.replace(/\D/g, ""))}
          />
        </div>

        {error && <p className="field-error">{error}</p>}

        <button
          type="submit"
          className="btn btn--primary"
          style={{ marginTop: 8 }}
          disabled={submitting}
        >
          {submitting ? "Verifying..." : "Verify Email"}
        </button>

        <p className="small-text center" style={{ marginTop: 6 }}>
          Didn&apos;t receive it?{" "}
          <button
            type="button"
            className="inline-link"
            disabled={cooldown > 0 || resending}
            onClick={handleResend}
          >
            {cooldown > 0
              ? `Resend in 0:${String(cooldown).padStart(2, "0")}`
              : resending
                ? "Sending..."
                : "Resend code"}
          </button>
        </p>

        <Link href="/login" className="back-link" style={{ marginTop: 8 }}>
          <img src="/assets/icon-arrow-left.svg" width={20} height={20} alt="" />{" "}
          Back to Sign In
        </Link>
      </form>
    </section>
  );
}
