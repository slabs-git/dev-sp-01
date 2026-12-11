import type { Metadata } from "next";
import Link from "next/link";
import { budgetGrid, can, fundingQueue, monthStart } from "@samepath/planning";
import { Button, Input, Select } from "@samepath/ui";
import { db } from "@/lib/db";
import { requirePlanningRole } from "@/lib/planning";
import { EmployerNav } from "../_components/EmployerNav";
import { dayLabel, fte, monthLabel, usd } from "../_components/Plan";
import { budgetLineAction, importBudgetAction, stepNeedAction } from "../plan-actions";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Budget", robots: { index: false } };

type Props = {
  searchParams: Promise<{
    company?: string;
    from?: string;
    done?: string;
    error?: string;
    saved?: string;
    problems?: string;
  }>;
};

const SAMPLE = `team,month,funded_fte,cost_per_fte
CC-100,2027-01,12,92000
Claims,2027-01,6,78000`;

export default async function BudgetPage({ searchParams }: Props) {
  const sp = await searchParams;
  const { access, membership } = await requirePlanningRole(
    sp.company,
    "/employers/budget",
    can.budget,
  );
  const companyId = membership.companyId;
  const q = `?company=${companyId}`;
  const from = /^\d{4}-\d{2}$/.test(sp.from ?? "") ? `${sp.from ?? ""}-01` : monthStart(new Date());
  const [grid, queue] = await Promise.all([
    budgetGrid(db(), companyId, from, 6),
    fundingQueue(db(), access),
  ]);
  const shift = (n: number) => {
    const [y, m] = from.split("-").map(Number);
    return new Date(Date.UTC(y ?? 2000, (m ?? 1) - 1 + n, 1)).toISOString().slice(0, 7);
  };
  const notice =
    sp.done === "imported"
      ? `Imported ${sp.saved ?? "0"} budget ${sp.saved === "1" ? "line" : "lines"}.`
      : sp.done === "line"
        ? "Budget line saved."
        : sp.done === "funded"
          ? "Funded. A recruiter vets it next."
          : sp.done === "deferred"
            ? "Deferred. The note is in the need’s history."
            : null;

  return (
    <div className="sw-container control">
      <EmployerNav companyId={companyId} current="budget" role={access.role} />
      <header className="control-head">
        <div>
          <h1 className="sw-h1">Budget</h1>
          <p className="sw-muted plan-lede">
            Funded headcount by team and month, next to the needs drawing on it. Import the sheet
            you already keep, and re-import after a reforecast: the same team and month is replaced.
          </p>
        </div>
      </header>
      {notice ? (
        <p className="notice" role="status">
          {notice}
        </p>
      ) : null}
      {sp.error ? (
        <p className="sw-field-error" role="alert">
          {sp.error}
        </p>
      ) : null}

      <section id="queue" aria-labelledby="queue-h">
        <h2 id="queue-h" className="sw-h2">
          Waiting for funding <span className="sw-numeric">{queue.length}</span>
        </h2>
        {queue.length ? (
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
                  <th scope="col" className="num">
                    Annual cost
                  </th>
                  <th scope="col" className="num">
                    Line headroom
                  </th>
                  <th scope="col" className="actions">
                    <span className="sw-visually-hidden">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {queue.map((n) => (
                  <tr key={n.id}>
                    <th scope="row">
                      <Link href={`/employers/needs/${n.id}${q}`}>{n.title}</Link>
                    </th>
                    <td>{n.teamName}</td>
                    <td className="num sw-numeric">{fte(n.fte)}</td>
                    <td>{dayLabel(n.neededBy)}</td>
                    <td className="num sw-numeric">{usd(n.annualCost)}</td>
                    <td
                      className="num sw-numeric"
                      data-short={n.headroom !== null && n.headroom < n.fte ? "true" : undefined}
                    >
                      {n.headroom === null ? "No line" : fte(n.headroom)}
                    </td>
                    <td className="actions">
                      <form action={stepNeedAction}>
                        <input type="hidden" name="companyId" value={companyId} />
                        <input type="hidden" name="needId" value={n.id} />
                        <input type="hidden" name="action" value="fund" />
                        <input type="hidden" name="from" value="queue" />
                        <Button type="submit" variant="primary" size="sm">
                          Fund<span className="sw-visually-hidden"> {n.title}</span>
                        </Button>
                      </form>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="all-clear">
            <span aria-hidden="true">✓</span> No confirmed needs are waiting for funding.
          </p>
        )}
      </section>

      <section id="grid" aria-labelledby="grid-h">
        <div className="plan-section-head">
          <h2 id="grid-h" className="sw-h2">
            Funded vs. committed FTE
          </h2>
          <p className="sw-small">
            <Link href={`/employers/budget${q}&from=${shift(-6)}#grid`}>Earlier</Link>
            {" · "}
            <Link href={`/employers/budget${q}&from=${shift(6)}#grid`}>Later</Link>
          </p>
        </div>
        {grid.teams.length ? (
          <div className="table-box">
            <table className="data-table plan-table plan-grid">
              <caption className="sw-visually-hidden">
                Funded FTE and FTE committed to funded needs, per team and month
              </caption>
              <thead>
                <tr>
                  <th scope="col">Team</th>
                  {grid.months.map((m) => (
                    <th key={m} scope="col" className="num">
                      {monthLabel(m)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {grid.teams.map((t) => (
                  <tr key={t.id}>
                    <th scope="row">
                      {t.name}
                      {t.costCenter ? <span className="table-sub">{t.costCenter}</span> : null}
                    </th>
                    {t.cells.map((c, i) => (
                      <td
                        key={grid.months[i]}
                        className="num sw-numeric"
                        data-short={c.committedFte > c.fundedFte ? "true" : undefined}
                      >
                        {c.lineId || c.committedFte ? (
                          <>
                            {fte(c.committedFte)} / {fte(c.fundedFte)}
                            {c.costPerFte ? (
                              <span className="table-sub">{usd(c.costPerFte)}</span>
                            ) : null}
                          </>
                        ) : (
                          <span className="sw-muted">–</span>
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="sw-muted">
            Add teams first, on the <Link href={`/employers/teams${q}`}>Teams page</Link>.
          </p>
        )}
        <p className="sw-small sw-muted">
          Each cell is committed / funded FTE, with the loaded cost per FTE below. Committed counts
          funded, vetted, in-recruiting and filled needs by their needed-by month.
        </p>
      </section>

      <div className="plan-two">
        <section id="import" className="side-panel" aria-labelledby="import-h">
          <h2 id="import-h" className="side-title">
            Import budget CSV
          </h2>
          {sp.problems ? (
            <ul className="sw-field-error plan-problems" role="alert">
              {sp.problems.split("\n").map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          ) : null}
          <form action={importBudgetAction} className="team-form">
            <input type="hidden" name="companyId" value={companyId} />
            <div className="sw-field">
              <label htmlFor="budget-file" className="sw-field-label">
                CSV file
              </label>
              <input id="budget-file" name="file" type="file" accept=".csv,text/csv" />
            </div>
            <div className="sw-field">
              <label htmlFor="budget-csv" className="sw-field-label">
                Or paste rows
              </label>
              <textarea
                id="budget-csv"
                name="csv"
                className="sw-input textarea"
                rows={5}
                placeholder={SAMPLE}
                aria-describedby="budget-csv-hint"
              />
              <span id="budget-csv-hint" className="sw-field-hint">
                Columns: team (name or cost center), month, funded_fte, cost_per_fte (loaded,
                annual, USD).
              </span>
            </div>
            <div>
              <Button type="submit" variant="primary" size="sm">
                Import
              </Button>
            </div>
          </form>
        </section>
        {grid.teams.length ? (
          <section id="line" className="side-panel" aria-labelledby="line-h">
            <h2 id="line-h" className="side-title">
              Set one line
            </h2>
            <form action={budgetLineAction} className="team-form">
              <input type="hidden" name="companyId" value={companyId} />
              <Select
                id="line-team"
                name="teamId"
                label="Team"
                options={grid.teams.map((t) => ({ value: t.id, label: t.name }))}
              />
              <Input id="line-month" name="month" type="month" label="Month" required />
              <Input
                id="line-fte"
                name="fundedFte"
                label="Funded FTE"
                inputMode="decimal"
                required
              />
              <Input
                id="line-cost"
                name="costPerFte"
                label="Loaded cost per FTE (USD a year)"
                inputMode="numeric"
                required
              />
              <div>
                <Button type="submit" variant="secondary" size="sm">
                  Save line
                </Button>
              </div>
            </form>
          </section>
        ) : null}
      </div>
    </div>
  );
}
