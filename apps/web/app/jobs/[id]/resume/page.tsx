import type { Metadata } from "next";
import { Badge, Button, ButtonLink, Card } from "@samepath/ui";
import { BLOCK_TYPE_LABEL, getTailoredResume } from "@samepath/members";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ResumePaper } from "../../../_components/ResumePaper";
import { FREE_TAILORED_PER_MONTH, money, PLANS, tailoringLeft } from "@samepath/billing";
import { userHas } from "@/lib/billing";
import { db } from "@/lib/db";
import { loadResume } from "@/lib/resume";
import { requireUserId } from "@/lib/session";
import { jobPath } from "@/lib/urls";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Tailor your resume", robots: { index: false } };

type Props = {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ set?: string; show?: string | string[]; sent?: string }>;
};

const dateFmt = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});

/**
 * Your resume, tailored to one job without rewriting a word: matching bullets and skills move up,
 * work stays in date order, and you choose which Milestones go on. Rules only, no AI.
 */
export default async function TailorPage({ params, searchParams }: Props) {
  const { id } = await params;
  const sp = await searchParams;
  const userId = await requireUserId(`/jobs/${id}/resume`);
  const loaded = await loadResume(userId, { jobId: id, sp });
  if (!loaded?.job) notFound();
  const { profile, doc, report, hidden, job, matches } = loaded;
  const sent = await getTailoredResume(db(), userId, job.id);
  const left = await tailoringLeft(
    db(),
    userId,
    await userHas(userId, "unlimited_tailoring"),
    job.id,
  );
  const back = jobPath(job);

  // The copy kept from the last download, as it was then.
  if (sp.sent === "1" && sent) {
    return (
      <div className="sw-container">
        <header className="page-head">
          <p className="sw-small">
            <Link href={back}>← {job.title}</Link>
          </p>
          <h1 className="sw-h1">The resume you downloaded</h1>
          <p>
            For {job.title} at {job.companyName}, on {dateFmt.format(sent.downloadedAt)}. This is
            how it was then, even if you’ve changed your milestones since.
          </p>
          <p className="sw-small">
            <Link href={`/jobs/${job.id}/resume`}>Tailor a new version</Link>
          </p>
        </header>
        <ResumePaper doc={sent.doc} />
      </div>
    );
  }

  const hide = [...hidden].join(",");
  const covered = report?.covered.length ?? 0;
  const wanted = covered + (report?.hidden.length ?? 0) + (report?.missing.length ?? 0);

  return (
    <div className="sw-container">
      <header className="page-head">
        <p className="sw-small">
          <Link href={back}>← {job.title}</Link>
        </p>
        <h1 className="sw-h1">Tailor your resume</h1>
        <p>
          For {job.title} at {job.companyName}. We move what matches this job to the top and never
          change your words. Work stays in date order, the way recruiters read it.
        </p>
        {sent ? (
          <p className="sw-small">
            You downloaded a version on {dateFmt.format(sent.downloadedAt)}.{" "}
            <Link href={`/jobs/${job.id}/resume?sent=1`}>See what you sent</Link>
          </p>
        ) : null}
      </header>

      {profile.blocks.length === 0 ? (
        <Card>
          <p>
            Add milestones first and your resume builds itself.{" "}
            <Link href="/profile#import">Start from the resume you have</Link>.
          </p>
        </Card>
      ) : (
        <div className="resume-layout">
          <div className="resume-preview">
            {left === 0 ? (
              <div className="upgrade-callout">
                <p className="sw-body-strong">
                  You&rsquo;ve used this month&rsquo;s {FREE_TAILORED_PER_MONTH} tailored resumes.
                </p>
                <p className="sw-muted">
                  Plus tailors a resume for every job you apply to, for{" "}
                  {money(PLANS.plus.monthlyCents)} a month. Your untailored resume is always free
                  from <Link href="/profile/resume">your profile</Link>.
                </p>
                <ButtonLink href="/pricing#plan-plus" variant="primary">
                  Get Plus
                </ButtonLink>
              </div>
            ) : (
              <div className="resume-downloads">
                <ButtonLink
                  href={`/jobs/${job.id}/resume/download?format=pdf&hide=${hide}`}
                  variant="primary"
                  download
                >
                  Download PDF
                </ButtonLink>
                <ButtonLink
                  href={`/jobs/${job.id}/resume/download?format=txt&hide=${hide}`}
                  variant="secondary"
                  download
                >
                  Plain text
                </ButtonLink>
                {job.closedAt ? null : (
                  <ButtonLink
                    href={`/jobs/${job.id}/apply`}
                    variant="quiet"
                    target="_blank"
                    rel="noopener nofollow"
                  >
                    Apply on {job.companyName}’s site
                    <span className="sw-visually-hidden"> (opens in a new tab)</span>
                  </ButtonLink>
                )}
              </div>
            )}
            <p className="sw-small sw-muted">
              Downloading keeps a copy here, so you can see what you sent before an interview.
              {left !== null && left > 0
                ? ` ${String(left)} of ${String(FREE_TAILORED_PER_MONTH)} tailored resumes left this month.`
                : ""}
            </p>
            <ResumePaper doc={doc} highlight />
          </div>

          <div className="resume-side">
            {report && wanted > 0 ? (
              <Card className="tailor-report" aria-labelledby="tr-heading">
                <h2 id="tr-heading" className="sw-h3">
                  Your resume shows {covered} of {wanted} skills this job names
                </h2>
                {report.covered.length ? (
                  <ul className="match-skills">
                    {report.covered.map((s) => (
                      <li key={s} className="has">
                        <span aria-hidden="true">✓</span> {s}
                      </li>
                    ))}
                  </ul>
                ) : null}
                {report.hidden.length ? (
                  <p className="sw-small">
                    <strong>On a milestone you left off:</strong> {report.hidden.join(", ")}. Tick
                    it below to include it.
                  </p>
                ) : null}
                {report.missing.length ? (
                  <p className="sw-small">
                    <strong>Not on your profile yet:</strong> {report.missing.join(", ")}. Used one?{" "}
                    <Link href="/profile#add-block">Add it to a milestone</Link> and it shows here.
                  </p>
                ) : null}
                <p className="sw-small sw-muted">
                  Listings name more than they need, so a partial match is still worth applying to.
                </p>
              </Card>
            ) : null}

            <Card aria-labelledby="tp-heading">
              <h2 id="tp-heading" className="sw-h3">
                Milestones on this version
              </h2>
              <form method="get" className="block-form">
                <input type="hidden" name="set" value="1" />
                <fieldset className="resume-pick">
                  <legend className="sw-visually-hidden">Milestones on this version</legend>
                  {profile.blocks.map((b) => {
                    const n = matches[b.id] ?? 0;
                    return (
                      <label key={b.id} className="sw-check">
                        <input
                          type="checkbox"
                          name="show"
                          value={b.id}
                          defaultChecked={!hidden.has(b.id)}
                        />
                        <span>
                          {b.title}
                          <span className="sw-muted"> · {BLOCK_TYPE_LABEL[b.type]}</span>{" "}
                          {n > 0 ? (
                            <Badge tone="fern" dot={false}>
                              {n} {n === 1 ? "match" : "matches"}
                            </Badge>
                          ) : null}
                        </span>
                      </label>
                    );
                  })}
                </fieldset>
                <Button type="submit" variant="secondary">
                  Update preview
                </Button>
              </form>
              <p className="sw-small sw-muted">
                Summary and contact details come from{" "}
                <Link href="/profile/resume">your resume</Link>.
              </p>
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}
