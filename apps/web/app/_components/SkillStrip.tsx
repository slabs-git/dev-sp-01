import { skillLabel } from "@samepath/members";
import Link from "next/link";
import type { SkillCount } from "@/lib/skill-summary";

/**
 * The skills a set of listings asks for most, as links that search by that skill. Replaces the
 * old pay strip: samepath leads with what people can do, so this is what sits beside results.
 * Skills on your profile are ticked, so you can see at a glance where you already fit.
 */
export function SkillStrip({
  skills,
  label = "Skills these jobs ask for",
  href,
  className,
}: {
  skills: SkillCount[];
  label?: string;
  /** Where each skill links; by default a search for jobs using it. */
  href?: (key: string) => string;
  className?: string;
}) {
  if (!skills.length) return null;
  const to = href ?? ((key: string) => `/jobs?skills=${encodeURIComponent(key)}`);
  return (
    <div className={["skill-strip", className].filter(Boolean).join(" ")}>
      <p className="skill-strip-label sw-small">{label}</p>
      <ul className="skill-strip-list">
        {skills.map((s) => (
          <li key={s.key}>
            <Link
              href={to(s.key)}
              className={s.mine ? "skill-tag is-mine" : "skill-tag"}
              prefetch={false}
            >
              {s.mine ? <span aria-hidden="true">✓ </span> : null}
              {skillLabel(s.key)}
              {s.mine ? <span className="sw-visually-hidden"> (on your profile)</span> : null}
              <span className="skill-tag-count sw-numeric">
                <span className="sw-visually-hidden">, named in </span>
                {s.jobs}
                <span className="sw-visually-hidden"> {s.jobs === 1 ? "job" : "jobs"}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
