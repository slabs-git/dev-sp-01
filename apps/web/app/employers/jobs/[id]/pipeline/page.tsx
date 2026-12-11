import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Link from "next/link";
import {
  jobPipeline,
  roleSummary,
  STAGE_LABEL,
  STAGES,
  type PipelineCard,
} from "@samepath/employers";
import { Button } from "@samepath/ui";
import { db } from "@/lib/db";
import { requireJobAccess } from "@/lib/employer";
import { moveCandidateAction } from "../../../actions";
import { CandidateStatus } from "../../../_components/CandidateCard";
import { needForRole } from "@samepath/planning";
import { RoleHeader } from "../../../_components/RoleHeader";
import { Thumb } from "../../../_components/Thumb";
import { PipelineDrag } from "../../../_components/PipelineDrag";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Pipeline", robots: { index: false } };

type Props = {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ company?: string; done?: string; to?: string; error?: string }>;
};

const STAGE_HINT: Record<(typeof STAGES)[number], string> = {
  shortlisted: "Worth a closer look",
  contacted: "Invited to apply",
  interviewing: "In your process",
  hired: "Offer accepted",
  passed: "Not this time",
};

export default async function PipelinePage({ params, searchParams }: Props) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const { userId, membership, access } = await requireJobAccess(
    sp.company,
    id,
    `/employers/jobs/${id}/pipeline`,
  );
  const [role, columns] = await Promise.all([
    roleSummary(db(), membership.companyId, id),
    jobPipeline(db(), membership.companyId, id, userId),
  ]);
  if (!role || !columns) notFound();
  const q = `?company=${membership.companyId}`;
  const total = columns.reduce((n, c) => n + c.cards.length, 0);
  const active = columns
    .filter((c) => c.stage !== "hired" && c.stage !== "passed")
    .reduce((n, c) => n + c.cards.length, 0);
  const waiting = columns.flatMap((c) => c.cards).filter((c) => c.awaitingReply).length;
  const notice =
    sp.done === "moved"
      ? `Moved to ${sp.to && Object.values(STAGE_LABEL).includes(sp.to) ? sp.to : "a new stage"}.`
      : sp.done === "removed"
        ? "Removed from the pipeline."
        : undefined;

  return (
    <div className="sw-container control">
      <RoleHeader
        role={role}
        company={{ id: membership.companyId, name: membership.name }}
        tab="pipeline"
        access={access}
        need={await needForRole(db(), membership.companyId, id)}
        pipelineCount={active}
      />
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

      {total ? (
        <>
          {access === "manage" ? (
            <p className="pipe-export sw-small">
              <a href={`/employers/jobs/${id}/pipeline/export${q}`} download>
                Download as CSV
              </a>{" "}
              <span className="sw-muted">
                for your hiring system. Emails are included only for people who chose to share them.
              </span>
            </p>
          ) : null}
          <p className="sw-small sw-muted pipe-summary">
            {active} in play
            {waiting
              ? ` · ${String(waiting)} ${waiting === 1 ? "is" : "are"} waiting on a reply from you`
              : ""}
            . Only your team sees this page. Candidates never see their stage, notes or votes.
          </p>
          {access === "manage" ? (
            <p className="sw-small sw-muted pipe-hint">
              Drag a card to another column to move it, or use the menu on the card.
            </p>
          ) : null}
          <PipelineDrag>
            <div className="pipe">
              {columns.map((col) => (
                <section
                  key={col.stage}
                  className="pipe-col"
                  data-stage={col.stage}
                  aria-labelledby={`stage-${col.stage}`}
                >
                  <h2 id={`stage-${col.stage}`} className="pipe-col-title">
                    {col.label} <span className="sw-numeric">{col.cards.length}</span>
                  </h2>
                  <p className="pipe-col-hint">{STAGE_HINT[col.stage]}</p>
                  {col.cards.length ? (
                    <ul className="pipe-cards">
                      {col.cards.map((card) => (
                        <PipeCard
                          key={card.candidate.userId}
                          card={card}
                          jobId={id}
                          companyId={membership.companyId}
                          manages={access === "manage"}
                        />
                      ))}
                    </ul>
                  ) : (
                    <p className="pipe-empty">Nobody here yet</p>
                  )}
                </section>
              ))}
            </div>
          </PipelineDrag>
        </>
      ) : (
        <div className="empty-panel">
          <p className="sw-body-strong">Nobody in the pipeline yet.</p>
          <p className="sw-muted">
            {access === "manage"
              ? "Shortlist people from the matches, or invite them to apply, and they land here. Move them along as your process does, and ask your team what they think."
              : "When a recruiter shortlists someone for this role they’ll show up here for your thumbs up or down."}
          </p>
          <div>
            <Link
              href={`/employers/jobs/${id}${q}#candidates`}
              className="sw-btn sw-btn-secondary sw-btn-md"
            >
              See the matches
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}

function PipeCard({
  card,
  jobId,
  companyId,
  manages,
}: {
  card: PipelineCard;
  jobId: string;
  companyId: string;
  manages: boolean;
}) {
  const c = card.candidate;
  const href = `/employers/jobs/${jobId}/candidates/${c.userId}?company=${companyId}`;
  return (
    <li
      className="pipe-card"
      data-waiting={card.awaitingReply ? "true" : undefined}
      draggable={manages ? true : undefined}
      data-name={c.name}
    >
      <div className="pipe-card-head">
        <Link href={href} className="pipe-card-name">
          {c.name}
        </Link>
        {c.hidden ? null : <span className="pipe-card-score sw-numeric">{c.score}%</span>}
      </div>
      {c.hidden ? null : <p className="pipe-card-headline">{c.headline || "No headline yet"}</p>}
      <p className="pipe-card-meta">
        {card.awaitingReply ? (
          <Link href={`${href}#conversation`} className="cand-flag is-terracotta">
            Replied, waiting on you
          </Link>
        ) : (
          <CandidateStatus c={c} />
        )}
        <span className="pipe-card-votes">
          <Thumb dir="up" />
          <span className="sw-numeric">{card.votes.up}</span>
          <span className="sw-visually-hidden"> thumbs up, </span>
          <Thumb dir="down" />
          <span className="sw-numeric">{card.votes.down}</span>
          <span className="sw-visually-hidden"> thumbs down</span>
        </span>
        {card.notes ? (
          <span>
            <span className="sw-numeric">{card.notes}</span> {card.notes === 1 ? "note" : "notes"}
          </span>
        ) : null}
      </p>
      {manages ? (
        <form action={moveCandidateAction} className="pipe-move">
          <input type="hidden" name="companyId" value={companyId} />
          <input type="hidden" name="jobId" value={jobId} />
          <input type="hidden" name="userId" value={c.userId} />
          <input type="hidden" name="from" value="pipeline" />
          <label className="sw-visually-hidden" htmlFor={`move-${c.userId}`}>
            Move {c.name} to
          </label>
          <select
            id={`move-${c.userId}`}
            name="stage"
            className="sw-input pipe-move-select"
            defaultValue={card.stage}
          >
            {STAGES.map((s) => (
              <option key={s} value={s}>
                {STAGE_LABEL[s]}
              </option>
            ))}
          </select>
          <Button type="submit" variant="secondary" size="sm" aria-label={`Move ${c.name}`}>
            Move
          </Button>
        </form>
      ) : null}
    </li>
  );
}
