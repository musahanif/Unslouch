export function ProgressRing({
  size = 200,
  pct,
  color = "var(--green)",
  trackSrc = "/assets/calib-ring-track.svg",
  children,
}: {
  size?: number;
  pct: number;
  color?: string;
  trackSrc?: string;
  children: React.ReactNode;
}) {
  const clamped = Math.max(4, Math.min(100, pct));

  return (
    <div
      className="progress-ring"
      style={{
        "--size": `${size}px`,
        "--ring-pct": clamped,
        "--ring-color": color,
      } as React.CSSProperties}
    >
      <img src={trackSrc} width={size} height={size} alt="" />
      <svg
        className="progress-ring__value"
        viewBox="0 0 220 220"
        aria-hidden="true"
      >
        <circle cx="110" cy="110" r="103.4" pathLength="100" />
      </svg>
      <span className="progress-ring__label">{children}</span>
    </div>
  );
}
