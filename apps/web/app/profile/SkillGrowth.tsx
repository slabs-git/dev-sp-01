import Link from "next/link";
import {
  GROWTH_COST_LABEL,
  GROWTH_KIND_LABEL,
  SKILL_TYPE_LABEL,
  type GrowthIdea,
  type GrowthSkill,
} from "@samepath/members";
import type { SkillDemand } from "@samepath/search";

const fmt = (n: number) => n.toLocaleString("en-US");

/** Link that fills the "Add a milestone" form with a finished certification or course. */
function addBlockHref(idea: GrowthIdea, skill: string) {
  const q = new URLSearchParams({
    draft: idea.kind === "cert" ? "certification" : "education",
    title: idea.title,
    skills: skill,
  });
  if (idea.by) q.set("org", idea.by);
  return `/profile?${q.toString()}#add-block`;
}

/**
 * "Make your skills go further": for each of the person's most-used skills, one way to pair it
 * with AI, a certification that proves it and a course to go deeper, with how many open roles
 * ask for the skill and how many of those also ask for AI tools.
 */
export function SkillGrowth({
  plan,
  demand,
}: {
  plan: GrowthSkill[];
  demand: Map<string, SkillDemand>;
}) {
  if (!plan.length) return null;
  return (
    <section id="grow" aria-labelledby="grow-heading" className="grow">
      <div className="grow-intro">
        <h2 id="grow-heading" className="sw-h2">
          Make your skills go further
        </h2>
        <p className="sw-muted">
          For the skills you use most: a way to pair each one with AI, a certification that proves
          it, and a course to go deeper. Finished one? Add it as a milestone and it counts on your
          card.
        </p>
      </div>
      <ol className="grow-list">
        {plan.map((s) => {
          const d = demand.get(s.key);
          return (
            <li key={s.key} className="grow-skill" aria-labelledby={`grow-${s.key}`}>
              <div className="grow-skill-head">
                <h3 id={`grow-${s.key}`} className="sw-h3">
                  {s.name}
                </h3>
                <span className="grow-type">{SKILL_TYPE_LABEL[s.type]}</span>
                {d?.jobs ? (
                  <p className="sw-small sw-muted grow-demand">
                    <span className="sw-numeric">{fmt(d.jobs)}</span> open{" "}
                    {d.jobs === 1 ? "role mentions" : "roles mention"} it
                    {d.withPair ? (
                      <>
                        ;{" "}
                        <Link
                          href={`/jobs?skills=${encodeURIComponent(`${s.key},llm,generative ai`)}`}
                        >
                          <span className="sw-numeric">{fmt(d.withPair)}</span> also ask for AI
                          skills
                        </Link>
                      </>
                    ) : null}
                    .
                  </p>
                ) : null}
              </div>
              <ul className="grow-ideas">
                {s.ideas.map((idea) => (
                  <li key={idea.kind} className="grow-idea" data-kind={idea.kind}>
                    <p className="sw-label">{GROWTH_KIND_LABEL[idea.kind]}</p>
                    <a
                      href={idea.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="grow-idea-title"
                    >
                      {idea.title}
                      <span className="sw-visually-hidden"> (opens in a new tab)</span>
                    </a>
                    <p className="sw-small sw-muted grow-meta">
                      {[idea.by, GROWTH_COST_LABEL[idea.cost]].filter(Boolean).join(" · ")}
                    </p>
                    <p className="sw-small grow-why">{idea.why}</p>
                    {idea.onProfile ? (
                      <p className="sw-small grow-done">
                        <span aria-hidden="true">✓</span> On your profile
                      </p>
                    ) : idea.kind === "ai" ? null : (
                      <Link className="sw-small grow-add" href={addBlockHref(idea, s.name)}>
                        Done it? Add it as a milestone
                        <span className="sw-visually-hidden">: {idea.title}</span>
                      </Link>
                    )}
                  </li>
                ))}
              </ul>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
