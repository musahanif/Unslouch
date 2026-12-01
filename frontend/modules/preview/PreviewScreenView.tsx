"use client";

import Link from "next/link";
import { TopBar } from "@/components/shell/TopBar";
import { useAuth } from "@/providers/AuthProvider";

const PREVIEWS: Record<
  string,
  {
    title: string;
    heading: string;
    body: string;
    bullets: string[];
    backHref: string;
  }
> = {
  "unslouch-plus": {
    title: "Unslouch Plus",
    heading: "Advanced Analytics & Coaching",
    body: "Subscription plans and adaptive clinician coaching workflows are planned for a future release.",
    bullets: [
      "Clinician-reviewed scoliosis posture progressions",
      "Multi-month posture variability trends",
      "Priority cloud telemetry archival",
    ],
    backHref: "/settings",
  },
  "share-physio": {
    title: "Share with Physiotherapist",
    heading: "Clinical PDF & Secure Link Export",
    body: "One-tap physiotherapist PDF exports and expiring clinician read-only links are not wired to the backend yet.",
    bullets: [
      "Include session posture % and window timelines",
      "Attach exercise adherence summaries",
      "HIPAA/privacy-aligned revocable share links",
    ],
    backHref: "/dashboard",
  },
  reminders: {
    title: "Reminders & Language",
    heading: "Scheduled Practice Nudges",
    body: "Push/email exercise reminder schedules and multi-language packs are preview placeholders for Milestone 6.",
    bullets: [
      "Daily reminder windows aligned with study/work hours",
      "Weekend vs weekday schedules",
      "Localization support",
    ],
    backHref: "/settings",
  },
  "movement-break": {
    title: "Movement Break",
    heading: "Extended Sitting Nudge",
    body: "Proactive standing/stretching break notifications during long desktop sessions will connect here.",
    bullets: [
      "Quick 2-minute upper-back decompression",
      "10-minute snooze timer",
      "Direct launch into recommended exercises",
    ],
    backHref: "/home",
  },
  "device-alerts": {
    title: "Device Alerts",
    heading: "Offline Sync & Battery Monitor",
    body: "Detailed LittleFS queue inspection and low-battery warning banners will surface live firmware diagnostics here.",
    bullets: [
      "Unsynced LittleFS batch queue indicator",
      "Low battery threshold alerts",
      "One-tap BLE Wi-Fi recovery",
    ],
    backHref: "/home",
  },
  "device-unpaired": {
    title: "Device Unpaired",
    heading: "Transfer or Remove Ownership",
    body: "Self-service device unpairing and factory reset transfer endpoints are planned for future release.",
    bullets: [
      "Preserve historical session & ML analyses",
      "Revoke active device credentials safely",
      "Re-claim with new setup code",
    ],
    backHref: "/settings/device",
  },
};

export function PreviewScreenView({ slug }: { slug: string }) {
  const { toast } = useAuth();
  const item = PREVIEWS[slug] ?? {
    title: "Demo Preview",
    heading: "Feature Coming Soon",
    body: "This screen from UIPlan is preserved as a static preview until backend support is added.",
    bullets: ["UI layout previewed in 402px Unslouch phone shell"],
    backHref: "/home",
  };

  return (
    <section className="screen">
      <div className="content" style={{ gap: 16 }}>
        <TopBar title={item.title} backHref={item.backHref} />

        <div className="pill-row">
          <span className="pill pill--warn">Demo Preview · Coming Soon</span>
        </div>

        <h1 className="t-h26 w-full">{item.heading}</h1>
        <p className="t-sub w-full">{item.body}</p>

        <div className="glass-card" style={{ gap: 10 }}>
          <p className="t-caps">PLANNED CAPABILITIES</p>
          {item.bullets.map((b, i) => (
            <div className="row" key={i}>
              <div className="step-num step-num--28">{i + 1}</div>
              <p className="row__sub" style={{ flex: 1 }}>
                {b}
              </p>
            </div>
          ))}
        </div>

        <button
          type="button"
          className="app-btn app-btn--secondary"
          onClick={() => toast("Preview only — backend endpoint not yet implemented.")}
        >
          Preview Action
        </button>
        <Link href={item.backHref} className="app-btn app-btn--primary">
          Back
        </Link>
      </div>
    </section>
  );
}
