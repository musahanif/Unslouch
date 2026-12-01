"use client";

import { useRouter } from "next/navigation";

export function TopBar({
  title,
  backHref,
  rightSlot,
}: {
  title: string;
  backHref?: string;
  rightSlot?: React.ReactNode;
}) {
  const router = useRouter();

  const handleBack = () => {
    if (backHref) {
      router.push(backHref);
    } else {
      router.back();
    }
  };

  return (
    <div className="top-bar">
      <button
        type="button"
        className="icon-badge icon-badge--glass"
        onClick={handleBack}
        aria-label="Go back"
      >
        <img src="/assets/icon-arrow-left.svg" width={20} height={20} alt="" />
      </button>
      <p className="top-bar__title">{title}</p>
      {rightSlot}
    </div>
  );
}
