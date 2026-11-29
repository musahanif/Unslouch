"use client";

import { useAuth } from "@/providers/AuthProvider";

export function PhoneShell({ children }: { children: React.ReactNode }) {
  const { toastMessage } = useAuth();

  return (
    <main className="phone">
      {children}
      <div
        className={`toast${toastMessage ? " is-visible" : ""}`}
        role="status"
        aria-live="polite"
      >
        {toastMessage}
      </div>
    </main>
  );
}
