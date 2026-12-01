"use client";

import { Landing } from "@/modules/auth";
import { RedirectIfAuthenticated } from "@/providers/AuthProvider";

export default function WelcomePage() {
  return (
    <RedirectIfAuthenticated>
      <Landing />
    </RedirectIfAuthenticated>
  );
}
