import type { Metadata } from "next";
import Link from "next/link";
import { companyListings, TEAM_INVITE_DAYS, TEAM_ROLE_LABEL, teamFor } from "@samepath/employers";
import { Button, Input } from "@samepath/ui";
import { db } from "@/lib/db";
import { requireManager } from "@/lib/employer";
import {
  inviteTeammateAction,
  removeCollaboratorAction,
  removeTeammateAction,
  revokeTeamInviteAction,
} from "../actions";
import { EmployerNav } from "../_components/EmployerNav";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Hiring team", robots: { index: false } };

type Props = {
  searchParams: Promise<{
    company?: string;
    done?: string;
    who?: string;
    error?: string;
    field?: string;
    email?: string;
    role?: string;
    job?: string | string[];
  }>;
};

const day = (d: Date) =>
  d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

export default async function TeamPage({ searchParams }: Props) {
  const sp = await searchParams;
  const { userId, membership } = await requireManager(sp.company, "/employers/team");
  const companyId = membership.companyId;
  const [team, listings] = await Promise.all([
    teamFor(db(), companyId),
    companyListings(db(), companyId),
  ]);
  const roles = listings.filter((l) => l.status === "live" || l.status === "in_review");
  const q = `?company=${companyId}`;
  const picked = new Set(Array.isArray(sp.job) ? sp.job : sp.job ? [sp.job] : []);
  const picks = ["hiring_manager", "recruiter", "finance", "planner"];
  const chosen = picks.includes(sp.role ?? "") ? sp.role : "hiring_manager";
  const isOwner = membership.role === "owner";
  const err = (field: string) => (sp.error && sp.field === field ? sp.error : undefined);
  const notice: Record<string, string> = {
    invited: `Invitation sent to ${sp.who ?? "them"}. The link works for ${String(TEAM_INVITE_DAYS)} days.`,
    added: `${sp.who ?? "They"} already had a seat, so we added them straight away.`,
    revoked: "Invitation cancelled. The link no longer works.",
    removed: "Removed from the team.",
    unassigned: "Taken off that role.",
  };

  return (
    <div className="sw-container control">
      <EmployerNav companyId={companyId} current="team" role={membership.role} />
      <header className="control-head">
        <div>
          <h1 className="sw-h1">Hiring team</h1>
          <p className="sw-muted team-lede">
            Recruiters run every role. Hiring managers see only the roles you add them to.
          </p>
          <p className="sw-small settings-links">
            <Link href={`/employers/company${q}`}>Company page</Link>
            <Link href={`/employers/billing${q}`}>Plan and billing</Link>
          </p>
        </div>
      </header>
      {sp.done && notice[sp.done] ? (
        <p className="notice" role="status">
          {notice[sp.done]}
        </p>
      ) : null}
      {sp.error && !sp.field ? (
        <p className="sw-field-error" role="alert">
          {sp.error}
        </p>
      ) : null}

      <div className="control-cols">
        <div className="control-main team-main">
          <section aria-labelledby="members-h">
            <h2 id="members-h" className="sw-h2">
              On the team <span className="sw-numeric">{team.members.length}</span>
            </h2>
            <ul className="team-list">
              {team.members.map((m) => {
                const you = m.userId === userId;
                const removable =
                  !you && m.role !== "owner" && (isOwner || m.role === "hiring_manager");
                const label = m.name?.trim() || m.email.split("@")[0] || m.email;
                return (
                  <li key={m.userId} className="team-row">
                    <div className="team-who">
                      <p className="team-name">
                        {label}
                        {you ? <span className="sw-muted"> (you)</span> : null}
                      </p>
                      <p className="sw-small sw-muted">{m.email}</p>
                    </div>
                    <p className="team-role">{TEAM_ROLE_LABEL[m.role]}</p>
                    <div className="team-scope">
                      {m.role === "finance" || m.role === "planner" ? (
                        <span className="sw-small sw-muted">Planning only</span>
                      ) : m.role === "hiring_manager" ? (
                        m.jobs.length ? (
                          <ul className="team-jobs">
                            {m.jobs.map((j) => (
                              <li key={j.id}>
                                <Link href={`/employers/jobs/${j.id}/pipeline${q}`}>{j.title}</Link>
                                <form action={removeCollaboratorAction}>
                                  <input type="hidden" name="companyId" value={companyId} />
                                  <input type="hidden" name="jobId" value={j.id} />
                                  <input type="hidden" name="userId" value={m.userId} />
                                  <button type="submit" className="link-button sw-small">
                                    Take off
                                    <span className="sw-visually-hidden">
                                      {" "}
                                      {j.title}: {label}
                                    </span>
                                  </button>
                                </form>
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <span className="sw-small sw-muted">No roles yet</span>
                        )
                      ) : (
                        <span className="sw-small sw-muted">Every role</span>
                      )}
                    </div>
                    <div className="team-actions">
                      {removable ? (
                        <form action={removeTeammateAction}>
                          <input type="hidden" name="companyId" value={companyId} />
                          <input type="hidden" name="userId" value={m.userId} />
                          <Button
                            type="submit"
                            variant="quiet"
                            size="sm"
                            aria-label={`Remove ${label} from the team`}
                          >
                            Remove
                          </Button>
                        </form>
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>

          {team.invites.length ? (
            <section aria-labelledby="pending-h">
              <h2 id="pending-h" className="sw-h2">
                Waiting to accept <span className="sw-numeric">{team.invites.length}</span>
              </h2>
              <ul className="team-list">
                {team.invites.map((i) => (
                  <li key={i.id} className="team-row">
                    <div className="team-who">
                      <p className="team-name">{i.email}</p>
                      <p className="sw-small sw-muted">Link works until {day(i.expiresAt)}</p>
                    </div>
                    <p className="team-role">{TEAM_ROLE_LABEL[i.role]}</p>
                    <div className="team-scope">
                      <span className="sw-small sw-muted">
                        {i.role === "hiring_manager"
                          ? i.jobs.map((j) => j.title).join(", ")
                          : i.role === "finance" || i.role === "planner"
                            ? "Planning only"
                            : "Every role"}
                      </span>
                    </div>
                    <div className="team-actions">
                      <form action={revokeTeamInviteAction}>
                        <input type="hidden" name="companyId" value={companyId} />
                        <input type="hidden" name="id" value={i.id} />
                        <Button
                          type="submit"
                          variant="quiet"
                          size="sm"
                          aria-label={`Cancel the invitation to ${i.email}`}
                        >
                          Cancel
                        </Button>
                      </form>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </div>

        <aside className="control-aside">
          <section id="invite" className="side-panel" aria-labelledby="invite-h">
            <h2 id="invite-h" className="side-title">
              Invite a teammate
            </h2>
            <form action={inviteTeammateAction} className="team-form">
              <input type="hidden" name="companyId" value={companyId} />
              <Input
                id="team-email"
                name="email"
                type="email"
                label="Work email"
                autoComplete="off"
                required
                defaultValue={sp.email ?? ""}
                placeholder={`name@${membership.domain}`}
                hint={`Must be at ${membership.domain}, so candidate details stay inside ${membership.name}.`}
                error={err("email")}
              />
              <fieldset className="team-fieldset">
                <legend className="sw-field-label">What they can do</legend>
                <div className="team-choice">
                  <label className="sw-check">
                    <input
                      type="radio"
                      name="role"
                      value="hiring_manager"
                      defaultChecked={chosen === "hiring_manager"}
                      aria-describedby="role-hm-hint"
                    />
                    <span>Hiring manager</span>
                  </label>
                  <p id="role-hm-hint" className="sw-small sw-muted">
                    Sees the roles you pick. Votes and leaves notes.
                  </p>
                </div>
                <div className="team-choice">
                  <label className="sw-check">
                    <input
                      type="radio"
                      name="role"
                      value="recruiter"
                      defaultChecked={chosen === "recruiter"}
                      aria-describedby="role-rec-hint"
                    />
                    <span>Recruiter</span>
                  </label>
                  <p id="role-rec-hint" className="sw-small sw-muted">
                    Runs every role: posts, invites, messages and moves candidates.
                  </p>
                </div>
                <div className="team-choice">
                  <label className="sw-check">
                    <input
                      type="radio"
                      name="role"
                      value="finance"
                      defaultChecked={chosen === "finance"}
                      aria-describedby="role-fin-hint"
                    />
                    <span>Finance (FP&amp;A)</span>
                  </label>
                  <p id="role-fin-hint" className="sw-small sw-muted">
                    Loads the budget, funds staffing needs and sees hiring analytics. No candidate
                    details.
                  </p>
                </div>
                <div className="team-choice">
                  <label className="sw-check">
                    <input
                      type="radio"
                      name="role"
                      value="planner"
                      defaultChecked={chosen === "planner"}
                      aria-describedby="role-plan-hint"
                    />
                    <span>Workforce planner</span>
                  </label>
                  <p id="role-plan-hint" className="sw-small sw-muted">
                    Forecasts work for any team and proposes needs for the gap.
                  </p>
                </div>
                {err("role") ? (
                  <p className="sw-field-error" role="alert">
                    {err("role")}
                  </p>
                ) : null}
              </fieldset>
              <fieldset className="team-fieldset">
                <legend className="sw-field-label">Roles for a hiring manager</legend>
                {roles.length ? (
                  roles.map((r) => (
                    <label key={r.id} className="sw-check">
                      <input
                        type="checkbox"
                        name="jobIds"
                        value={r.id}
                        defaultChecked={picked.has(r.id)}
                      />
                      <span>{r.title}</span>
                    </label>
                  ))
                ) : (
                  <p className="sw-small sw-muted">No open roles yet.</p>
                )}
                {err("jobs") ? (
                  <p className="sw-field-error" role="alert">
                    {err("jobs")}
                  </p>
                ) : null}
              </fieldset>
              <div>
                <Button type="submit" variant="primary" size="sm">
                  Send invitation
                </Button>
              </div>
            </form>
          </section>
        </aside>
      </div>
    </div>
  );
}
