import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { WORK_TYPE_LABEL } from "@samepath/core";
import { can, getForecast, listTeams, periodsText } from "@samepath/planning";
import { Button } from "@samepath/ui";
import { db } from "@/lib/db";
import { requirePlanningRole } from "@/lib/planning";
import { EmployerNav } from "../../_components/EmployerNav";
import { fte, monthLabel } from "../../_components/Plan";
import { deleteForecastAction, proposeNeedAction } from "../../plan-actions";
import { ForecastForm } from "../ForecastForm";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Work forecast", robots: { index: false } };

type Props = {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
};

export default async function ForecastPage({ params, searchParams }: Props) {
  const { id } = await params;
  const sp = await searchParams;
  const { access, membership } = await requirePlanningRole(
    sp.company,
    `/employers/forecasts/${id}`,
    (a) => can.forecast(a) || can.analytics(a),
  );
  const companyId = membership.companyId;
  const f = await getForecast(db(), companyId, id);
  if (!f) notFound();
  const q = `?company=${companyId}`;
  const edits = can.forecast(access);
  const teams = edits ? await listTeams(db(), companyId) : [];
  const have = f.headcount + f.openNeedFte;
  const top = Math.max(have, ...f.months.map((m) => m.requiredFte), 1);
  const short = f.months.some((m) => m.toHire > 0);
  const err = (field: string) => (sp.error && sp.field === field ? sp.error : undefined);

  return (
    <div className="sw-container control">
      <EmployerNav companyId={companyId} current="forecasts" role={access.role} />
      <p className="sw-small">
        <Link href={`/employers/forecasts${q}`}>All forecasts</Link>
      </p>
      <header className="control-head">
        <div>
          <p className="sw-label">
            {f.teamName} · {WORK_TYPE_LABEL[f.workType]}
          </p>
          <h1 className="sw-h1">{f.name}</h1>
          <p className="sw-muted">
            {f.driver} at {fte(f.hoursPerUnit)} h each, {fte(f.shrinkage)}% shrinkage, {f.paidHours}{" "}
            paid hours per FTE a month. Team today: {fte(f.headcount)}
            {f.openNeedFte ? `, plus ${fte(f.openNeedFte)} FTE in open needs` : ""}.
          </p>
        </div>
        {edits && short ? (
          <form action={proposeNeedAction} className="head-actions">
            <input type="hidden" name="companyId" value={companyId} />
            <input type="hidden" name="forecastId" value={f.id} />
            <Button type="submit" variant="primary">
              Propose a need for the gap
            </Button>
          </form>
        ) : null}
      </header>
      {sp.done === "saved" ? (
        <p className="notice" role="status">
          Forecast saved.
        </p>
      ) : null}
      {sp.error && !sp.field ? (
        <p className="sw-field-error" role="alert">
          {sp.error}
        </p>
      ) : null}

      <section aria-labelledby="months-h">
        <h2 id="months-h" className="sw-h2">
          Required FTE by month
        </h2>
        <div className="fc-bars" aria-hidden="true">
          {f.months.map((m) => (
            <div key={m.month} className="fc-bar">
              <div className="fc-bar-track">
                <span
                  className="fc-bar-fill"
                  data-short={m.toHire > 0 ? "true" : undefined}
                  style={{ height: `${String((m.requiredFte / top) * 100)}%` }}
                />
                <span
                  className="fc-bar-have"
                  style={{ bottom: `${String((have / top) * 100)}%` }}
                />
              </div>
              <span className="fc-bar-label">{monthLabel(m.month)}</span>
            </div>
          ))}
        </div>
        <p className="sw-small sw-muted">
          Bars are required FTE; the line is the team today plus open needs. Short months are
          marked.
        </p>
        <div className="table-box">
          <table className="data-table plan-table">
            <thead>
              <tr>
                <th scope="col">Month</th>
                <th scope="col" className="num">
                  Volume
                </th>
                <th scope="col" className="num">
                  Required FTE
                </th>
                <th scope="col" className="num">
                  Gap
                </th>
                <th scope="col" className="num">
                  To hire
                </th>
                <th scope="col" className="num">
                  Actual FTE
                </th>
              </tr>
            </thead>
            <tbody>
              {f.months.map((m) => (
                <tr key={m.month}>
                  <th scope="row">{monthLabel(m.month)}</th>
                  <td className="num sw-numeric">{m.volume.toLocaleString("en-US")}</td>
                  <td className="num sw-numeric">{fte(m.requiredFte)}</td>
                  <td className="num sw-numeric" data-short={m.toHire > 0 ? "true" : undefined}>
                    {m.gap > 0 ? `+${fte(m.gap)}` : fte(m.gap)}
                  </td>
                  <td className="num sw-numeric">{m.toHire || "–"}</td>
                  <td className="num sw-numeric">{m.actualFte != null ? fte(m.actualFte) : "–"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {f.accuracy !== null ? (
          <p className="sw-small">
            Forecast error against actuals: <strong>{fte(f.accuracy)}%</strong> on average.
          </p>
        ) : null}
      </section>

      {edits ? (
        <section aria-labelledby="edit-h">
          <details className="need-edit" open={!!sp.error && !!sp.field}>
            <summary>
              <h2 id="edit-h" className="sw-h2">
                Edit the drivers
              </h2>
            </summary>
            <ForecastForm
              companyId={companyId}
              teams={teams}
              forecastId={f.id}
              err={err}
              values={{
                name: f.name,
                teamId: f.teamId,
                workType: f.workType,
                driver: f.driver,
                roleFamily: f.roleFamily,
                hoursPerUnit: String(f.hoursPerUnit),
                shrinkage: String(f.shrinkage),
                paidHours: String(f.paidHours),
                periods: periodsText(f.months),
                ...Object.fromEntries(Object.entries(sp).filter(([k]) => k !== "company")),
              }}
            />
            <form action={deleteForecastAction} className="plan-delete">
              <input type="hidden" name="companyId" value={companyId} />
              <input type="hidden" name="forecastId" value={f.id} />
              <Button type="submit" variant="quiet" size="sm">
                Delete forecast
              </Button>
            </form>
          </details>
        </section>
      ) : null}
    </div>
  );
}
