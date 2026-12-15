import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import {
  collaboratorJobIds,
  companyPipeline,
  isStage,
  OPEN_STAGES,
  STAGE_HINT,
  STAGE_LABEL,
  STAGES,
  STALE_DAYS,
  type CompanyPipelineRow,
  type Stage,
} from "@samepath/employers";
import { db } from "@/lib/db";
import { requireMembership } from "@/lib/employer";
import { EmployerNav } from "../_components/EmployerNav";
import { PipelineDrag } from "../_components/PipelineDrag";
import { Avatar, daysLabel, Funnel, PipeCard, StagePill } from "../_components/Ats";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Pipeline", robots: { index: false } };

type Props = {
  searchParams: Promise<{
    company?: string;
    role?: string;
    stage?: string;
    show?: string;
    view?: string;
    done?: string;
    to?: string;
    error?: string;
  }>;
};

/** Who needs a move first: waiting on a reply, then waiting longest, then best fit. */
const byUrgency = (a: CompanyPipelineRow, b: CompanyPipelineRow) =>
  Number(b.awaitingReply) - Number(a.awaitingReply) ||
  Number(b.stale) - Number(a.stale) ||
  b.daysInStage - a.daysInStage ||
  b.candidate.score - a.candidate.score;

export default async function TrackerPage({ searchParams }: Props) {
  const sp = await searchParams;
  const { userId, membership, manages } = await requireMembership(
    sp.company,
    "/employers/pipeline",
  );
  if (membership.role === "finance" || membership.role === "planner")
    redirect(`/employers/needs?company=${membership.companyId}`);
  const companyId = membership.companyId;
  const seats = manages ? null : await collaboratorJobIds(db(), userId, companyId);
  const all = await companyPipeline(db(), companyId, userId, seats ? { jobIds: [...seats] } : {});

  const role = all.roles.some((r) => r.id === sp.role) ? sp.role : undefined;
  const stage: Stage | null = sp.stage && isStage(sp.stage) ? sp.stage : null;
  const attention = sp.show === "attention";
  const list = sp.view === "list";
  const inRole = all.rows.filter((r) => !role || r.job.id === role);
  const funnel = Object.fromEntries(
    STAGES.map((s) => [s, inRole.filter((r) => r.stage === s).length]),
  ) as Record<Stage, number>;
  const rows = inRole
    .filter((r) => !stage || r.stage === stage)
    .filter((r) => !attention || r.awaitingReply || r.stale);
  const needsYou = inRole.filter((r) => r.awaitingReply || r.stale).length;
  const newApplicants = inRole.filter((r) => r.stage === "applied").length;
  const active = inRole.filter((r) => OPEN_STAGES.includes(r.stage)).length;

  const params = (change: Record<string, string | undefined>) => {
    const p = new URLSearchParams({ company: companyId });
    const next = {
      role,
      stage: stage ?? undefined,
      show: attention ? "attention" : undefined,
      view: list ? "list" : undefined,
      ...change,
    };
    for (const [k, v] of Object.entries(next)) if (v) p.set(k, v);
    return `/employers/pipeline?${p.toString()}`;
  };
  // Filters kept across a move, so the board comes back as it was.
  const query = new URLSearchParams(
    Object.entries({
      role,
      stage: stage ?? undefined,
      show: attention ? "attention" : undefined,
      view: list ? "list" : undefined,
    }).filter((e): e is [string, string] => !!e[1]),
  ).toString();
  const notice =
    sp.done === "moved"
      ? `Moved to ${sp.to && Object.values(STAGE_LABEL).includes(sp.to) ? sp.to : "a new stage"}.`
      : undefined;
  const columns = (stage ? [stage] : STAGES).map((s) => ({
    stage: s,
    cards: rows.filter((r) => r.stage === s).sort(byUrgency),
  }));

  return (
    <div className="sw-container control">
      <EmployerNav companyId={companyId} current="pipeline" role={membership.role} />
      <header className="control-head ats-head">
        <div>
          <p className="sw-label">{membership.name}</p>
          <h1 className="sw-h1">Pipeline</h1>
          <p className="sw-muted plan-lede">
            Everyone you’re hiring, across every role, from the moment they apply or you find them
            to the offer.
          </p>
        </div>
        <dl className="ats-stats">
          <div>
            <dt>In play</dt>
            <dd className="sw-numeric">{active}</dd>
          </div>
          <div>
            <dt>New applicants</dt>
            <dd className="sw-numeric">{newApplicants}</dd>
          </div>
          <div data-tone={needsYou ? "alert" : undefined}>
            <dt>Need you</dt>
            <dd className="sw-numeric">{needsYou}</dd>
          </div>
        </dl>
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

      {all.rows.length ? (
        <>
          <Funnel
            counts={funnel}
            current={stage}
            href={(s) => params({ stage: s === stage ? undefined : s })}
          />
          <div className="ats-toolbar">
            <form method="get" action="/employers/pipeline" className="ats-filter">
              <input type="hidden" name="company" value={companyId} />
              {stage ? <input type="hidden" name="stage" value={stage} /> : null}
              {attention ? <input type="hidden" name="show" value="attention" /> : null}
              {list ? <input type="hidden" name="view" value="list" /> : null}
              <label htmlFor="role-filter" className="sw-visually-hidden">
                Role
              </label>
              <select id="role-filter" name="role" className="sw-input" defaultValue={role ?? ""}>
                <option value="">All roles ({all.roles.length})</option>
                {all.roles.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.title} ({r.active} in play)
                  </option>
                ))}
              </select>
              <button type="submit" className="sw-btn sw-btn-secondary sw-btn-sm">
                Show
              </button>
            </form>
            <nav aria-label="Narrow the pipeline" className="seg">
              <Link
                href={params({ show: undefined })}
                aria-current={attention ? undefined : "page"}
              >
                Everyone
              </Link>
              <Link
                href={params({ show: "attention" })}
                aria-current={attention ? "page" : undefined}
              >
                Needs you <span className="sw-numeric">{needsYou}</span>
              </Link>
            </nav>
            <nav aria-label="Layout" className="seg">
              <Link href={params({ view: undefined })} aria-current={list ? undefined : "page"}>
                Board
              </Link>
              <Link href={params({ view: "list" })} aria-current={list ? "page" : undefined}>
                List
              </Link>
            </nav>
            {stage || role || attention ? (
              <Link
                href={params({ stage: undefined, role: undefined, show: undefined })}
                className="sw-small"
              >
                Clear filters
              </Link>
            ) : null}
          </div>

          {!rows.length ? (
            <p className="all-clear">
              <span aria-hidden="true">✓</span>{" "}
              {attention
                ? "Nobody is waiting on you. Every candidate has moved in the last week."
                : "Nobody here with these filters."}
            </p>
          ) : list ? (
            <div className="ats-table-wrap">
              <table className="ats-table">
                <caption className="sw-visually-hidden">Candidates</caption>
                <thead>
                  <tr>
                    <th scope="col">Candidate</th>
                    <th scope="col">Role</th>
                    <th scope="col">Stage</th>
                    <th scope="col">In stage</th>
                    <th scope="col">Fit</th>
                    <th scope="col">Came from</th>
                  </tr>
                </thead>
                <tbody>
                  {[...rows].sort(byUrgency).map((r) => (
                    <tr
                      key={`${r.job.id}-${r.candidate.userId}`}
                      data-stale={r.stale ? "true" : undefined}
                    >
                      <td>
                        <span className="ats-who">
                          <Avatar
                            name={r.candidate.name}
                            initials={r.candidate.initials}
                            size="sm"
                          />
                          <Link
                            href={`/employers/jobs/${r.job.id}/candidates/${r.candidate.userId}?company=${companyId}`}
                          >
                            {r.candidate.name}
                          </Link>
                        </span>
                      </td>
                      <td>
                        <Link href={`/employers/jobs/${r.job.id}/pipeline?company=${companyId}`}>
                          {r.job.title}
                        </Link>
                      </td>
                      <td>
                        <StagePill stage={r.stage} />
                      </td>
                      <td className="sw-numeric">
                        <span className="ats-age" data-stale={r.stale ? "true" : undefined}>
                          {daysLabel(r.daysInStage)}
                        </span>
                      </td>
                      <td className="sw-numeric">
                        {r.candidate.hidden ? "–" : `${String(r.candidate.score)}%`}
                      </td>
                      <td>{r.source === "applied" ? "Applied" : "Sourced"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <>
              {manages ? (
                <p className="sw-small sw-muted pipe-hint">
                  Drag a card to another column to move it, or use the menu on the card. Cards
                  waiting more than {STALE_DAYS} days in one stage are marked.
                </p>
              ) : null}
              <PipelineDrag>
                <div className="pipe ats-board">
                  {columns.map((col) => (
                    <section
                      key={col.stage}
                      className="pipe-col"
                      data-stage={col.stage}
                      aria-labelledby={`stage-${col.stage}`}
                    >
                      <h2 id={`stage-${col.stage}`} className="pipe-col-title">
                        {STAGE_LABEL[col.stage]}{" "}
                        <span className="sw-numeric">{col.cards.length}</span>
                      </h2>
                      <p className="pipe-col-hint">{STAGE_HINT[col.stage]}</p>
                      {col.cards.length ? (
                        <ul className="pipe-cards">
                          {col.cards.map((card) => (
                            <PipeCard
                              key={`${card.job.id}-${card.candidate.userId}`}
                              card={card}
                              jobId={card.job.id}
                              companyId={companyId}
                              manages={manages}
                              from="tracker"
                              query={query}
                              jobTitle={role ? undefined : card.job.title}
                            />
                          ))}
                        </ul>
                      ) : (
                        <p className="pipe-empty">Nobody here</p>
                      )}
                    </section>
                  ))}
                </div>
              </PipelineDrag>
            </>
          )}
        </>
      ) : (
        <div className="empty-panel ats-empty">
          <p className="sw-body-strong">Your pipeline is empty.</p>
          <p className="sw-muted">
            {manages
              ? "Post a role that takes applications on samepath and applicants land here at “Applied”. You can also shortlist open-to-work people from any role’s matches."
              : "When a recruiter adds people to the roles you review, they show up here."}
          </p>
          {manages ? (
            <div className="sw-row">
              <Link
                href={`/employers/post?company=${companyId}`}
                className="sw-btn sw-btn-primary sw-btn-md"
              >
                Post a job
              </Link>
              <Link
                href={`/employers/candidates?company=${companyId}`}
                className="sw-btn sw-btn-secondary sw-btn-md"
              >
                Find candidates
              </Link>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}
