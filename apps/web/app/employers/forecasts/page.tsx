import type { Metadata } from "next";
import Link from "next/link";
import { WORK_TYPE_LABEL } from "@samepath/core";
import { can, listForecasts } from "@samepath/planning";
import { db } from "@/lib/db";
import { requirePlanningRole } from "@/lib/planning";
import { EmployerNav } from "../_components/EmployerNav";
import { fte } from "../_components/Plan";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Work forecasts", robots: { index: false } };

type Props = { searchParams: Promise<{ company?: string; done?: string }> };

export default async function ForecastsPage({ searchParams }: Props) {
  const sp = await searchParams;
  const { access, membership } = await requirePlanningRole(
    sp.company,
    "/employers/forecasts",
    (a) => can.forecast(a) || can.analytics(a),
  );
  const companyId = membership.companyId;
  const q = `?company=${companyId}`;
  const forecasts = await listForecasts(db(), companyId);

  return (
    <div className="sw-container control">
      <EmployerNav companyId={companyId} current="forecasts" role={access.role} />
      <header className="control-head">
        <div>
          <h1 className="sw-h1">Work forecasts</h1>
          <p className="sw-muted plan-lede">
            Workforce management for every team, not just the contact center. Forecast any countable
            work, and Samepath turns it into required FTE, compares it with the team today, and
            proposes needs for the gap.
          </p>
        </div>
        {can.forecast(access) ? (
          <div className="head-actions">
            <Link href={`/employers/forecasts/new${q}`} className="sw-btn sw-btn-primary sw-btn-md">
              New forecast
            </Link>
          </div>
        ) : null}
      </header>
      {sp.done === "deleted" ? (
        <p className="notice" role="status">
          Forecast deleted. Needs it proposed are kept.
        </p>
      ) : null}
      {forecasts.length ? (
        <div className="table-box">
          <table className="data-table plan-table">
            <thead>
              <tr>
                <th scope="col">Forecast</th>
                <th scope="col">Team</th>
                <th scope="col">Work</th>
                <th scope="col" className="num">
                  Team today
                </th>
                <th scope="col" className="num">
                  Peak required
                </th>
                <th scope="col" className="num">
                  Peak gap
                </th>
              </tr>
            </thead>
            <tbody>
              {forecasts.map((f) => (
                <tr key={f.id}>
                  <th scope="row">
                    <Link href={`/employers/forecasts/${f.id}${q}`}>{f.name}</Link>
                    <span className="table-sub">{f.roleFamily}</span>
                  </th>
                  <td>{f.teamName}</td>
                  <td>
                    {WORK_TYPE_LABEL[f.workType]}
                    <span className="table-sub">{f.driver}</span>
                  </td>
                  <td className="num sw-numeric">
                    {fte(f.headcount)}
                    {f.openNeedFte ? (
                      <span className="table-sub">+{fte(f.openNeedFte)} open</span>
                    ) : null}
                  </td>
                  <td className="num sw-numeric">
                    {fte(f.months.reduce((m, x) => Math.max(m, x.requiredFte), 0))}
                  </td>
                  <td className="num sw-numeric" data-short={f.peakGap > 0.25 ? "true" : undefined}>
                    {f.peakGap > 0 ? `+${fte(f.peakGap)}` : "Covered"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <section className="plan-empty">
          <h2 className="sw-h2">No forecasts yet</h2>
          <p>
            Start with a team that works like a contact center without the name: claims, back
            office, field service, retail or clinical staffing. Then project teams, where the volume
            is roadmap points.
          </p>
        </section>
      )}
    </div>
  );
}
