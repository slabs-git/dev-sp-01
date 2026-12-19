import {
  PROOF_HINT,
  PROOF_LABEL,
  prepSteps,
  skillLabel,
  type PrepStep,
  type ProofLevel,
} from "@samepath/members";
import Link from "next/link";
import "./match-prep.css";

/**
 * How the signed-in person's profile skills line up with the skills a listing names. The promise
 * on the home page ("see how you match, skill by skill"), on every job. It's a guide: skills are
 * read from the listing's text, so the wording says "names", not "requires".
 */
export function MatchPanel({
  wanted,
  mine,
  levels = {},
  mustHave = false,
  signedIn,
  next,
}: {
  /** Skill keys read from the listing, or the employer's must-haves. */
  wanted: string[];
  /** The person's skill keys; null when signed out. */
  mine: Set<string> | null;
  /** How well each matched skill is backed on the person's profile. */
  levels?: Record<string, ProofLevel>;
  /** The employer picked these skills as must-haves, rather than us reading them from the text. */
  mustHave?: boolean;
  signedIn: boolean;
  /** Where to come back to after signing in. */
  next: string;
}) {
  if (!wanted.length) return null;
  const noun = mustHave
    ? wanted.length === 1
      ? "must-have skill"
      : "must-have skills"
    : wanted.length === 1
      ? "skill"
      : "skills";
  if (!signedIn) {
    return (
      <section className="match match-quiet" aria-label="How you match">
        <p>
          This role names {wanted.length} {noun}.{" "}
          <Link href={`/signin?next=${encodeURIComponent(next)}`}>
            Sign in to see how you match
          </Link>
        </p>
        <SkillList wanted={wanted} />
      </section>
    );
  }
  if (!mine?.size) {
    return (
      <section className="match match-quiet" aria-label="How you match">
        <p>
          This role names {wanted.length} {noun}.{" "}
          <Link href="/profile#add-block">Add your skills to see how you match</Link>
        </p>
        <SkillList wanted={wanted} />
      </section>
    );
  }
  const has = wanted.filter((s) => mine.has(s));
  const lacks = wanted.filter((s) => !mine.has(s));
  const share = Math.round((has.length / wanted.length) * 100);
  return (
    <section className="match" aria-labelledby="match-h">
      <div className="match-head">
        <h2 id="match-h" className="match-title">
          You have {has.length} of {wanted.length}{" "}
          {mustHave ? "must-have skills" : "skills this role names"}
        </h2>
        <span className="match-bar" aria-hidden="true">
          <span style={{ width: `${String(share)}%` }} />
        </span>
      </div>
      <ul className="match-skills">
        {has.map((s) => (
          <li key={s} className="has" title={PROOF_HINT[levels[s] ?? "stated"]}>
            <span aria-hidden="true">✓</span> {skillLabel(s)}
            {levels[s] && levels[s] !== "stated" ? (
              <span className="match-proof"> · {PROOF_LABEL[levels[s]]}</span>
            ) : null}
            <span className="sw-visually-hidden">
              {" "}
              (on your profile
              {levels[s] && levels[s] !== "stated"
                ? `, ${PROOF_LABEL[levels[s]].toLowerCase()}`
                : ""}
              )
            </span>
          </li>
        ))}
        {lacks.map((s) => (
          <li key={s} className="lacks">
            {skillLabel(s)}
            <span className="sw-visually-hidden"> (not on your profile)</span>
          </li>
        ))}
      </ul>
      {lacks.length ? (
        <p className="sw-small sw-muted">
          Used one of the others? <Link href="/profile#add-block">Add it to a milestone</Link> and
          it counts.{" "}
          {mustHave
            ? "The employer picked these as must-haves, so they read every applicant against them."
            : "Listings name more than they need, so a partial match is still worth applying to."}
        </p>
      ) : (
        <p className="sw-small sw-muted">
          Every {mustHave ? "must-have" : "skill this listing names"} is on your profile.
        </p>
      )}
      {has.length ? (
        <p className="sw-small sw-muted">
          <Link href="/profile#grow">Make {skillLabel(has[0] ?? "")} stand out</Link> with AI, a
          certification or a course.
        </p>
      ) : null}
      <GetReady steps={prepSteps({ matched: has, missing: lacks, levels })} />
    </section>
  );
}

/** A short to-do before applying or interviewing, from the skills above. */
function GetReady({ steps }: { steps: PrepStep[] }) {
  if (!steps.length) return null;
  return (
    <div className="match-prep">
      <h3 className="match-prep-title">Get ready for this role</h3>
      <ol className="match-prep-list">
        {steps.map(({ skill, kind }) =>
          kind === "show" ? (
            <li key={skill}>
              <strong>Show your {skillLabel(skill)}.</strong>{" "}
              <Link href="/profile#add-block">Add an outcome or a link</Link> to the milestone where
              you used it, so it reads as shown, not just stated.
            </li>
          ) : (
            <li key={skill}>
              <strong>Have an answer on {skillLabel(skill)}.</strong> Think of something close
              you’ve done, or how you’d pick it up in your first weeks.
            </li>
          ),
        )}
      </ol>
    </div>
  );
}

/** The skills a listing names, so they're recognizable before anyone signs in. */
function SkillList({ wanted }: { wanted: string[] }) {
  return (
    <ul className="match-skills">
      {wanted.map((s) => (
        <li key={s}>{skillLabel(s)}</li>
      ))}
    </ul>
  );
}
