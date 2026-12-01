"use client";

import Link from "next/link";
import { useAuth } from "@/providers/AuthProvider";

export function PairingFailed() {
  const { toast } = useAuth();

  return (
    <section className="screen">
      <div className="content content--center" style={{ top: 76, gap: 16 }}>
        <div
          className="icon-badge icon-badge--xl"
          style={{ background: "rgba(255, 122, 107, 0.22)" }}
        >
          <img src="/assets/icon-warning-44.svg" width={44} height={44} alt="" />
        </div>
        <h1 className="t-h28 center w-full">Couldn&apos;t Connect</h1>
        <p className="t-sub center w-full">
          We couldn&apos;t complete pairing or Bluetooth Wi-Fi setup. Try these
          quick fixes:
        </p>

        <div className="glass-card">
          <div className="row">
            <div className="icon-badge icon-badge--peach icon-badge--36">
              <img src="/assets/fix-battery.svg" width={18} height={18} alt="" />
            </div>
            <div className="row__text">
              <p className="row__title">Power your band</p>
              <p className="row__sub">Plug it into USB-C and verify LED/Serial activity</p>
            </div>
          </div>
          <div className="row">
            <div className="icon-badge icon-badge--peach icon-badge--36">
              <img src="/assets/fix-bluetooth.svg" width={18} height={18} alt="" />
            </div>
            <div className="row__text">
              <p className="row__title">Enter BLE provisioning mode</p>
              <p className="row__sub">Hold BOOT for 3s if Wi-Fi changed</p>
            </div>
          </div>
          <div className="row">
            <div className="icon-badge icon-badge--peach icon-badge--36">
              <img src="/assets/fix-browser.svg" width={18} height={18} alt="" />
            </div>
            <div className="row__text">
              <p className="row__title">Use Chrome or Edge on 2.4 GHz Wi-Fi</p>
              <p className="row__sub">ESP32 requires 2.4 GHz Wi-Fi (not 5 GHz-only)</p>
            </div>
          </div>
          <div className="row">
            <div className="icon-badge icon-badge--peach icon-badge--36">
              <img src="/assets/fix-refresh.svg" width={18} height={18} alt="" />
            </div>
            <div className="row__text">
              <p className="row__title">Move closer</p>
              <p className="row__sub">Keep the band within 1 metre during BLE setup</p>
            </div>
          </div>
        </div>

        <Link href="/pairing" className="app-btn app-btn--primary">
          Try Again
        </Link>
        <button
          type="button"
          className="app-btn app-btn--secondary"
          onClick={() => toast("Double-check serial number and 2.4 GHz Wi-Fi credentials.")}
        >
          Troubleshooting Tips
        </button>
      </div>
    </section>
  );
}
