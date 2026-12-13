import { RARITY_LABEL, skillLabel } from "@samepath/members";
import { STAGE_LABEL, type CandidateMatch, type InviteTemplate } from "@samepath/employers";
import { Button } from "@samepath/ui";
import Link from "next/link";
import { inviteCandidateAction, shortlistAction } from "../actions";

const WORK: Record<CandidateMatch["workPref"], string> = {
  remote: "Wants remote",
  hybrid: "Open to hybrid",
  onsite: "Prefers on-site",
  unknown: "Any arrangement",
};

const activeLabel = (d: Date) => {
  const days = Math.floor((Date.now() - d.getTime()) / 86_400_000);
  return days < 1
    ? "Today"
    : days < 7
      ? "This week"
      : days < 31
        ? "This month"
        : "Over a month ago";
};

/** Where things stand with this person, in a few words. */
export function CandidateStatus({ c }: { c: CandidateMatch }) {
  if (c.hidden) return <span className="cand-flag is-quiet">No longer open to work</span>;
  if (c.interested) return <span className="cand-flag is-fern">Interested</span>;
  if (c.declined) return <span className="cand-flag is-quiet">Not interested</span>;
  if (c.invited) return <span className="cand-flag">Invited</span>;
  if (c.isNew) return <span className="cand-flag is-ochre">New</span>;
  return null;
}

/** The skills a listing asks for, split into what the person has and what's not on their profile. */
export function SkillMatch({ c }: { c: CandidateMatch }) {
  return (
    <ul className="cand-skills" aria-label="Skills the listing asks for">
      {c.matched.map((s) => (
        <li key={s} className="has">
          <span aria-hidden="true">✓</span> {skillLabel(s)}
          <span className="sw-visually-hidden"> (has it)</span>
        </li>
      ))}
      {c.missing.map((s) => (
        <li key={s} className="lacks">
          {skillLabel(s)}
          <span className="sw-visually-hidden"> (not on profile)</span>
        </li>
      ))}
    </ul>
  );
}

export function CandidateFacts({ c }: { c: CandidateMatch }) {
  return (
    <dl className="cand-facts">
      <div>
        <dt>Profile</dt>
        <dd>
          <span className={`cand-tier tier-${c.tier}`}>{RARITY_LABEL[c.tier]}</span>{" "}
          <span className="sw-numeric">{c.strength}/100</span>
        </dd>
      </div>
      <div>
        <dt>Verified</dt>
        <dd>
          {c.verified
            ? `${String(c.verified)} ${c.verified === 1 ? "proof" : "proofs"}`
            : "Not yet"}
        </dd>
      </div>
      <div>
        <dt>Active</dt>
        <dd>{activeLabel(c.activeAt)}</dd>
      </div>
      <div>
        <dt>Work</dt>
        <dd>
          {WORK[c.workPref]}
          {c.locations.length ? ` · ${c.locations.join(", ")}` : ""}
        </dd>
      </div>
    </dl>
  );
}

export function ScoreDial({ score }: { score: number }) {
  return (
    <div className="cand-score">
      <span className="cand-score-n sw-numeric">{score}%</span>
      <span className="cand-score-bar" aria-hidden="true">
        <span style={{ width: `${String(score)}%` }} />
      </span>
      <span className="cand-score-label">skill match</span>
    </div>
  );
}

