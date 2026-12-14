import { skillLabel } from "@samepath/members";
import type { Fit } from "@/lib/fit";

const SHOWN = 3;
const DOTS = 8;

/**
 * The row's lead signal: how a role fits your skills. Signed in with skills on the profile, it
 * counts the skills the listing names that you have, with a dot for each (filled when it's
 * yours) and names the ones you have. Otherwise it names the skills the listing asks for, so the
 * row still reads skills first. Skills are read from the listing's text: "names", not "requires".
 */
export function FitLine({ fit }: { fit: Fit }) {
  const { wanted, has } = fit;
  const named = (keys: string[]) => {
    const shown = keys.slice(0, SHOWN).map(skillLabel).join(", ");
    return keys.length > SHOWN ? `${shown} +${String(keys.length - SHOWN)}` : shown;
  };
  // None of yours yet reads as a list of what it asks for, not a zero score.
  if (!has?.length) {
    return (
      <div className="job-card-fit is-open">
        <p className="fit-count">
          Asks for {wanted.length} {wanted.length === 1 ? "skill" : "skills"}
        </p>
        <p className="fit-skills">{named(wanted)}</p>
      </div>
    );
  }
  // Over eight skills, the dots stand for shares of the list rather than one skill each.
  const total = Math.min(wanted.length, DOTS);
  const filled = Math.round((has.length / wanted.length) * total);
  const strong = has.length >= 2 && has.length / wanted.length >= 0.5;
  return (
    <div className={strong ? "job-card-fit is-strong" : "job-card-fit"}>
      <p className="fit-count">
        <span className="fit-dots" aria-hidden="true">
          {Array.from({ length: total }, (_, i) => (
            <i key={i} className={i < filled ? "on" : undefined} />
          ))}
        </span>
        <span className="sw-visually-hidden">You have </span>
        {has.length} of {wanted.length} {wanted.length === 1 ? "skill" : "skills"}
        <span className="sw-visually-hidden"> this role names</span>
      </p>
      <p className="fit-skills">
        <span aria-hidden="true">✓ </span>
        {named(has)}
      </p>
    </div>
  );
}
