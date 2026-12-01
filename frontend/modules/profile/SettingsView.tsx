"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth } from "@/providers/AuthProvider";
import { BottomNav } from "@/components/shell/BottomNav";
import { TopBar } from "@/components/shell/TopBar";

export function SettingsView() {
  const router = useRouter();
  const { user, logout, toast } = useAuth();

  const handleLogout = async () => {
    await logout();
    toast("Signed out.");
    router.replace("/login");
  };

  return (
    <section className="screen">
      <div className="content content--with-nav" style={{ gap: 14 }}>
        <TopBar title="Settings" backHref="/profile" />

        <p className="t-caps">ACCOUNT</p>
        <div className="glass-card" style={{ gap: 10 }}>
          <Link href="/settings/profile" className="row row--link">
            <span className="icon-badge icon-badge--peach icon-badge--36">
              <img src="/assets/icon-user-18.svg" width={18} height={18} alt="" />
            </span>
            <span className="row__text">
              <span className="row__title">Edit Profile</span>
              <span className="row__sub">Name, curve type, daily goal &amp; safety</span>
            </span>
            <img src="/assets/icon-chevron.svg" width={20} height={20} alt="" />
          </Link>
          <div className="divider" />
          <Link href="/preview/unslouch-plus" className="row row--link">
            <span className="icon-badge icon-badge--peach icon-badge--36">
              <img src="/assets/icon-crown-18.svg" width={18} height={18} alt="" />
            </span>
            <span className="row__text">
              <span className="row__title">Unslouch Plus</span>
              <span className="row__sub">Preview · Coming soon</span>
            </span>
            <img src="/assets/icon-chevron.svg" width={20} height={20} alt="" />
          </Link>
          <div className="divider" />
          <Link href="/preview/share-physio" className="row row--link">
            <span className="icon-badge icon-badge--peach icon-badge--36">
              <img src="/assets/icon-share-18.svg" width={18} height={18} alt="" />
            </span>
            <span className="row__text">
              <span className="row__title">Share with Physiotherapist</span>
              <span className="row__sub">Preview · PDF/link export coming soon</span>
            </span>
            <img src="/assets/icon-chevron.svg" width={20} height={20} alt="" />
          </Link>
        </div>

        <p className="t-caps">DEVICE &amp; ALERTS</p>
        <div className="glass-card" style={{ gap: 10 }}>
          <Link href="/settings/device" className="row row--link">
            <span className="icon-badge icon-badge--peach icon-badge--36">
              <img src="/assets/fix-bluetooth.svg" width={18} height={18} alt="" />
            </span>
            <span className="row__text">
              <span className="row__title">Manage Device</span>
              <span className="row__sub">Credential rotation, calibration &amp; Wi-Fi</span>
            </span>
            <img src="/assets/icon-chevron.svg" width={20} height={20} alt="" />
          </Link>
          <div className="divider" />
          <Link href="/settings/alerts" className="row row--link">
            <span className="icon-badge icon-badge--peach icon-badge--36">
              <img src="/assets/icon-bell-18.svg" width={18} height={18} alt="" />
            </span>
            <span className="row__text">
              <span className="row__title">Alert Settings</span>
              <span className="row__sub">
                {user?.posture_alert_threshold_sec ?? 10}s slouch threshold
              </span>
            </span>
            <img src="/assets/icon-chevron.svg" width={20} height={20} alt="" />
          </Link>
          <div className="divider" />
          <Link href="/preview/reminders" className="row row--link">
            <span className="icon-badge icon-badge--peach icon-badge--36">
              <img src="/assets/icon-clock-18.svg" width={18} height={18} alt="" />
            </span>
            <span className="row__text">
              <span className="row__title">Reminders &amp; Language</span>
              <span className="row__sub">Preview · Coming soon</span>
            </span>
            <img src="/assets/icon-chevron.svg" width={20} height={20} alt="" />
          </Link>
        </div>

        <button
          type="button"
          className="app-btn app-btn--secondary"
          onClick={() => void handleLogout()}
        >
          Log Out
        </button>
      </div>
      <BottomNav active="profile" />
    </section>
  );
}
