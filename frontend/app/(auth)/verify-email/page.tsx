"use client";

import { Suspense } from "react";
import { VerifyEmail } from "@/modules/auth";
import { RedirectIfAuthenticated } from "@/providers/AuthProvider";

export default function VerifyEmailPage() {
  return (
    <RedirectIfAuthenticated>
      <Suspense fallback={<section className="screen" />}>
        <VerifyEmail />
      </Suspense>
    </RedirectIfAuthenticated>
  );
}
