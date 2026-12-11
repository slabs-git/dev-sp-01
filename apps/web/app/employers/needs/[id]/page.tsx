import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { skillLabel } from "@samepath/members";
import {
  can,
  CLOSE_WITH_LABEL,
  fundingQueue,
  getNeed,
  linkableRoles,
  listTeams,
  MIN_SUPPLY,
  NEED_STATUS_LABEL,
  nextStep,
  supplyFor,
  type NeedEvent,
} from "@samepath/planning";
import { Button } from "@samepath/ui";
import { db } from "@/lib/db";
import { requirePlanning } from "@/lib/planning";
import { EmployerNav } from "../../_components/EmployerNav";
import {
  dayLabel,
  fte,
  LEVEL_OPTIONS,
  monthLabel,
  NeedBadge,
  NeedFields,
  NeedSteps,
  usd,
} from "../../_components/Plan";
import { linkRoleAction, stepNeedAction, updateNeedAction } from "../../plan-actions";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Staffing need", robots: { index: false } };

type Props = {
  params: Promise<{ id: string }>;
  searchParams: Promise<{
    company?: string;
    done?: string;
    error?: string;
    field?: string;
    edit?: string;
  }>;
};

const DONE: Record<string, string> = {
  created: "Need saved.",
  proposed: "Need proposed from the forecast. The team’s manager confirms it next.",
  edited: "Changes saved and added to the history.",
  confirmed: "Confirmed. Finance funds it next.",
  funded: "Funded. A recruiter vets it next.",
  deferred: "Deferred. The note is in the history.",
  vetted: "Vetted. It’s ready to publish as a role.",
  linked: "The role is linked. Its team’s managers were added to review candidates.",
  withdrawn: "Withdrawn. The reason is in the history.",
  filled: "Marked filled.",
  reopened: "Reopened as proposed.",
};

const ACTION_LABEL: Record<string, string> = {
  created: "Stated the need",
  proposed_from_forecast: "Proposed from a forecast",
  edited: "Changed the need",
  confirm: "Confirmed",
  fund: "Funded",
  defer: "Deferred funding",
  vet: "Vetted for recruiting",
  withdraw: "Withdrew",
  fill: "Marked filled",
  reopen: "Reopened",
  role_opened: "Opened a role",
  filled_from_pipeline: "Filled from the pipeline",
};

const FIELD_LABEL: Record<string, string> = {
  title: "Title",
  roleFamily: "Role family",
  level: "Level",
  skills: "Skills",
  fte: "FTE",
  neededBy: "Needed by",
  location: "Location",
  remoteType: "Arrangement",
  closeWith: "Close with",
  salaryMin: "Pay min",
  salaryMax: "Pay max",
  reason: "Why",
};

const shown = (v: unknown) =>
  v === null || v === undefined || v === ""
    ? "none"
    : Array.isArray(v)
      ? v.join(", ") || "none"
      : String(v);

function History({ events }: { events: NeedEvent[] }) {
  return (
    <ol className="need-history">
      {events.map((e) => (
        <li key={e.id}>
          <p>
            <strong>{ACTION_LABEL[e.action] ?? e.action}</strong>
            {e.actorName ? ` · ${e.actorName}` : ""}
            <span className="sw-muted"> · {dayLabel(e.at)}</span>
          </p>
          {e.to ? <p className="sw-small sw-muted">Now: {NEED_STATUS_LABEL[e.to]}</p> : null}
          {e.changes ? (
            <ul className="sw-small">
              {Object.entries(e.changes).map(([k, c]) => (
                <li key={k}>
                  {FIELD_LABEL[k] ?? k}: {shown(c.from)} → {shown(c.to)}
                </li>
              ))}
            </ul>
          ) : null}
          {e.note ? <p className="sw-small need-note">{e.note}</p> : null}
        </li>
      ))}
    </ol>
  );
}

