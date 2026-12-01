"use client";

import Link from "next/link";
import { useAuth } from "@/providers/AuthProvider";

export function BrowserUnsupported() {
  const { toast } = useAuth();

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(window.location.origin + "/pairing");
      toast("Pairing link copied — open it in Chrome or Edge.");
    } catch {
      toast("Copy failed — copy the address bar manually.");
    }
  };

  return (
    <section className="screen">
      <div className="content content--center" style={{ top: 76, gap: 16 }}>
        <div className="icon-badge icon-badge--xl icon-badge--peach">
          <img src="/assets/icon-browser-44.svg" width={44} height={44} alt="" />
        </div>
        <h1 className="t-h26 center w-full">Browser Not Supported</h1>
        <p className="t-sub center w-full">
          Sending Wi-Fi settings over Bluetooth uses Web Bluetooth, which this
          browser does not support. You can still claim your device via setup
          code and view posture insights here.
        </p>

        <div className="glass-card" style={{ gap: 12 }}>
          <p className="t-caps">WORKS FOR BLE SETUP</p>
          <div className="row">
            <div className="icon-badge icon-badge--32 icon-badge--green">
              <img src="/assets/icon-check-16.svg" width={16} height={16} alt="" />
            </div>
            <div className="row__text">
              <p className="row__title">Google Chrome</p>
              <p className="row__sub">Android, Windows, macOS, ChromeOS</p>
            </div>
          </div>
          <div className="row">
            <div className="icon-badge icon-badge--32 icon-badge--green">
              <img src="/assets/icon-check-16.svg" width={16} height={16} alt="" />
            </div>
            <div className="row__text">
              <p className="row__title">Microsoft Edge</p>
              <p className="row__sub">Windows, macOS</p>
            </div>
          </div>
          <div className="row">
            <div className="icon-badge icon-badge--32 icon-badge--danger">
              <img src="/assets/icon-x-16.svg" width={16} height={16} alt="" />
            </div>
            <div className="row__text">
              <p className="row__title">Safari &amp; iOS browsers</p>
              <p className="row__sub">No Web Bluetooth API — history & live sessions still work</p>
            </div>
          </div>
        </div>

        <button type="button" className="app-btn app-btn--primary" onClick={handleCopy}>
          Copy Link for Chrome
        </button>
        <Link href="/home" className="app-btn app-btn--secondary">
          Continue to Home
        </Link>
      </div>
    </section>
  );
}
