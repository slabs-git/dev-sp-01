import { RARITY_LABEL, skillLabel, type Rarity } from "@samepath/members";
import type { CandidateMatch } from "@samepath/employers";
import { Button } from "@samepath/ui";
import Link from "next/link";
import { inviteCandidateAction } from "../actions";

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

/**
 * One open-to-work candidate for a job. Skills first: what they have that the listing asks for,
 * then how complete and verified their profile is. No photo and no salary, by design.
 */
export function CandidateCard({
  c,
  companyId,
  jobId,
  canInvite,
}: {
  c: CandidateMatch;
  companyId: string;
  jobId: string;
  canInvite: boolean;
}) {
  const tierClass = (t: Rarity) => `cand-tier tier-${t}`;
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
            {c.handle ? <Link href={`/p/${c.handle}`}>{c.name}</Link> : c.name}
          </h3>
          <p className="cand-headline">{c.headline || "No headline yet"}</p>
        </div>
        <div className="cand-score">
          <span className="cand-score-n sw-numeric">{c.score}%</span>
          <span className="cand-score-bar" aria-hidden="true">
            <span style={{ width: `${String(c.score)}%` }} />
          </span>
          <span className="cand-score-label">skill match</span>
        </div>
      </div>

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

      <dl className="cand-facts">
        <div>
          <dt>Profile</dt>
          <dd>
            <span className={tierClass(c.tier)}>{RARITY_LABEL[c.tier]}</span>{" "}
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

      {c.recent.length ? (
        <ul className="cand-recent" aria-label={`Recent blocks for ${c.name}`}>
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
        ) : c.invited ? (
          <p className="cand-invited">
            <span aria-hidden="true">✓</span> Invited to apply
          </p>
        ) : canInvite ? (
          <details className="cand-invite">
            <summary className="sw-btn sw-btn-primary sw-btn-sm">Invite to apply</summary>
            <form action={inviteCandidateAction} className="cand-invite-form">
              <input type="hidden" name="companyId" value={companyId} />
              <input type="hidden" name="jobId" value={jobId} />
              <input type="hidden" name="userId" value={c.userId} />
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
              <p className="sw-small sw-muted">
                We email them for you. You won’t see their address unless they apply.
              </p>
              <div>
                <Button type="submit" variant="primary" size="sm">
                  Send invite to {c.name}
                </Button>
              </div>
            </form>
          </details>
        ) : (
          <p className="sw-small sw-muted">Invites open once the listing is live.</p>
        )}
      </div>
    </li>
  );
}
