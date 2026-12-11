import { annualize, type SalaryStats } from "@samepath/search";

const k = (n: number) => `$${String(Math.round(n / 1000))}K`;
const pct = (n: number, lo: number, hi: number) => `${(((n - lo) / (hi - lo)) * 100).toFixed(2)}%`;

/**
 * Where this role's pay sits against similar open roles on samepath (Levels.fyi and Glassdoor
 * show the same picture): the middle half of their ranges, their median, and this range on top.
 * Only for USD pay, and only with enough similar roles to compare against.
 */
export function MarketPay({
  job,
  stats,
  comparedWith,
}: {
  job: { salaryMin: number; salaryMax: number; salaryPeriod: string };
  stats: SalaryStats;
  /** "similar roles" or "senior roles": who this is compared with. */
  comparedWith: string;
}) {
  if (stats.count < 5 || stats.median === null || stats.p25 === null || stats.p75 === null)
    return null;
  const min = annualize(job.salaryMin, job.salaryPeriod);
  const max = annualize(job.salaryMax, job.salaryPeriod);
  const mid = (min + max) / 2;
  const lo = Math.min(stats.p25, min) * 0.9;
  const hi = Math.max(stats.p75, max) * 1.05;
  const diff = (mid - stats.median) / stats.median;
  const verdict =
    Math.abs(diff) < 0.05
      ? `In line with the median for ${comparedWith}`
      : `${String(Math.round(Math.abs(diff) * 100))}% ${diff > 0 ? "above" : "below"} the median for ${comparedWith}`;
  return (
    <section className="market" aria-labelledby="market-heading">
      <h2 id="market-heading" className="sw-h3">
        How this pay compares
      </h2>
      <p className="market-verdict sw-body-strong" data-tone={diff >= 0.05 ? "up" : undefined}>
        {verdict}
      </p>
      <div className="market-bar" aria-hidden="true">
        <span className="market-track" />
        <span
          className="market-band"
          style={{ left: pct(stats.p25, lo, hi), right: `calc(100% - ${pct(stats.p75, lo, hi)})` }}
        />
        <span
          className="market-job"
          style={{ left: pct(min, lo, hi), right: `calc(100% - ${pct(max, lo, hi)})` }}
        />
        <span className="market-median" style={{ left: pct(stats.median, lo, hi) }} />
      </div>
      <ul className="market-legend">
        <li>
          <span className="market-key market-key-job" />
          This role: {k(min)} – {k(max)} a year
        </li>
        <li>
          <span className="market-key market-key-median" />
          Median: {k(stats.median)}
        </li>
        <li>
          <span className="market-key market-key-band" />
          Middle half: {k(stats.p25)} – {k(stats.p75)}
        </li>
      </ul>
      <p className="sw-small sw-muted">
        From {stats.count.toLocaleString("en-US")} open {comparedWith} on samepath that list pay in
        US dollars, using the middle of each range, annualized.
      </p>
    </section>
  );
}
