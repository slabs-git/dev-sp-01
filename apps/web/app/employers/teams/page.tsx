import type { Metadata } from "next";
import Link from "next/link";
import { TEAM_ROLE_LABEL, teamFor } from "@samepath/employers";
import { can, listTeams } from "@samepath/planning";
import { Button, Input, Select } from "@samepath/ui";
import { db } from "@/lib/db";
import { requirePlanning } from "@/lib/planning";
import { EmployerNav } from "../_components/EmployerNav";
import { fte } from "../_components/Plan";
import { deleteTeamAction, saveTeamAction, teamManagerAction } from "../plan-actions";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Teams", robots: { index: false } };

type Props = {
  searchParams: Promise<{
    company?: string;
    done?: string;
    error?: string;
    field?: string;
    team?: string;
  }>;
};

const DONE: Record<string, string> = {
  added: "Team added.",
  saved: "Team saved.",
  deleted: "Team removed.",
  managers: "Managers updated.",
};

export default async function TeamsPage({ searchParams }: Props) {
  const sp = await searchParams;
  const { access, membership } = await requirePlanning(sp.company, "/employers/teams");
  const companyId = membership.companyId;
  const [teams, people] = await Promise.all([listTeams(db(), companyId), teamFor(db(), companyId)]);
  const edits = can.manageTeams(access);
  const err = (field: string, team = "") =>
    sp.error && sp.field === field && (sp.team ?? "") === team ? sp.error : undefined;
  const memberOptions = people.members.map((m) => ({
    value: m.userId,
    label: `${m.name?.trim() || m.email} (${TEAM_ROLE_LABEL[m.role]})`,
  }));

  return (
    <div className="sw-container control">
      <EmployerNav companyId={companyId} current="teams" role={access.role} />
      <header className="control-head">
        <div>
          <h1 className="sw-h1">Teams</h1>
          <p className="sw-muted plan-lede">
            The org units that own work, a budget and hiring needs. A team’s managers state and
            confirm its needs, and see only their own teams. People join from the{" "}
            {edits ? (
              <Link href={`/employers/team?company=${companyId}`}>Team page</Link>
            ) : (
              "Team page"
            )}
            .
          </p>
        </div>
      </header>
      {sp.done && DONE[sp.done] ? (
        <p className="notice" role="status">
          {DONE[sp.done]}
        </p>
      ) : null}
      {sp.error && !sp.field ? (
        <p className="sw-field-error" role="alert">
          {sp.error}
        </p>
      ) : null}

      <div className="control-cols">
        <div className="control-main">
          {teams.length ? (
            <ul className="plan-teams">
              {teams.map((t) => (
                <li key={t.id} id={`team-${t.id}`} className="plan-team">
                  <div className="plan-team-head">
                    <h2 className="sw-h3">{t.name}</h2>
                    <p className="sw-small sw-muted">
                      {[t.costCenter, t.location, `${fte(t.headcount)} people today`]
                        .filter(Boolean)
                        .join(" · ")}
                      {" · "}
                      <Link href={`/employers/needs?company=${companyId}&team=${t.id}`}>
                        {t.openNeeds} open {t.openNeeds === 1 ? "need" : "needs"}
                      </Link>
                    </p>
                  </div>
                  <div className="plan-team-managers">
                    <p className="sw-small">
                      <strong>Managers:</strong>{" "}
                      {t.managers.length ? null : <span className="sw-muted">none yet</span>}
                    </p>
                    <ul className="plan-chips">
                      {t.managers.map((m) => (
                        <li key={m.userId}>
                          {m.name}
                          {edits ? (
                            <form action={teamManagerAction}>
                              <input type="hidden" name="companyId" value={companyId} />
                              <input type="hidden" name="teamId" value={t.id} />
                              <input type="hidden" name="userId" value={m.userId} />
                              <input type="hidden" name="op" value="remove" />
                              <button type="submit" className="link-button sw-small">
                                Remove
                                <span className="sw-visually-hidden">
                                  {" "}
                                  {m.name} as a manager of {t.name}
                                </span>
                              </button>
                            </form>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                    {edits &&
                    memberOptions.some((o) => !t.managers.some((m) => m.userId === o.value)) ? (
                      <form action={teamManagerAction} className="plan-inline-form">
                        <input type="hidden" name="companyId" value={companyId} />
                        <input type="hidden" name="teamId" value={t.id} />
                        <Select
                          id={`mgr-${t.id}`}
                          name="userId"
                          label={`Add a manager to ${t.name}`}
                          hideLabel
                          options={memberOptions.filter(
                            (o) => !t.managers.some((m) => m.userId === o.value),
                          )}
                        />
                        <Button type="submit" variant="secondary" size="sm">
                          Add manager
                        </Button>
                      </form>
                    ) : null}
                  </div>
                  {edits ? (
                    <details className="plan-team-edit" open={sp.team === t.id}>
                      <summary className="sw-small">Edit team</summary>
                      <form action={saveTeamAction} className="block-form">
                        <input type="hidden" name="companyId" value={companyId} />
                        <input type="hidden" name="teamId" value={t.id} />
                        <div className="form-row">
                          <Input
                            id={`name-${t.id}`}
                            name="name"
                            label="Name"
                            required
                            defaultValue={t.name}
                            error={err("name", t.id)}
                          />
                          <Input
                            id={`cc-${t.id}`}
                            name="costCenter"
                            label="Cost center"
                            defaultValue={t.costCenter ?? ""}
                          />
                        </div>
                        <div className="form-row">
                          <Input
                            id={`loc-${t.id}`}
                            name="location"
                            label="Location"
                            defaultValue={t.location ?? ""}
                          />
                          <Input
                            id={`hc-${t.id}`}
                            name="headcount"
                            label="Headcount today"
                            inputMode="decimal"
                            defaultValue={String(t.headcount)}
                            error={err("headcount", t.id)}
                          />
                        </div>
                        <div className="sw-row">
                          <Button type="submit" variant="primary" size="sm">
                            Save team
                          </Button>
                        </div>
                      </form>
                      {t.openNeeds === 0 ? (
                        <form action={deleteTeamAction}>
                          <input type="hidden" name="companyId" value={companyId} />
                          <input type="hidden" name="teamId" value={t.id} />
                          <Button type="submit" variant="quiet" size="sm">
                            Remove team
                          </Button>
                        </form>
                      ) : null}
                    </details>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : (
            <p className="sw-muted">
              No teams yet.{" "}
              {edits ? "Add the first one to start planning." : "An owner or recruiter adds them."}
            </p>
          )}
        </div>
        {edits ? (
          <aside className="control-aside">
            <section id="add" className="side-panel" aria-labelledby="add-h">
              <h2 id="add-h" className="side-title">
                Add a team
              </h2>
              <form action={saveTeamAction} className="team-form">
                <input type="hidden" name="companyId" value={companyId} />
                <Input id="new-name" name="name" label="Name" required error={err("name")} />
                <Input
                  id="new-cc"
                  name="costCenter"
                  label="Cost center"
                  hint="As it appears in FP&A’s budget, so imports match"
                />
                <Input id="new-loc" name="location" label="Location" />
                <Input
                  id="new-hc"
                  name="headcount"
                  label="Headcount today"
                  inputMode="decimal"
                  defaultValue="0"
                  error={err("headcount")}
                />
                {memberOptions.length ? (
                  <Select
                    id="new-mgr"
                    name="managerId"
                    label="Manager"
                    options={[{ value: "", label: "Choose later" }, ...memberOptions]}
                  />
                ) : null}
                <div>
                  <Button type="submit" variant="primary" size="sm">
                    Add team
                  </Button>
                </div>
              </form>
            </section>
          </aside>
        ) : null}
      </div>
    </div>
  );
}
