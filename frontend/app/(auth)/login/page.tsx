"use client";

import { Login } from "@/modules/auth";
import { RedirectIfAuthenticated } from "@/providers/AuthProvider";

export default function LoginPage() {
  return (
    <RedirectIfAuthenticated>
      <Login />
    </RedirectIfAuthenticated>
  );
}
