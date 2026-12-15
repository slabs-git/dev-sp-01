import type { Metadata } from "next";
import Link from "next/link";
import {
  companyListings,
  DECLINE_REASON_LABEL,
  declineReasons,
  inviteStats,
  listTemplates,
  TEMPLATE_LIMIT,
  type InviteStats,
} from "@samepath/employers";
import { Button, Input } from "@samepath/ui";
import { db } from "@/lib/db";
import { requireCompanyFeature } from "@/lib/billing";
import { requireManager } from "@/lib/employer";
import { deleteTemplateAction, saveTemplateAction } from "../actions";
import { EmployerNav } from "../_components/EmployerNav";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Outreach", robots: { index: false } };

type Props = { searchParams: Promise<Record<string, string | undefined>> };

const pct = (r: number | null) => (r === null ? "–" : `${String(Math.round(r * 100))}%`);
const hours = (h: number | null) =>
  h === null ? "–" : h < 24 ? `${String(Math.max(1, h))} h` : `${String(Math.round(h / 24))} d`;

export default async function OutreachPage({ searchParams }: Props) {
  const sp = await searchParams;
  const { membership } = await requireManager(sp.company, "/employers/outreach");
  await requireCompanyFeature(membership.companyId, "candidates", "/employers/outreach");
  const companyId = membership.companyId;
  const [overall, reasons, templates, listings] = await Promise.all([
    inviteStats(db(), companyId),
    declineReasons(db(), companyId),
    listTemplates(db(), companyId),
    companyListings(db(), companyId),
  ]);
  const roles = (
    await Promise.all(
      listings
        .filter((l) => l.status !== "removed")
        .map(async (l) => ({ l, s: await inviteStats(db(), companyId, { jobId: l.id }) })),
    )
  ).filter((r) => r.s.sent > 0);
  const q = `?company=${companyId}`;
  const totalReasons = reasons.reduce((n, r) => n + r.count, 0);
  const err = (f: string) => (sp.error && sp.field === f ? sp.error : undefined);
  const vsSite =
    overall.responseRate !== null && overall.siteResponseRate
      ? overall.responseRate - overall.siteResponseRate
      : null;

  return (
    <div className="sw-container control">
      <EmployerNav companyId={companyId} current="outreach" role={membership.role} />
      <header className="control-head">
        <div>
          <h1 className="sw-h1">Outreach</h1>
          <p className="sw-muted team-lede">
            How your invites land over the last 90 days, and the notes your team reuses.
          </p>
        </div>
      </header>
      {sp.done === "template" ? (
        <p className="notice" role="status">
          Template saved. Pick it when you invite someone.
        </p>
      ) : sp.done === "deleted" ? (
        <p className="notice" role="status">
          Template deleted.
        </p>
      ) : null}

      <section aria-labelledby="ov-h" className="dashboard-section">
        <h2 id="ov-h" className="sw-label">
          Last 90 days
        </h2>
        <div className="kpis">
          <Metric
            label="Invites sent"
            value={String(overall.sent)}
            note={`${String(overall.viewed)} opened on samepath`}
          />
          <Metric
            label="Response rate"
            value={pct(overall.responseRate)}
            note={
              vsSite === null
                ? "Replied either way"
                : `${vsSite >= 0 ? "Above" : "Below"} the samepath average of ${pct(overall.siteResponseRate)}`
            }
          />
          <Metric
            label="Interested"
            value={String(overall.interested)}
            note={`${String(overall.declined)} said not right now`}
          />
          <Metric
            label="Typical reply time"
            value={hours(overall.medianReplyHours)}
            note={
              overall.medianReplyHours === null
                ? "Shown after 3 replies"
                : "From invite to their answer"
            }
          />
        </div>
      </section>

      <div className="control-cols">
        <div className="control-main team-main">
          <section aria-labelledby="roles-h">
            <h2 id="roles-h" className="sw-h2">
              By role
            </h2>
            {roles.length ? (
              <div className="table-box">
                <table className="data-table outreach-table">
                  <thead>
                    <tr>
                      <th scope="col">Role</th>
                      <th scope="col">Sent</th>
                      <th scope="col">Opened</th>
                      <th scope="col">Interested</th>
                      <th scope="col">Not now</th>
                      <th scope="col">Response</th>
                    </tr>
                  </thead>
                  <tbody>
                    {roles.map(({ l, s }) => (
                      <RoleRow key={l.id} id={l.id} title={l.title} s={s} q={q} />
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="empty-panel">
                <p className="sw-body-strong">No invites in the last 90 days.</p>
                <p className="sw-muted">
                  Invite open-to-work people from a role’s matches or from{" "}
                  <Link href={`/employers/candidates${q}`}>Find candidates</Link>, and their replies
                  show up here.
                </p>
              </div>
            )}
          </section>

          <section aria-labelledby="why-h">
            <h2 id="why-h" className="sw-h2">
              Why people said not right now
            </h2>
            <p className="sw-small sw-muted">
              Candidates can say why when they turn down an invite. You see totals only, never who.
            </p>
            {reasons.length ? (
              <ul className="reasons">
                {reasons.map((r) => (
                  <li key={r.reason}>
                    <span className="reason-label">{DECLINE_REASON_LABEL[r.reason]}</span>
                    <span className="reason-bar" aria-hidden="true">
                      <span
                        style={{ width: `${String(Math.round((r.count / totalReasons) * 100))}%` }}
                      />
                    </span>
                    <span className="sw-numeric">{r.count}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="sw-muted">No reasons given yet.</p>
            )}
          </section>
        </div>

        <aside className="control-aside">
          <section id="templates" className="side-panel" aria-labelledby="tpl-h">
            <h2 id="tpl-h" className="side-title">
              Invite templates{" "}
              <span className="sw-numeric">
                {templates.length}/{TEMPLATE_LIMIT}
              </span>
            </h2>
            {templates.length ? (
              <ul className="templates">
                {templates.map((t) => (
                  <li key={t.id}>
                    <p className="sw-body-strong">{t.title}</p>
                    <p className="sw-small template-body">{t.body}</p>
                    <form action={deleteTemplateAction}>
                      <input type="hidden" name="companyId" value={companyId} />
                      <input type="hidden" name="id" value={t.id} />
                      <button
                        type="submit"
                        className="link-button"
                        aria-label={`Delete ${t.title}`}
                      >
                        Delete
                      </button>
                    </form>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="sw-small sw-muted">None yet. Shared by everyone on your team.</p>
            )}
            <form action={saveTemplateAction} className="note-form">
              <input type="hidden" name="companyId" value={companyId} />
              <Input
                id="tpl-title"
                name="title"
                label="Name"
                maxLength={60}
                required
                defaultValue={sp.title ?? ""}
                error={err("title")}
              />
              <label htmlFor="tpl-body" className="sw-field-label">
                Note
              </label>
              <textarea
                id="tpl-body"
                name="body"
                className="sw-input textarea"
                rows={4}
                maxLength={500}
                required
                aria-describedby="tpl-hint"
                aria-invalid={err("body") ? true : undefined}
              />
              <p id="tpl-hint" className="sw-small sw-muted">
                {"{first_name}"}, {"{role}"} and {"{company}"} are filled in for each person.
              </p>
              {err("body") ? (
                <p className="sw-field-error" role="alert">
                  {err("body")}
                </p>
              ) : null}
              <div>
                <Button type="submit" variant="secondary" size="sm">
                  Save template
                </Button>
              </div>
            </form>
          </section>
        </aside>
      </div>
    </div>
  );
}

function Metric({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div className="metric">
      <p className="metric-label">{label}</p>
      <p className="metric-value sw-numeric">{value}</p>
      <p className="metric-note">{note}</p>
    </div>
  );
}

function RoleRow({ id, title, s, q }: { id: string; title: string; s: InviteStats; q: string }) {
  return (
    <tr>
      <th scope="row">
        <Link href={`/employers/jobs/${id}/pipeline${q}`}>{title}</Link>
      </th>
      <td className="sw-numeric">{s.sent}</td>
      <td className="sw-numeric">{s.viewed}</td>
      <td className="sw-numeric">{s.interested}</td>
      <td className="sw-numeric">{s.declined}</td>
      <td className="sw-numeric">{pct(s.responseRate)}</td>
    </tr>
  );
}
