"use client";

import Link from "next/link";
import { AuthDecor } from "@/modules/auth/AuthDecor";

export function AllSet() {
  return (
    <section className="screen">
      <AuthDecor />
      <div className="flow-col flow-col--center" style={{ top: 180 }}>
        <div className="badge">
          <img src="/assets/icon-check.svg" width={44} height={44} alt="" />
        </div>
        <div className="spacer" style={{ height: 8 }} />
        <p className="eyebrow">STEP 2 OF 2</p>
        <h1 className="h-display center">You&apos;re All Set!</h1>
        <p className="body-text center">
          Your account is ready. Next, pair your Unslouch Band and calibrate it
          to your natural upright posture so alerts stay accurate.
        </p>
        <div className="spacer" style={{ height: 14 }} />
        <Link href="/pairing" className="btn btn--primary">
          Pair My Device
        </Link>
        <Link href="/home" className="inline-link inline-link--block">
          I&apos;ll do this later
        </Link>
      </div>
    </section>
  );
}
