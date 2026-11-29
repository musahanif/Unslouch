"use client";

import { Register } from "@/modules/auth";
import { RedirectIfAuthenticated } from "@/providers/AuthProvider";

export default function RegisterPage() {
  return (
    <RedirectIfAuthenticated>
      <Register />
    </RedirectIfAuthenticated>
  );
}
