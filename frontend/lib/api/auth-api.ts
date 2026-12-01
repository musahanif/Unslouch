import { request } from "@/lib/api/client";
import type { ScoliosisType, User } from "@/types/api";

export type { ScoliosisType, User };

export type UpdateProfileInput = {
  name?: string;
  scoliosis_type?: ScoliosisType | null;
  target_daily_exercise_min?: number | null;
  posture_alert_threshold_sec?: number | null;
  exercise_guidance_restricted?: boolean;
};

export const loginUser = (email: string, password: string) =>
  request<{ user: User }>("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });

export const registerUser = (name: string, email: string, password: string) =>
  request<{ user: User; verificationRequired?: boolean }>("/api/auth/register", {
    method: "POST",
    body: JSON.stringify({ name, email, password }),
  });

export const verifyEmailOtp = (email: string, otp: string) =>
  request<{ user: User }>("/api/auth/email-verification/verify", {
    method: "POST",
    body: JSON.stringify({ email, otp }),
  });

export const resendVerificationOtp = (email: string) =>
  request<void>("/api/auth/email-verification/resend", {
    method: "POST",
    body: JSON.stringify({ email }),
  });

export const requestPasswordReset = (email: string) =>
  request<void>("/api/auth/password-reset/request", {
    method: "POST",
    body: JSON.stringify({ email }),
  });

export const resetPassword = (token: string, password: string) =>
  request<void>("/api/auth/password-reset", {
    method: "POST",
    body: JSON.stringify({ token, password }),
  });

export const getCurrentUser = () => request<{ user: User }>("/api/auth/me");

export const updateCurrentUser = (input: UpdateProfileInput) =>
  request<{ user: User }>("/api/auth/me", {
    method: "PATCH",
    body: JSON.stringify(input),
  });

export const logoutUser = () =>
  request<void>("/api/auth/logout", {
    method: "POST",
  });
