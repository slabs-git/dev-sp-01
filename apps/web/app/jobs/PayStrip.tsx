import type { SalaryStats } from "@samepath/search";

const k = (n: number) => `$${String(Math.round(n / 1000))}K`;

/**
 * What these jobs pay, in one line: the median and the middle half of the ranges they list
 * (Levels.fyi and Glassdoor put this beside results). Only with enough listed pay to be fair.
 */
export function PayStrip({ stats, total }: { stats: SalaryStats; total: number }) {
  if (stats.count < 3 || stats.median === null || stats.p25 === null || stats.p75 === null)
    return null;
  return (
    <p className="pay-strip sw-small">
      <span className="pay-strip-label">Pay for these jobs</span>{" "}
      <span className="sw-body-strong sw-numeric">{k(stats.median)}</span> median
      <span aria-hidden="true"> · </span>
      <span className="sw-numeric">
        {k(stats.p25)} – {k(stats.p75)}
      </span>{" "}
      middle half
      <span className="sw-muted pay-strip-source">
        {" "}
        (from {stats.count.toLocaleString("en-US")} of {total.toLocaleString("en-US")} jobs, those
        that list pay in US dollars)
      </span>
    </p>
  );
}
