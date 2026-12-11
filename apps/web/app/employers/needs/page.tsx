import type { Metadata } from "next";
import Link from "next/link";
import {
  can,
  listNeeds,
  listTeams,
  NEED_STATUS_LABEL,
  NEED_STATUSES,
  NEXT_STEP_LABEL,
  nextStep,
  waitingOn,
  type NeedStatus,
} from "@samepath/planning";
import { Button, Select } from "@samepath/ui";
import { db } from "@/lib/db";
import { requirePlanning } from "@/lib/planning";
import { EmployerNav } from "../_components/EmployerNav";
import { dayLabel, fte, NeedBadge } from "../_components/Plan";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Staffing needs", robots: { index: false } };

type Props = { searchParams: Promise<{ company?: string; status?: string; team?: string }> };

const isStatus = (s: string | undefined): s is NeedStatus =>
  !!s && (NEED_STATUSES as readonly string[]).includes(s);

export default async function NeedsPage({ searchParams }: Props) {
  const sp = await searchParams;
  const { access, membership } = await requirePlanning(sp.company, "/employers/needs");
  const companyId = membership.companyId;
  const q = `?company=${companyId}`;
  const status = sp.status === "all" ? "" : isStatus(sp.status) ? sp.status : "open";
  const [teams, needs, everything] = await Promise.all([
    listTeams(db(), companyId),
    listNeeds(db(), access, { status, ...(sp.team ? { teamId: sp.team } : {}) }),
    listNeeds(db(), access, { status: "open" }),
  ]);
  const mine = waitingOn(access, everything);
  const canCreate = teams.some((t) => can.createNeed(access, t.id));
  const totalFte = needs.reduce((s, n) => s + n.fte, 0);

  return (
    <div className="sw-container control">
      <EmployerNav companyId={companyId} current="needs" role={access.role} />
      <header className="control-head">
        <div>
          <h1 className="sw-h1">Staffing needs</h1>
          <p className="sw-muted plan-lede">
            One record of what each team needs. A manager confirms it, finance funds it, a recruiter
            vets it, and only then does it become a role.
          </p>
        </div>
        {canCreate ? (
          <div className="head-actions">
            <Link href={`/employers/needs/new${q}`} className="sw-btn sw-btn-primary sw-btn-md">
              State a need
            </Link>
          </div>
        ) : null}
      </header>

      {!teams.length ? (
        <section className="plan-empty">
          <h2 className="sw-h2">Start with your teams</h2>
          <p>
            Needs belong to a team and its cost center. Add your teams and who manages each, then
            managers can state needs and finance can load the budget.
          </p>
          <Link href={`/employers/teams${q}`} className="sw-btn sw-btn-primary sw-btn-md">
            Set up teams
          </Link>
        </section>
      ) : (
        <>
          <section aria-labelledby="waiting-h" className="attention">
            <h2 id="waiting-h" className="sw-label">
              Waiting on you
            </h2>
            {mine.length ? (
              <ul>
                {mine.map((n) => {
                  const step = nextStep(access, n);
                  return (
                    <li key={n.id} data-tone="ochre">
                      <span>
                        <strong>{n.title}</strong> · {n.teamName} · {fte(n.fte)} FTE by{" "}
                        {dayLabel(n.neededBy)}
                      </span>
                      <Link href={`/employers/needs/${n.id}${q}`}>
                        {step ? NEXT_STEP_LABEL[step] : "Open"}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="all-clear">
                <span aria-hidden="true">✓</span> Nothing is waiting on you.
              </p>
            )}
          </section>

          <form className="plan-filters" method="get">
            <input type="hidden" name="company" value={companyId} />
            <Select
              name="status"
              label="Status"
              defaultValue={sp.status ?? "open"}
              options={[
                { value: "open", label: "Open (not filled or withdrawn)" },
                { value: "all", label: "All" },
                ...NEED_STATUSES.map((s) => ({ value: s, label: NEED_STATUS_LABEL[s] })),
              ]}
            />
            <Select
              name="team"
              label="Team"
              defaultValue={sp.team ?? ""}
              options={[
                { value: "", label: "Every team" },
                ...teams.map((t) => ({ value: t.id, label: t.name })),
              ]}
            />
            <Button type="submit" variant="secondary" size="sm">
              Show
            </Button>
          </form>

          <section aria-labelledby="needs-h">
            <h2 id="needs-h" className="sw-h2">
              {needs.length} {needs.length === 1 ? "need" : "needs"}{" "}
              <span className="sw-muted sw-small">· {fte(totalFte)} FTE</span>
            </h2>
            {needs.length ? (
              <div className="table-box">
                <table className="data-table plan-table">
                  <thead>
                    <tr>
                      <th scope="col">Need</th>
                      <th scope="col">Team</th>
                      <th scope="col" className="num">
                        FTE
                      </th>
                      <th scope="col">Needed by</th>
                      <th scope="col">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {needs.map((n) => (
                      <tr key={n.id}>
                        <th scope="row">
                          <Link href={`/employers/needs/${n.id}${q}`}>{n.title}</Link>
                          <span className="table-sub">{n.roleFamily}</span>
                        </th>
                        <td>
                          {n.teamName}
                          {n.costCenter ? <span className="table-sub">{n.costCenter}</span> : null}
                        </td>
                        <td className="num sw-numeric">{fte(n.fte)}</td>
                        <td>{dayLabel(n.neededBy)}</td>
                        <td>
                          <NeedBadge status={n.status} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="sw-muted">No needs match. Try another status or team.</p>
            )}
          </section>
        </>
      )}
    </div>
  );
}