function NoteForm({
  companyId,
  needId,
  action,
  label,
  placeholder,
  required = true,
}: {
  companyId: string;
  needId: string;
  action: string;
  label: string;
  placeholder: string;
  required?: boolean;
}) {
  return (
    <form action={stepNeedAction} className="need-note-form">
      <input type="hidden" name="companyId" value={companyId} />
      <input type="hidden" name="needId" value={needId} />
      <input type="hidden" name="action" value={action} />
      <label className="sw-field-label" htmlFor={`note-${action}`}>
        {label}
      </label>
      <textarea
        id={`note-${action}`}
        name="note"
        className="sw-input textarea"
        rows={2}
        maxLength={1000}
        required={required}
        placeholder={placeholder}
      />
      <div>
        <Button type="submit" variant="secondary" size="sm">
          {label}
        </Button>
      </div>
    </form>
  );
}

export default async function NeedPage({ params, searchParams }: Props) {
  const { id } = await params;
  const sp = await searchParams;
  const { access, membership } = await requirePlanning(sp.company, `/employers/needs/${id}`);
  const companyId = membership.companyId;
  const need = await getNeed(db(), access, id);
  if (!need) notFound();
  const q = `?company=${companyId}`;
  const step = nextStep(access, need);
  const closed = need.status === "filled" || need.status === "withdrawn";
  const editable = can.edit(access, need.teamId) && !closed;
  const [teams, supply, queue, roles] = await Promise.all([
    editable ? listTeams(db(), companyId) : Promise.resolve([]),
    need.skills.length ? supplyFor(db(), companyId, need) : Promise.resolve(null),
    step === "fund" ? fundingQueue(db(), access) : Promise.resolve([]),
    (step === "publish" || need.status === "in_recruiting") && can.publish(access)
      ? linkableRoles(db(), companyId)
      : Promise.resolve([]),
  ]);
  const queued = queue.find((n) => n.id === need.id);
  const err = (field: string) => (sp.error && sp.field === field ? sp.error : undefined);
  const levelLabel = LEVEL_OPTIONS.find((l) => l.value === need.level)?.label ?? need.level;
  const hidden = (
    <>
      <input type="hidden" name="companyId" value={companyId} />
      <input type="hidden" name="needId" value={need.id} />
    </>
  );

  return (
    <div className="sw-container control">
      <EmployerNav companyId={companyId} current="needs" role={access.role} />
      <p className="sw-small">
        <Link href={`/employers/needs${q}`}>All needs</Link>
      </p>
      <header className="control-head need-head">
        <div>
          <p className="sw-label">
            {need.teamName}
            {need.costCenter ? ` · ${need.costCenter}` : ""}
          </p>
          <h1 className="sw-h1">{need.title}</h1>
          <p>
            <NeedBadge status={need.status} />{" "}
            <span className="sw-muted">
              {fte(need.fte)} FTE by {dayLabel(need.neededBy)}
            </span>
          </p>
        </div>
      </header>
      {need.status !== "withdrawn" ? <NeedSteps status={need.status} /> : null}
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

      <div className="control-cols need-cols">
        <div className="control-main">
          <section aria-labelledby="details-h">
            <h2 id="details-h" className="sw-h2">
              The need
            </h2>
            <dl className="need-facts">
              <div>
                <dt>Role family</dt>
                <dd>{need.roleFamily}</dd>
              </div>
              <div>
                <dt>Level</dt>
                <dd>{levelLabel}</dd>
              </div>
              <div>
                <dt>Skills</dt>
                <dd>{need.skills.length ? need.skills.join(", ") : "None named"}</dd>
              </div>
              <div>
                <dt>Where</dt>
                <dd>
                  {need.location ?? "Not set"}
                  {need.remoteType !== "unknown" ? ` · ${need.remoteType}` : ""}
                </dd>
              </div>
              <div>
                <dt>Close the gap with</dt>
                <dd>{CLOSE_WITH_LABEL[need.closeWith]}</dd>
              </div>
              <div>
                <dt>Pay range</dt>
                <dd>
                  {need.salaryMin || need.salaryMax
                    ? `${usd(need.salaryMin)} to ${usd(need.salaryMax)} a year`
                    : "Not set"}
                </dd>
              </div>
              <div>
                <dt>Budget line</dt>
                <dd>
                  {need.budget
                    ? `${monthLabel(need.budget.month)}: ${fte(need.budget.fundedFte)} FTE funded at ${usd(need.budget.costPerFte)} each`
                    : "None yet"}
                </dd>
              </div>
              {need.forecastId ? (
                <div>
                  <dt>Forecast</dt>
                  <dd>
                    <Link href={`/employers/forecasts/${need.forecastId}${q}`}>
                      See the forecast behind it
                    </Link>
                  </dd>
                </div>
              ) : null}
            </dl>
            {need.reason ? <p className="need-reason">{need.reason}</p> : null}
          </section>

          {need.roles.length ? (
            <section aria-labelledby="roles-h">
              <h2 id="roles-h" className="sw-h2">
                Roles <span className="sw-numeric">{need.roles.length}</span>
              </h2>
              <ul className="need-roles">
                {need.roles.map((r) => (
                  <li key={r.id}>
                    <Link href={`/employers/jobs/${r.id}${q}`}>{r.title}</Link>
                    {r.closed ? <span className="sw-muted"> · closed</span> : null}
                  </li>
                ))}
              </ul>
              <p className="sw-small sw-muted">
                {need.hires} of {Math.ceil(need.fte)} hired. Moving a candidate to Hired in a role’s
                pipeline fills the need once enough people are hired.
              </p>
            </section>
          ) : null}

          {editable ? (
            <section id="edit" aria-labelledby="edit-h">
              <details className="need-edit" open={sp.edit === "1"}>
                <summary>
                  <h2 id="edit-h" className="sw-h2">
                    Adjust the need
                  </h2>
                </summary>
                {sp.error && sp.field ? (
                  <p className="sw-field-error" role="alert">
                    {sp.error}
                  </p>
                ) : null}
                <form action={updateNeedAction} className="block-form">
                  {hidden}
                  <NeedFields
                    teams={teams}
                    lockTeam
                    err={err}
                    values={{
                      teamId: need.teamId,
                      title: need.title,
                      roleFamily: need.roleFamily,
                      level: need.level,
                      skills: need.skills.join(", "),
                      fte: String(need.fte),
                      neededBy: need.neededBy,
                      location: need.location ?? "",
                      remoteType: need.remoteType,
                      closeWith: need.closeWith,
                      salaryMin: need.salaryMin ? String(need.salaryMin) : "",
                      salaryMax: need.salaryMax ? String(need.salaryMax) : "",
                      reason: need.reason ?? "",
                    }}
                  />
                  <div className="sw-field">
                    <label htmlFor="edit-note" className="sw-field-label">
                      Note for the history (optional)
                    </label>
                    <input id="edit-note" name="note" className="sw-input" maxLength={1000} />
                  </div>
                  <div>
                    <Button type="submit" variant="primary" size="sm">
                      Save changes
                    </Button>
                  </div>
                </form>
              </details>
            </section>
          ) : null}

          <section aria-labelledby="history-h">
            <h2 id="history-h" className="sw-h2">
              History
            </h2>
            <History events={need.events} />
          </section>
        </div>

        <aside className="control-aside">
          <section id="next" className="side-panel" aria-labelledby="next-h">
            <h2 id="next-h" className="side-title">
              Next step
            </h2>
            {step === "confirm" ? (
              <>
                <p className="sw-small">
                  Confirm the need is real and the details are right. Adjust it first if not.
                </p>
                <form action={stepNeedAction}>
                  {hidden}
                  <input type="hidden" name="action" value="confirm" />
                  <Button type="submit" variant="primary" size="sm">
                    Confirm need
                  </Button>
                </form>
              </>
            ) : step === "fund" ? (
              <>
                <p className="sw-small">
                  {queued?.annualCost != null
                    ? `About ${usd(queued.annualCost)} a year at the team’s loaded cost.`
                    : "No budget on file for this team yet."}{" "}
                  {queued?.headroom != null
                    ? `${fte(queued.headroom)} FTE left on the ${monthLabel(need.neededBy)} line.`
                    : `No budget line for ${monthLabel(need.neededBy)}.`}
                </p>
                <form action={stepNeedAction}>
                  {hidden}
                  <input type="hidden" name="action" value="fund" />
                  <Button type="submit" variant="primary" size="sm">
                    Fund need
                  </Button>
                </form>
                <NoteForm
                  companyId={companyId}
                  needId={need.id}
                  action="defer"
                  label="Defer"
                  placeholder="Why, and until when"
                />
              </>
            ) : step === "vet" ? (
              <>
                <p className="sw-small">
                  Check the role is recruitable as written: title, level, skills, pay and timing.
                </p>
                <form action={stepNeedAction}>
                  {hidden}
                  <input type="hidden" name="action" value="vet" />
                  <Button type="submit" variant="primary" size="sm">
                    Vet for recruiting
                  </Button>
                </form>
              </>
            ) : step === "publish" || (need.status === "in_recruiting" && can.publish(access)) ? (
              <>
                <p className="sw-small">
                  {step === "publish"
                    ? "Publish it as a Samepath role, or link a role you already have open."
                    : "Open another role for this need, or link one."}
                </p>
                <Link
                  href={`/employers/post${q}&need=${need.id}`}
                  className="sw-btn sw-btn-primary sw-btn-sm"
                >
                  Publish as a role
                </Link>
                {roles.length ? (
                  <form action={linkRoleAction} className="need-link-form">
                    {hidden}
                    <label htmlFor="link-job" className="sw-field-label">
                      Or link an open role
                    </label>
                    <select id="link-job" name="jobId" className="sw-select" required>
                      {roles.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.title}
                          {r.location ? ` · ${r.location}` : ""}
                        </option>
                      ))}
                    </select>
                    <Button type="submit" variant="secondary" size="sm">
                      Link role
                    </Button>
                  </form>
                ) : null}
                {need.status === "in_recruiting" ? (
                  <NoteForm
                    companyId={companyId}
                    needId={need.id}
                    action="fill"
                    label="Mark filled"
                    placeholder="Who started, or how it was covered"
                    required={false}
                  />
                ) : null}
              </>
            ) : need.status === "withdrawn" && can.confirm(access, need.teamId) ? (
              <form action={stepNeedAction}>
                {hidden}
                <input type="hidden" name="action" value="reopen" />
                <Button type="submit" variant="secondary" size="sm">
                  Reopen as proposed
                </Button>
              </form>
            ) : (
              <p className="sw-small sw-muted">
                {closed
                  ? `This need is ${NEED_STATUS_LABEL[need.status].toLowerCase()}.`
                  : need.status === "proposed"
                    ? "Waiting for the team’s manager to confirm it."
                    : need.status === "confirmed"
                      ? "Waiting for finance to fund it."
                      : need.status === "funded"
                        ? "Waiting for a recruiter to vet it."
                        : need.status === "vetted"
                          ? "Waiting for a recruiter to publish it."
                          : "In recruiting."}
              </p>
            )}
            {!closed && (can.confirm(access, need.teamId) || can.fund(access)) ? (
              <details className="need-withdraw">
                <summary className="sw-small">Withdraw this need</summary>
                <NoteForm
                  companyId={companyId}
                  needId={need.id}
                  action="withdraw"
                  label="Withdraw"
                  placeholder="Why it’s no longer needed"
                />
              </details>
            ) : null}
          </section>

          {supply ? (
            <section className="side-panel" aria-labelledby="supply-h">
              <h2 id="supply-h" className="side-title">
                Supply on Samepath
              </h2>
              <p className="supply-count sw-numeric">
                {supply.count === null ? `Fewer than ${String(MIN_SUPPLY)}` : supply.count}
              </p>
              <p className="sw-small">
                open-to-work profiles with{" "}
                {supply.skills.map((s) => skillLabel(s)).join(", ") || "these skills"}
                {supply.place ? ` in ${supply.place}` : ""}. A count only: no one is named.
              </p>
            </section>
          ) : null}
        </aside>
      </div>
    </div>
  );
}
