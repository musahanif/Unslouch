"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { registerUser } from "@/lib/api/auth-api";
import { useAuth } from "@/providers/AuthProvider";
import { AuthDecor } from "@/modules/auth/AuthDecor";

export function Register() {
  const router = useRouter();
  const { toast } = useAuth();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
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

    const trimmedName = name.trim();
    const trimmedEmail = email.trim().toLowerCase();

    if (trimmedName.length < 2) {
      setError("Name must contain at least 2 characters.");
      return;
    }
    if (!trimmedEmail || !trimmedEmail.includes("@")) {
      setError("Enter a valid email address.");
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
      await registerUser(trimmedName, trimmedEmail, password);
      toast("Verification code sent to your email.");
      router.push(`/verify-email?email=${encodeURIComponent(trimmedEmail)}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not register.");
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
        <div className="spacer" style={{ height: 18 }} />
        <h1 className="h-display">Create an Account</h1>
        <p className="body-text" style={{ marginTop: 6 }}>
          Join Unslouch to track your posture journey!
        </p>

        <div className="field-stack" style={{ marginTop: 22 }}>
          <input
            className="input"
            type="text"
            placeholder="Full Name"
            autoComplete="name"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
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
            placeholder="Password (min 8 chars)"
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <input
            className="input"
            type="password"
            placeholder="Re-enter Password"
            autoComplete="new-password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
          />
        </div>

        <ul className="requirements" style={{ marginTop: 14 }}>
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

        {error && (
          <p className="field-error" style={{ marginTop: 12 }}>
            {error}
          </p>
        )}

        <button
          type="submit"
          className="btn btn--primary"
          style={{ marginTop: 20 }}
          disabled={submitting}
        >
          {submitting ? "Creating Account..." : "Create Account"}
        </button>

        <p className="small-text center w-full" style={{ marginTop: 18 }}>
          Already have an account?{" "}
          <Link href="/login" className="inline-link">
            Sign In
          </Link>
        </p>
      </form>
    </section>
  );
}
