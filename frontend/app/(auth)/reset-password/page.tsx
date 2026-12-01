"use client";

import { Suspense } from "react";
import { ResetPassword } from "@/modules/auth";

export default function ResetPasswordPage() {
  return (
    <Suspense fallback={<section className="screen" />}>
      <ResetPassword />
    </Suspense>
  );
}
