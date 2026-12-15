import { skillLabel } from "@samepath/members";
import Link from "next/link";

/**
 * How the signed-in person's profile skills line up with the skills a listing names. The promise
 * on the home page ("see how you match, skill by skill"), on every job. It's a guide: skills are
 * read from the listing's text, so the wording says "names", not "requires".
 */
export function MatchPanel({
  wanted,
  mine,
  signedIn,
  next,
}: {
  /** Skill keys read from the listing. */
  wanted: string[];
  /** The person's skill keys; null when signed out. */
  mine: Set<string> | null;
  signedIn: boolean;
  /** Where to come back to after signing in. */
  next: string;
}) {
  if (!wanted.length) return null;
  if (!signedIn) {
    return (
      <section className="match match-quiet" aria-label="How you match">
        <p>
          This role names {wanted.length} {wanted.length === 1 ? "skill" : "skills"}.{" "}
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
          This role names {wanted.length} {wanted.length === 1 ? "skill" : "skills"}.{" "}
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
          You have {has.length} of {wanted.length} skills this role names
        </h2>
        <span className="match-bar" aria-hidden="true">
          <span style={{ width: `${String(share)}%` }} />
        </span>
      </div>
      <ul className="match-skills">
        {has.map((s) => (
          <li key={s} className="has">
            <span aria-hidden="true">✓</span> {skillLabel(s)}
            <span className="sw-visually-hidden"> (on your profile)</span>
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
          it counts. Listings name more than they need, so a partial match is still worth applying
          to.
        </p>
      ) : (
        <p className="sw-small sw-muted">Every skill this listing names is on your profile.</p>
      )}
      {has.length ? (
        <p className="sw-small sw-muted">
          <Link href="/profile#grow">Make {skillLabel(has[0] ?? "")} stand out</Link> with AI, a
          certification or a course.
        </p>
      ) : null}
    </section>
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
