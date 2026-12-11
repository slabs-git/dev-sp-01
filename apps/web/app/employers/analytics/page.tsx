import type { Metadata } from "next";
import Link from "next/link";
import { analytics, can, monthStart, volumeScenario } from "@samepath/planning";
import { Button, Select } from "@samepath/ui";
import { db } from "@/lib/db";
import { requirePlanningRole } from "@/lib/planning";
import { EmployerNav } from "../_components/EmployerNav";
import { dayLabel, fte, monthLabel, usd } from "../_components/Plan";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Hiring analytics", robots: { index: false } };

type Props = { searchParams: Promise<{ company?: string; from?: string; volume?: string }> };

const SCENARIOS = [-20, -10, 10, 20, 30];

export default async function AnalyticsPage({ searchParams }: Props) {
  const sp = await searchParams;
  const { access, membership } = await requirePlanningRole(
    sp.company,
    "/employers/analytics",
    can.analytics,
  );
  const companyId = membership.companyId;
  const q = `?company=${companyId}`;
  const now = new Date();
  const from = /^\d{4}-\d{2}$/.test(sp.from ?? "")
    ? `${sp.from ?? ""}-01`
    : monthStart(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 2, 1)));
  const volume = SCENARIOS.includes(Number(sp.volume)) ? Number(sp.volume) : 10;
  const [report, scenario] = await Promise.all([
    analytics(db(), access, from, 6, now),
    volumeScenario(db(), companyId, volume / 100),
  ]);
  const top = Math.max(1, ...report.totals.map((t) => t.needFte));
  const sum = (k: "needFte" | "fundedFte" | "filledFte" | "budgetFte" | "unfundedCost") =>
    report.totals.reduce((s, t) => s + t[k], 0);

  return (
    <div className="sw-container control">
      <EmployerNav companyId={companyId} current="analytics" role={access.role} />
      <header className="control-head">
        <div>
          <h1 className="sw-h1">Hiring analytics</h1>
          <p className="sw-muted plan-lede">
            Need, funding and fills from the same records managers, finance and recruiters work in.
            Months are when the team needs people.
          </p>
        </div>
        <div className="head-actions">
          <a
            href={`/employers/analytics/export${q}&from=${from.slice(0, 7)}`}
            className="sw-btn sw-btn-secondary sw-btn-md"
            download
          >
            Export CSV by cost center
          </a>
        </div>
      </header>

      <section aria-labelledby="kpi-h" className="dashboard-section">
        <h2 id="kpi-h" className="sw-label">
          {monthLabel(report.months[0] ?? from)} to{" "}
          {monthLabel(report.months[report.months.length - 1] ?? from)}
        </h2>
        <div className="kpis">
          <div className="metric">
            <p className="metric-label">Needed</p>
            <p className="metric-value sw-numeric">{fte(sum("needFte"))} FTE</p>
          </div>
          <div className="metric">
            <p className="metric-label">Funded</p>
            <p className="metric-value sw-numeric">{fte(sum("fundedFte"))} FTE</p>
          </div>
          <div className="metric">
            <p className="metric-label">Filled</p>
            <p className="metric-value sw-numeric">{fte(sum("filledFte"))} FTE</p>
          </div>
          <div className="metric">
            <p className="metric-label">Unfunded need</p>
            <p className="metric-value sw-numeric">{usd(sum("unfundedCost"))}</p>
            <p className="metric-note">a year, at loaded cost</p>
          </div>
        </div>
      </section>

      <section aria-labelledby="nff-h">
        <div className="plan-section-head">
          <h2 id="nff-h" className="sw-h2">
            Need vs. funded vs. filled
          </h2>
          <p className="sw-small">
            <Link href={`/employers/analytics${q}&from=${shiftMonth(from, -6)}`}>Earlier</Link>
            {" · "}
            <Link href={`/employers/analytics${q}&from=${shiftMonth(from, 6)}`}>Later</Link>
          </p>
        </div>
        <div className="nff-chart" aria-hidden="true">
          {report.totals.map((t) => (
            <div key={t.month} className="nff-month">
              <div className="nff-bars">
                <span
                  className="nff-need"
                  style={{ height: `${String((t.needFte / top) * 100)}%` }}
                />
                <span
                  className="nff-funded"
                  style={{ height: `${String((t.fundedFte / top) * 100)}%` }}
                />
                <span
                  className="nff-filled"
                  style={{ height: `${String((t.filledFte / top) * 100)}%` }}
                />
              </div>
              <span className="fc-bar-label">{monthLabel(t.month)}</span>
            </div>
          ))}
        </div>
        <p className="nff-legend sw-small">
          <span className="nff-key nff-need" /> Needed <span className="nff-key nff-funded" />{" "}
          Funded <span className="nff-key nff-filled" /> Filled
        </p>
        <div className="table-box">
          <table className="data-table plan-table">
            <thead>
              <tr>
                <th scope="col">Team</th>
                <th scope="col">Month</th>
                <th scope="col" className="num">
                  Needed
                </th>
                <th scope="col" className="num">
                  Funded
                </th>
                <th scope="col" className="num">
                  Filled
                </th>
                <th scope="col" className="num">
                  Budget
                </th>
                <th scope="col" className="num">
                  Unfunded cost
                </th>
              </tr>
            </thead>
            <tbody>
              {report.rows.length ? (
                report.rows.map((r) => (
                  <tr key={`${r.teamId}-${r.month}`}>
                    <th scope="row">
                      {r.teamName}
                      {r.costCenter ? <span className="table-sub">{r.costCenter}</span> : null}
                    </th>
                    <td>{monthLabel(r.month)}</td>
                    <td className="num sw-numeric">{fte(r.needFte)}</td>
                    <td className="num sw-numeric">{fte(r.fundedFte)}</td>
                    <td className="num sw-numeric">{fte(r.filledFte)}</td>
                    <td className="num sw-numeric">{fte(r.budgetFte)}</td>
                    <td className="num sw-numeric">{usd(r.unfundedCost)}</td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={7} className="sw-muted">
                    No needs or budget in these months.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <div className="plan-two">
        <section className="side-panel" aria-labelledby="lag-h">
          <h2 id="lag-h" className="side-title">
            Hiring lag cost
          </h2>
          <p className="supply-count sw-numeric">{usd(report.lag.total)}</p>
          <p className="sw-small">
            What open seats past their needed-by date have cost so far, at loaded cost.
          </p>
          {report.lag.needs.length ? (
            <ul className="plan-list sw-small">
              {report.lag.needs.slice(0, 6).map((n) => (
                <li key={n.id}>
                  <Link href={`/employers/needs/${n.id}${q}`}>{n.title}</Link> · {n.teamName} ·{" "}
                  {n.daysLate} days late · {usd(n.cost)}
                </li>
              ))}
            </ul>
          ) : null}
        </section>

        <section className="side-panel" aria-labelledby="ttf-h">
          <h2 id="ttf-h" className="side-title">
            Time to fill by role family
          </h2>
          {report.fillTimes.length ? (
            <table className="data-table plan-table">
              <thead>
                <tr>
                  <th scope="col">Role family</th>
                  <th scope="col" className="num">
                    Confirm to fill
                  </th>
                  <th scope="col" className="num">
                    Vet to fill
                  </th>
                  <th scope="col" className="num">
                    On time
                  </th>
                </tr>
              </thead>
              <tbody>
                {report.fillTimes.map((t) => (
                  <tr key={t.roleFamily}>
                    <th scope="row">
                      {t.roleFamily}
                      <span className="table-sub">{t.filled} filled</span>
                    </th>
                    <td className="num sw-numeric">
                      {t.confirmToFill === null ? "–" : `${String(t.confirmToFill)} d`}
                    </td>
                    <td className="num sw-numeric">
                      {t.vetToFill === null ? "–" : `${String(t.vetToFill)} d`}
                    </td>
                    <td className="num sw-numeric">
                      {t.onTime === null ? "–" : `${String(t.onTime)}%`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="sw-small sw-muted">
              Shows once needs are filled. Vet-to-fill says how early a need must be vetted to land
              on its date.
            </p>
          )}
        </section>

        <section className="side-panel" aria-labelledby="scen-h">
          <h2 id="scen-h" className="side-title">
            Scenario
          </h2>
          <form method="get" className="plan-inline-form">
            <input type="hidden" name="company" value={companyId} />
            <input type="hidden" name="from" value={from.slice(0, 7)} />
            <Select
              id="scenario-volume"
              name="volume"
              label="If forecast volume moves by"
              defaultValue={String(volume)}
              options={SCENARIOS.map((s) => ({
                value: String(s),
                label: `${s > 0 ? "+" : ""}${String(s)}%`,
              }))}
            />
            <Button type="submit" variant="secondary" size="sm">
              Run
            </Button>
          </form>
          <p className="sw-small">
            Peak required FTE goes from {fte(scenario.baseFte)} to{" "}
            <strong>{fte(scenario.scenarioFte)}</strong>.{" "}
            {scenario.extraHires > 0
              ? `That calls for ${String(scenario.extraHires)} more ${scenario.extraHires === 1 ? "hire" : "hires"}, about ${usd(scenario.extraAnnualCost)} a year.`
              : scenario.extraHires < 0
                ? `That’s ${String(-scenario.extraHires)} fewer hires than the forecasts call for now.`
                : "No change in hires."}
          </p>
        </section>

        <section className="side-panel" aria-labelledby="unf-h">
          <h2 id="unf-h" className="side-title">
            Not funded yet <span className="sw-numeric">{report.unfunded.length}</span>
          </h2>
          {report.unfunded.length ? (
            <ul className="plan-list sw-small">
              {report.unfunded.slice(0, 8).map((n) => (
                <li key={n.id}>
                  <Link href={`/employers/needs/${n.id}${q}`}>{n.title}</Link> · {n.teamName} ·{" "}
                  {fte(n.fte)} FTE by {dayLabel(n.neededBy)}
                </li>
              ))}
            </ul>
          ) : (
            <p className="sw-small sw-muted">Every confirmed need is funded.</p>
          )}
        </section>
      </div>
    </div>
  );
}

function shiftMonth(from: string, n: number) {
  const [y, m] = from.split("-").map(Number);
  return new Date(Date.UTC(y ?? 2000, (m ?? 1) - 1 + n, 1)).toISOString().slice(0, 7);
}
