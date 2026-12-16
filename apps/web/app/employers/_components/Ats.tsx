import {
  NEXT_STAGE,
  STAGE_LABEL,
  STAGES,
  type PipelineCard,
  type Stage,
} from "@samepath/employers";
import { fitLine, PROOF_LABEL, skillLabel, type ProofLevel } from "@samepath/members";
import { Button } from "@samepath/ui";
import Link from "next/link";
import { moveCandidateAction } from "../actions";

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

/** How a person is named while a role's board is skills-first: steady, and says nothing about them. */
export const quietName = (userId: string) =>
  `Candidate ${userId.replace(/-/g, "").slice(0, 4).toUpperCase()}`;

/** One skill with how well it's backed: a dot per level, and the level in words for screen readers. */
export function ProofChip({ skill, level }: { skill: string; level: ProofLevel | null }) {
  return (
    <li className="proof-chip" data-level={level ?? "missing"}>
      <span className="proof-dot" aria-hidden="true" />
      {skillLabel(skill)}
      <span className="sw-visually-hidden">
        {level ? ` (${PROOF_LABEL[level].toLowerCase()})` : " (not on profile)"}
      </span>
    </li>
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
  skillsFirst = false,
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
  /** Lead with skills and proof; the name waits on the candidate page. */
  skillsFirst?: boolean;
}) {
  const c = card.candidate;
  const wanted = [...c.matched, ...c.missing];
  const who = skillsFirst && !c.hidden ? quietName(c.userId) : c.name;
  const oneAway = !c.hidden && c.missing.length === 1 && wanted.length >= 2;
  const href = `/employers/jobs/${jobId}/candidates/${c.userId}?company=${companyId}`;
  const next = NEXT_STAGE[card.stage];
  return (
    <li
      className="pipe-card"
      data-waiting={card.awaitingReply ? "true" : undefined}
      data-stale={card.stale ? "true" : undefined}
      draggable={manages ? true : undefined}
      data-name={who}
      data-one-away={oneAway ? "true" : undefined}
    >
      <div className="pipe-card-head">
        {skillsFirst && !c.hidden ? (
          <Avatar name={c.userId} initials="" size="sm" />
        ) : (
          <Avatar name={c.name} initials={c.initials} size="sm" />
        )}
        <div className="pipe-card-who">
          <Link href={href} className="pipe-card-name">
            {who}
          </Link>
          {jobTitle ? (
            <span className="pipe-card-role">{jobTitle}</span>
          ) : c.hidden || skillsFirst ? null : (
            <span className="pipe-card-headline">{c.headline || "No headline yet"}</span>
          )}
        </div>
        {c.hidden || !wanted.length ? null : (
          <span
            className="pipe-card-score sw-numeric"
            data-strong={c.score >= 50 ? "true" : undefined}
            title="Skills the role needs that they show"
          >
            {c.matched.length}/{wanted.length}
          </span>
        )}
      </div>
      {c.hidden || !wanted.length ? null : (
        <div className="pipe-card-fit">
          <p className="pipe-card-fitline">
            {fitLine({ wanted, matched: c.matched, proven: c.proven })}
          </p>
          {wanted.length <= 6 ? (
            <ul className="proof-chips" aria-label={`Skills this role needs, for ${who}`}>
              {c.matched.map((s) => (
                <ProofChip key={s} skill={s} level={c.levels[s] ?? "stated"} />
              ))}
              {c.missing.map((s) => (
                <ProofChip key={s} skill={s} level={null} />
              ))}
            </ul>
          ) : null}
          {oneAway ? (
            <p className="pipe-card-away">One skill away: {skillLabel(c.missing[0] ?? "")}</p>
          ) : null}
        </div>
      )}
      <p className="pipe-card-tags">
        {card.source === "applied" ? null : (
          <span className="ats-source" data-source={card.source}>
            Sourced
          </span>
        )}
        <span
          className="ats-age sw-numeric"
          data-stale={card.stale ? "true" : undefined}
          title="Time in this stage"
        >
          {card.stale ? "Waiting " : ""}
          {daysLabel(card.daysInStage)}
        </span>
        {card.passReason ? <span className="ats-reason">{card.passReason}</span> : null}
        {card.awaitingReply ? (
          <Link href={`${href}#conversation`} className="ats-reason">
            Replied, waiting on you
          </Link>
        ) : null}
      </p>
      {manages && next ? (
        <form action={moveCandidateAction} className="pipe-move">
          <input type="hidden" name="companyId" value={companyId} />
          <input type="hidden" name="jobId" value={jobId} />
          <input type="hidden" name="userId" value={c.userId} />
          <input type="hidden" name="from" value={from} />
          {query ? <input type="hidden" name="query" value={query} /> : null}
          {/* Named only when a card is dropped on a column (see PipelineDrag). */}
          <input type="hidden" data-drop-stage="" />
          <Button type="submit" name="stage" value={next} variant="secondary" size="sm">
            <span className="sw-visually-hidden">Move {who} to </span>
            {STAGE_LABEL[next]} <span aria-hidden="true">→</span>
          </Button>
          <Button
            type="submit"
            name="stage"
            value="passed"
            variant="quiet"
            size="sm"
            aria-label={`Pass on ${who}`}
          >
            Pass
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
