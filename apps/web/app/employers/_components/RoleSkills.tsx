import { MUST_HAVE_MAX, skillLabel } from "@samepath/members";
import type { RoleSkillSettings } from "@samepath/employers";
import { Button } from "@samepath/ui";
import { setMustHavesAction, setSkillsFirstAction } from "../actions";

/**
 * What a role is measured on, above its board: the must-have skills, how the applicants stack up
 * against them, and the two switches a recruiter has (which skills count, and skills-first cards).
 */
export function RoleSkills({
  settings,
  jobId,
  companyId,
  manages,
  open,
  counts,
}: {
  settings: RoleSkillSettings;
  jobId: string;
  companyId: string;
  manages: boolean;
  /** Start with the editor open (after an error). */
  open?: boolean;
  counts: { everySkill: number; oneAway: number } | null;
}) {
  const picked = settings.mustHave.length > 0;
  const room = MUST_HAVE_MAX - settings.mustHave.length;
  return (
    <section className="role-skills" aria-labelledby="role-skills-title">
      <div className="role-skills-head">
        <h2 id="role-skills-title" className="role-skills-title">
          {picked ? "Must-have skills" : "Skills in this post"}
        </h2>
        {settings.wanted.length ? (
          <ul className="role-skills-list">
            {settings.wanted.slice(0, 10).map((s) => (
              <li key={s}>{skillLabel(s)}</li>
            ))}
            {settings.wanted.length > 10 ? (
              <li className="is-more">+{settings.wanted.length - 10} more</li>
            ) : null}
          </ul>
        ) : (
          <p className="sw-small sw-muted">
            None yet. Pick up to {MUST_HAVE_MAX} to rank applicants by fit.
          </p>
        )}
      </div>
      {counts && settings.wanted.length ? (
        <p className="role-skills-counts sw-small">
          <span>
            <strong className="sw-numeric">{counts.everySkill}</strong> show every skill
          </span>
          {counts.oneAway ? (
            <span>
              · <strong className="sw-numeric">{counts.oneAway}</strong> one skill away
            </span>
          ) : null}
          <span className="proof-key" aria-hidden="true">
            <span className="proof-chip" data-level="backed">
              <span className="proof-dot" /> Backed
            </span>
            <span className="proof-chip" data-level="shown">
              <span className="proof-dot" /> Shown
            </span>
            <span className="proof-chip" data-level="stated">
              <span className="proof-dot" /> Stated
            </span>
          </span>
        </p>
      ) : null}
      {!picked && settings.wanted.length > MUST_HAVE_MAX ? (
        <p className="sw-small sw-muted">
          Fit is counted on every skill found in the post. Pick the {MUST_HAVE_MAX} that matter most
          for a sharper count.
        </p>
      ) : null}
      {settings.degree ? (
        <p className="role-skills-degree sw-small" role="note">
          This post asks for a degree (“{settings.degree}”). Which skill does the degree stand for?
          Listing that skill as a must-have keeps people who learned it another way.
        </p>
      ) : null}
      {manages ? (
        <div className="role-skills-actions">
          <details className="role-skills-edit" open={open}>
            <summary className="sw-btn sw-btn-secondary sw-btn-sm">
              {picked ? "Change must-haves" : "Pick must-haves"}
            </summary>
            <form action={setMustHavesAction} className="role-skills-form">
              <input type="hidden" name="companyId" value={companyId} />
              <input type="hidden" name="jobId" value={jobId} />
              <label htmlFor="must-have-skills" className="sw-field-label">
                Must-have skills (up to {MUST_HAVE_MAX}, separated by commas)
              </label>
              <input
                id="must-have-skills"
                name="mustHaveSkills"
                className="sw-input"
                defaultValue={settings.mustHave.map(skillLabel).join(", ")}
                placeholder="SQL, Forecasting, Excel"
                maxLength={220}
              />
              {settings.suggested.length && room > 0 ? (
                <fieldset className="role-skills-suggest">
                  <legend className="sw-small sw-muted">Found in your post. Tick to add:</legend>
                  {settings.suggested.map((s) => (
                    <label key={s} className="role-skills-tick">
                      <input type="checkbox" name="add" value={s} /> {skillLabel(s)}
                    </label>
                  ))}
                </fieldset>
              ) : null}
              <p className="sw-small sw-muted">
                Applicants are ordered by how many of these they show. Nobody is rejected
                automatically. Leave it empty to count every skill in the post.
              </p>
              <div>
                <Button type="submit" variant="primary" size="sm">
                  Save must-haves
                </Button>
              </div>
            </form>
          </details>
          <form action={setSkillsFirstAction}>
            <input type="hidden" name="companyId" value={companyId} />
            <input type="hidden" name="jobId" value={jobId} />
            <input type="hidden" name="on" value={settings.skillsFirst ? "0" : "1"} />
            <Button
              type="submit"
              variant="quiet"
              size="sm"
              aria-pressed={settings.skillsFirst}
              title="Cards lead with skills and proof. Names, schools and past employers wait on each candidate’s page."
            >
              Skills-first cards: {settings.skillsFirst ? "On" : "Off"}
            </Button>
          </form>
        </div>
      ) : null}
    </section>
  );
}
