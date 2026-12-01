"use client";

import Link from "next/link";

type NavKey = "home" | "exercises" | "insights" | "profile";

const TABS: Array<{
  key: NavKey;
  href: string;
  label: string;
  icon: string;
}> = [
  { key: "home", href: "/home", label: "Home", icon: "/assets/nav-home.svg" },
  {
    key: "exercises",
    href: "/exercises",
    label: "Exercises",
    icon: "/assets/nav-exercises.svg",
  },
  {
    key: "insights",
    href: "/dashboard",
    label: "Insights",
    icon: "/assets/nav-insights.svg",
  },
  {
    key: "profile",
    href: "/profile",
    label: "Profile",
    icon: "/assets/nav-profile.svg",
  },
];

export function BottomNav({ active }: { active: NavKey }) {
  return (
    <nav className="nav-bar" aria-label="Main navigation">
      {TABS.map((tab) => (
        <Link
          key={tab.key}
          href={tab.href}
          className={`nav-tab${active === tab.key ? " is-active" : ""}`}
          aria-label={tab.label}
          aria-current={active === tab.key ? "page" : undefined}
        >
          <img src={tab.icon} width={28} height={28} alt="" />
        </Link>
      ))}
    </nav>
  );
}