/** The invite form, folded away until asked for. */
export function InviteForm({
  c,
  companyId,
  jobId,
  from,
  templates,
}: {
  c: CandidateMatch;
  companyId: string;
  jobId: string;
  from: "matches" | "candidate";
  templates: InviteTemplate[];
}) {
  return (
    <details className="cand-invite">
      <summary className="sw-btn sw-btn-primary sw-btn-sm">Invite to apply</summary>
      <form action={inviteCandidateAction} className="cand-invite-form">
        <input type="hidden" name="companyId" value={companyId} />
        <input type="hidden" name="jobId" value={jobId} />
        <input type="hidden" name="userId" value={c.userId} />
        <input type="hidden" name="from" value={from} />
        {templates.length ? (
          <>
            <label htmlFor={`tpl-${c.userId}`} className="sw-field-label">
              Start from a template
            </label>
            <select id={`tpl-${c.userId}`} name="templateId" className="sw-input">
              <option value="">No template</option>
              {templates.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.title}
                </option>
              ))}
            </select>
          </>
        ) : null}
        <label htmlFor={`note-${c.userId}`} className="sw-field-label">
          A short note (optional)
        </label>
        <textarea
          id={`note-${c.userId}`}
          name="note"
          className="sw-input textarea"
          rows={3}
          maxLength={500}
          placeholder={
            c.name.includes("member")
              ? "What caught your eye about their work?"
              : `What caught your eye about ${c.name.split(" ")[0] ?? "their"}’s work?`
          }
        />
        {templates.length ? (
          <p className="sw-small sw-muted">
            A note you write here is sent instead of the template.
          </p>
        ) : null}
        <p className="sw-small sw-muted">
          We email them for you. If they reply that they’re interested, you can message each other
          here. You won’t see their address unless they apply.
        </p>
        <div>
          <Button type="submit" variant="primary" size="sm">
            Send invite to {c.name}
          </Button>
        </div>
      </form>
    </details>
  );
}

/**
 * One open-to-work candidate for a job. Skills first: what they have that the listing asks for,
 * then how complete and verified their profile is. No photo and no salary, by design.
 */
export function CandidateCard({
  c,
  companyId,
  jobId,
  canInvite,
  manages,
  templates,
}: {
  c: CandidateMatch;
  companyId: string;
  jobId: string;
  canInvite: boolean;
  /** Owners and recruiters act on candidates; hiring managers look. */
  manages: boolean;
  templates: InviteTemplate[];
}) {
  const detail = `/employers/jobs/${jobId}/candidates/${c.userId}?company=${companyId}`;
  return (
    <li
      className="cand"
      data-score={c.declined ? "declined" : c.score >= 50 ? "strong" : "partial"}
    >
      <div className="cand-head">
        <span className="cand-avatar" aria-hidden="true">
          {c.initials || "?"}
        </span>
        <div className="cand-who">
          <h3 className="cand-name">
            <Link href={detail}>{c.name}</Link> <CandidateStatus c={c} />
          </h3>
          <p className="cand-headline">{c.headline || "No headline yet"}</p>
        </div>
        <ScoreDial score={c.score} />
      </div>

      <SkillMatch c={c} />
      <CandidateFacts c={c} />

      {c.recent.length ? (
        <ul className="cand-recent" aria-label={`Recent milestones for ${c.name}`}>
          {c.recent.map((b, i) => (
            <li key={`${b.title}-${String(i)}`}>
              <strong>{b.title}</strong>
              {b.org ? ` · ${b.org}` : ""}
            </li>
          ))}
        </ul>
      ) : null}

      <div className="cand-actions">
        {c.declined ? (
          <p className="cand-declined">Not interested right now. They replied to your invite.</p>
        ) : c.interested ? (
          <p className="cand-invited">
            <span aria-hidden="true">✓</span> Interested.{" "}
            <Link href={`${detail}#conversation`}>Open the conversation</Link>
          </p>
        ) : c.invited ? (
          <p className="cand-invited">
            <span aria-hidden="true">✓</span> Invited to apply
          </p>
        ) : !manages ? (
          <p className="sw-small sw-muted">A recruiter on your team sends invites.</p>
        ) : canInvite ? (
          <InviteForm
            c={c}
            companyId={companyId}
            jobId={jobId}
            from="matches"
            templates={templates}
          />
        ) : (
          <p className="sw-small sw-muted">Invites open once the listing is live.</p>
        )}
        <div className="cand-side-actions">
          {c.stage ? (
            <Link href={detail} className="cand-stage">
              In pipeline: {STAGE_LABEL[c.stage]}
            </Link>
          ) : manages ? (
            <form action={shortlistAction}>
              <input type="hidden" name="companyId" value={companyId} />
              <input type="hidden" name="jobId" value={jobId} />
              <input type="hidden" name="userId" value={c.userId} />
              <input type="hidden" name="from" value="matches" />
              <Button
                type="submit"
                variant="secondary"
                size="sm"
                aria-label={`Shortlist ${c.name}`}
              >
                Shortlist
              </Button>
            </form>
          ) : null}
          {c.handle ? (
            <Link href={`/p/${c.handle}`} className="sw-small">
              Public card
            </Link>
          ) : null}
        </div>
      </div>
    </li>
  );
}
