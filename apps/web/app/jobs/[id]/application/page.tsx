import type { Metadata } from "next";
import { APPLICATION_NOTE_MAX, applyTarget, myApplication } from "@samepath/employers";
import { getAnswers, getProfile, PROOF_LABEL, roleFit, skillLabel } from "@samepath/members";
import { getJob } from "@samepath/search";
import { Button, Card } from "@samepath/ui";
import "../../../employers/ats.css";
import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { currentUser } from "@/lib/session";
import { jobPath } from "@/lib/urls";
import { applyAction } from "./actions";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Apply", robots: { index: false } };

type Props = {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ sent?: string; error?: string }>;
};

const ERRORS: Record<string, string> = {
  closed: "This role isn’t taking applications any more.",
  no_profile: "Add your work to your profile first. It’s what the team reads.",
  too_long: `Keep your note under ${APPLICATION_NOTE_MAX.toLocaleString("en-US")} characters.`,
};

/**
 * Apply with your samepath profile, for roles whose employer takes applications here. Your
 * profile is the application; a short note is optional. You land in the team's pipeline.
 */
export default async function ApplicationPage({ params, searchParams }: Props) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const [target, job] = await Promise.all([applyTarget(db(), id), getJob(db(), id)]);
  if (!target || !job) notFound();
  const back = jobPath(job);
  const user = await currentUser();
  const signIn = `/signin?next=${encodeURIComponent(`/jobs/${id}/application`)}`;

  if (!user) {
    return (
      <div className="sw-container auth-page">
        <Card className="auth-card apply-card">
          <p className="sw-small">
            <Link href={back}>← {job.title}</Link>
          </p>
          <h1 className="sw-h1">Apply to {job.companyName}</h1>
          <p>
            {job.companyName} takes applications on samepath. Sign in and your profile becomes your
            application: no forms, no cover letter, no retyping your work history.
          </p>
          <Link href={signIn} className="sw-btn sw-btn-primary sw-btn-md">
            Sign in to apply
          </Link>
        </Card>
      </div>
    );
  }

  const [already, profile, answers] = await Promise.all([
    myApplication(db(), id, user.id),
    getProfile(db(), user.id),
    getAnswers(db(), user.id),
  ]);
  // The note starts from your saved "Tell us about yourself" answer, if you wrote one. Only that
  // one: pay and the rest stay out of what the team sees unless you type them in.
  const intro = answers.intro?.slice(0, APPLICATION_NOTE_MAX);
  const applied = already?.source === "applied";
  const fit = roleFit(target.wanted, profile);
  const addFor = (skill: string) =>
    `/profile?draft=experience&skills=${encodeURIComponent(skillLabel(skill))}#add-block`;
  const ready = profile.blocks.length > 0;

  if (applied || sp.sent) {
    return (
      <div className="sw-container auth-page">
        <Card className="auth-card apply-card apply-done">
          <span className="apply-check" aria-hidden="true">
            ✓
          </span>
          <h1 className="sw-h1">Application sent</h1>
          <p role="status">
            {job.companyName}’s hiring team has your profile for {job.title}
            {already
              ? `, sent ${already.at.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })}`
              : ""}
            . If they want to talk, you’ll hear from them on samepath and by email.
          </p>
          <p className="sw-small sw-muted">
            It’s in your applications list too. Each time the team moves you to a new stage, it
            updates there and you get a short notice, including if they decide not to go ahead.
          </p>
          <div className="sw-row">
            <Link href="/saved#applications" className="sw-btn sw-btn-primary sw-btn-md">
              Open your tracker
            </Link>
            <Link href={back} className="sw-btn sw-btn-secondary sw-btn-md">
              Back to the role
            </Link>
          </div>
        </Card>
      </div>
    );
  }

  return (
    <div className="sw-container auth-page">
      <Card className="auth-card apply-card">
        <p className="sw-small">
          <Link href={back}>← {job.title}</Link>
        </p>
        <p className="sw-label">Apply on samepath</p>
        <h1 className="sw-h1">
          {job.title} at {job.companyName}
        </h1>
        {sp.error && ERRORS[sp.error] ? (
          <p className="sw-field-error" role="alert">
            {ERRORS[sp.error]}
          </p>
        ) : null}
        {!target.open ? (
          <p>{ERRORS.closed}</p>
        ) : !ready ? (
          <>
            <p>
              Your profile is your application, and it’s empty right now. Add a role or a project
              with the skills you used, then come back. It takes about two minutes.
            </p>
            <Link
              href={`/profile?next=${encodeURIComponent(`/jobs/${id}/application`)}`}
              className="sw-btn sw-btn-primary sw-btn-md"
            >
              Build your profile
            </Link>
          </>
        ) : (
          <form action={applyAction} className="auth-form">
            <input type="hidden" name="jobId" value={id} />
            <input type="hidden" name="companyId" value={target.companyId} />
            <input type="hidden" name="title" value={job.title} />
            <section className="apply-profile" aria-labelledby="apply-profile-h">
              <h2 id="apply-profile-h" className="sw-label">
                What they’ll see
              </h2>
              <p className="sw-body-strong">{profile.headline || "Your profile"}</p>
              <p className="sw-small sw-muted">
                {profile.blocks.length} {profile.blocks.length === 1 ? "milestone" : "milestones"}
              </p>
              {fit.wanted.length ? (
                <div className="apply-fit" data-fit={fit.matched.length ? "some" : "none"}>
                  <p className="sw-body-strong apply-fit-line">
                    You show {fit.matched.length} of {fit.wanted.length}{" "}
                    {fit.wanted.length === 1 ? "skill" : "skills"} this role needs
                    {fit.matched.length ? (
                      <span className="sw-muted">, {fit.proven.length} with proof</span>
                    ) : null}
                  </p>
                  {fit.matched.length ? (
                    <ul className="apply-skills" aria-label="Skills you show">
                      {fit.matched.slice(0, 8).map((s) => (
                        <li key={s} data-level={fit.levels[s]}>
                          {skillLabel(s)}
                          <span className="apply-skill-level">
                            {" "}
                            · {PROOF_LABEL[fit.levels[s] ?? "stated"]}
                          </span>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  {fit.missing.length ? (
                    <p className="sw-small apply-missing">
                      Not on your profile yet:{" "}
                      {fit.missing.slice(0, 5).map((s, i) => (
                        <span key={s}>
                          {i ? ", " : ""}
                          <Link href={addFor(s)}>{skillLabel(s)}</Link>
                        </span>
                      ))}
                      . Used one of these? Add a milestone that shows it and you move up the team’s
                      list. You can apply either way.
                    </p>
                  ) : null}
                  {fit.matched.length > fit.proven.length ? (
                    <p className="sw-small sw-muted">
                      Skills with an outcome, a certificate or a link to the work count as proof.
                      Named-only skills rank lower.
                    </p>
                  ) : null}
                </div>
              ) : null}
              <p className="sw-small">
                <Link href="/profile">Edit your profile</Link>
                <span className="sw-muted"> · Never your photo or pay expectations.</span>
              </p>
            </section>
            <div className="sw-field">
              <label htmlFor="apply-note" className="sw-field-label">
                A note to the team <span className="sw-muted">(optional)</span>
              </label>
              <textarea
                id="apply-note"
                name="note"
                className="sw-input textarea"
                rows={4}
                maxLength={APPLICATION_NOTE_MAX}
                defaultValue={intro ?? ""}
                aria-describedby="apply-note-hint"
              />
              <span id="apply-note-hint" className="sw-field-hint">
                {intro ? (
                  <>
                    Filled in from{" "}
                    <Link href="/saved?tab=applications#answers">your saved answers</Link>. Make it
                    about this role, or clear it.
                  </>
                ) : (
                  "Why this role, or the one thing your profile doesn’t say."
                )}
              </span>
            </div>
            <label className="sw-check">
              <input type="checkbox" name="shareEmail" defaultChecked />
              <span>
                Share my email address (<strong>{user.email}</strong>) with {job.companyName}
              </span>
            </label>
            <Button type="submit" variant="primary" block>
              Send application
            </Button>
          </form>
        )}
      </Card>
    </div>
  );
}
