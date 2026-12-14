import { annualize } from "@samepath/search";
import { boardPay } from "@/lib/pay-scale";

const k = (n: number) => `$${String(Math.round(n / 1000))}K`;

/**
 * samepath's signature mark: where a role's pay range sits against every listed tech salary on
 * samepath. The pale band is the middle half, the tick is the median, the green bar is this role.
 * The same picture, larger, explains itself on the job page. Decorative here: the range is
 * written right above it.
 */
export async function PayBar({
  min,
  max,
  currency,
  period,
}: {
  min: number | null;
  max: number | null;
  currency: string | null;
  period: string | null;
}) {
  if (min === null || max === null || !period || currency !== "USD") return null;
  const stats = await boardPay();
  if (stats.count < 5 || stats.median === null || stats.p25 === null || stats.p75 === null)
    return null;
  const lo = stats.p25 * 0.5;
  const hi = stats.p75 * 1.6;
  const at = (n: number) => Math.min(100, Math.max(0, ((n - lo) / (hi - lo)) * 100));
  const a = at(annualize(min, period));
  const b = Math.max(at(annualize(max, period)), a + 2);
  return (
    <span
      className="pay-bar"
      aria-hidden="true"
      title={`Against all listed tech pay on samepath: median ${k(stats.median)}, middle half ${k(stats.p25)}–${k(stats.p75)}`}
    >
      <span
        className="pay-bar-band"
        style={{
          left: `${at(stats.p25).toFixed(1)}%`,
          right: `${(100 - at(stats.p75)).toFixed(1)}%`,
        }}
      />
      <span
        className="pay-bar-job"
        style={{ left: `${a.toFixed(1)}%`, right: `${(100 - Math.min(100, b)).toFixed(1)}%` }}
      />
      <span className="pay-bar-median" style={{ left: `${at(stats.median).toFixed(1)}%` }} />
    </span>
  );
}
