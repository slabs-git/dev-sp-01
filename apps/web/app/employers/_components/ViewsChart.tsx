/**
 * Daily views as small bars, oldest to newest. Bars carry the shape; the label states the facts, so
 * screen readers get the same story ("38 views in 14 days, busiest 9 on Nov 26").
 */
export function ViewsChart({
  daily,
  now = new Date(),
  size = "md",
}: {
  daily: number[];
  now?: Date;
  size?: "sm" | "md";
}) {
  const total = daily.reduce((a, b) => a + b, 0);
  const max = Math.max(1, ...daily);
  const peak = daily.lastIndexOf(Math.max(...daily, 0));
  const dayOf = (i: number) =>
    new Date(now.getTime() - (daily.length - 1 - i) * 86_400_000).toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      timeZone: "UTC",
    });
  const label = total
    ? `${String(total)} views in ${String(daily.length)} days, busiest ${String(daily[peak] ?? 0)} on ${dayOf(peak)}`
    : `No views in the last ${String(daily.length)} days`;
  const w = size === "sm" ? 84 : 280;
  const h = size === "sm" ? 24 : 72;
  const gap = size === "sm" ? 2 : 4;
  const bw = (w - gap * (daily.length - 1)) / daily.length;
  return (
    <svg
      className={`views-chart views-chart-${size}`}
      viewBox={`0 0 ${String(w)} ${String(h)}`}
      width={w}
      height={h}
      role="img"
      aria-label={label}
    >
      {daily.map((v, i) => {
        const bh = v ? Math.max(2, (v / max) * (h - 2)) : 1;
        return (
          <rect
            key={i}
            x={i * (bw + gap)}
            y={h - bh}
            width={bw}
            height={bh}
            rx={size === "sm" ? 1 : 2}
            className={i === daily.length - 1 ? "bar is-today" : v ? "bar" : "bar is-zero"}
          />
        );
      })}
    </svg>
  );
}
