"use client";

import Link from "next/link";

export function Landing() {
  return (
    <section className="screen screen--welcome">
      <img
        className="welcome-ring"
        src="/assets/welcome-ring-outer.svg"
        width={356}
        height={356}
        alt=""
        style={{ left: -154, top: 150 }}
      />
      <img
        className="welcome-ring"
        src="/assets/welcome-ring-inner.svg"
        width={316}
        height={316}
        alt=""
        style={{ left: -134, top: 170 }}
      />
      <img
        className="welcome-ring"
        src="/assets/welcome-ring-outer.svg"
        width={356}
        height={356}
        alt=""
        style={{ left: 191, top: -100 }}
      />
      <img
        className="welcome-ring"
        src="/assets/welcome-ring-small.svg"
        width={291}
        height={291}
        alt=""
        style={{ left: 224, top: -68 }}
      />

      <div className="welcome-sheet">
        <h1 className="welcome-title">Welcome to Unslouch</h1>
        <p className="welcome-sub">Let&apos;s get started!</p>
        <div className="welcome-actions">
          <Link href="/register" className="btn btn--primary">
            Create Account
          </Link>
          <Link href="/login" className="link-btn">
            I already have an account
          </Link>
        </div>
      </div>
    </section>
  );
}
