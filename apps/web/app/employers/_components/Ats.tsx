import { STAGE_LABEL, STAGES, type PipelineCard, type Stage } from "@samepath/employers";
import { Button } from "@samepath/ui";
import Link from "next/link";
import { moveCandidateAction } from "../actions";
import { CandidateStatus } from "./CandidateCard";
import { Thumb } from "./Thumb";

/** A steady hue per person, so the same candidate always wears the same colour. */
const hueOf = (s: string) => {
  let h = 0;
  for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return h;
};

export function Avatar({
  name,
  initials,
  size = "md",
}: {
  name: string;
  initials: string;
  size?: "sm" | "md" | "lg";
}) {
  return (
    <span
      className={`ats-avatar ats-avatar-${size}`}
      style={{ "--h": String(hueOf(name)) } as React.CSSProperties}
      aria-hidden="true"
    >
      {initials || "?"}
    </span>
  );
}

export function StagePill({ stage }: { stage: Stage }) {
  return (
    <span className="ats-pill" data-stage={stage}>
      {STAGE_LABEL[stage]}
    </span>
  );
}

export const daysLabel = (d: number) =>
  d === 0 ? "Today" : d === 1 ? "1 day" : `${String(d)} days`;

/** One person on a board: who, how they fit, how long they've waited, and the team's view. */
export function PipeCard({
  card,
  jobId,
  companyId,
  manages,
  from,
  query,
  jobTitle,
}: {
  card: PipelineCard;
  jobId: string;
  companyId: string;
  manages: boolean;
  /** Where the move form returns to: this role's board, or the company tracker. */
  from: "pipeline" | "tracker";
  /** The tracker's filters, kept across a move. */
  query?: string;
  /** Shown on the company tracker, where cards from several roles share a column. */
  jobTitle?: string | undefined;
}) {
  const c = card.candidate;
  const href = `/employers/jobs/${jobId}/candidates/${c.userId}?company=${companyId}`;
  const formId = `move-${jobId.slice(0, 8)}-${c.userId}`;
  return (
    <li
      className="pipe-card"
      data-waiting={card.awaitingReply ? "true" : undefined}
      data-stale={card.stale ? "true" : undefined}
      draggable={manages ? true : undefined}
      data-name={c.name}
    >
      <div className="pipe-card-head">
        <Avatar name={c.name} initials={c.initials} size="sm" />
        <div className="pipe-card-who">
          <Link href={href} className="pipe-card-name">
            {c.name}
          </Link>
          {jobTitle ? (
            <span className="pipe-card-role">{jobTitle}</span>
          ) : c.hidden ? null : (
            <span className="pipe-card-headline">{c.headline || "No headline yet"}</span>
          )}
        </div>
        {c.hidden ? null : (
          <span
            className="pipe-card-score sw-numeric"
            data-strong={c.score >= 50 ? "true" : undefined}
            title="Share of the role’s skills they have"
          >
            {c.score}%
          </span>
        )}
      </div>
      <p className="pipe-card-tags">
        <span className="ats-source" data-source={card.source}>
          {card.source === "applied" ? "Applied" : "Sourced"}
        </span>
        <span
          className="ats-age sw-numeric"
          data-stale={card.stale ? "true" : undefined}
          title="Time in this stage"
        >
          {card.stale ? "Waiting " : ""}
          {daysLabel(card.daysInStage)}
        </span>
        {card.passReason ? <span className="ats-reason">{card.passReason}</span> : null}
      </p>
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
          <input type="hidden" name="from" value={from} />
          {query ? <input type="hidden" name="query" value={query} /> : null}
          <label className="sw-visually-hidden" htmlFor={formId}>
            Move {c.name} to
          </label>
          <select
            id={formId}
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

/** Counts per stage as one strip; each stage links to a filtered view when `href` is given. */
export function Funnel({
  counts,
  href,
  current,
}: {
  counts: Record<Stage, number>;
  href?: (stage: Stage) => string;
  current?: Stage | null;
}) {
  const open = STAGES.filter((s) => s !== "passed");
  const max = Math.max(1, ...open.map((s) => counts[s]));
  return (
    <ol className="ats-funnel" aria-label="People at each stage">
      {STAGES.map((s) => {
        const body = (
          <>
            <span className="ats-funnel-n sw-numeric">{counts[s]}</span>
            <span className="ats-funnel-label">{STAGE_LABEL[s]}</span>
            {s === "passed" ? null : (
              <span className="ats-funnel-bar" aria-hidden="true">
                <span style={{ width: `${String(Math.round((counts[s] / max) * 100))}%` }} />
              </span>
            )}
          </>
        );
        return (
          <li key={s} data-stage={s} className={s === current ? "is-current" : undefined}>
            {href ? (
              <Link href={href(s)} aria-current={s === current ? "true" : undefined}>
                {body}
              </Link>
            ) : (
              <span>{body}</span>
            )}
          </li>
        );
      })}
    </ol>
  );
}
