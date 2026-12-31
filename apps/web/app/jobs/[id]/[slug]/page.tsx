import type { Metadata } from "next";
import { Badge, ButtonLink, Card } from "@samepath/ui";
import {
  companyDirectory,
  formatPosted,
  formatSalary,
  formatSalaryParts,
  getJob,
  parseSearchParams,
  REMOTE_LABEL,
  reopenedAfter,
  salaryStats,
  sanitizeDescription,
  searchJobs,
  SENIORITY_LABEL,
  similarJobs,
  VISA_LABEL,
  type JobDetail,
} from "@samepath/search";
import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";
import { headers } from "next/headers";
import { after } from "next/server";
import { cache } from "react";
import { isMember, recordJobEvent, replyRecord } from "@samepath/employers";
import { track } from "@samepath/ops";
import {
  getAnswers,
  clickedApply,
  getApplication,
  getProfile,
  getTailoredResume,
  roleFit,
  roleSkills,
  savedJobIds,
  skillKey,
  skillLabel,
  skillsInText,
} from "@samepath/members";
import {
  companySizeLabel,
  companyStageLabel,
  formatLastRound,
  htmlToText,
  INDUSTRY_LABEL,
  JOB_CATEGORY_LABEL,
  type Industry,
  type JobCategory,
} from "@samepath/core";
import { db } from "@/lib/db";
import { fitsFor } from "@/lib/fit";
import { stagesFor } from "@/lib/stages";
import { currentUserId } from "@/lib/session";
import { ReportJob } from "../../../_components/ReportJob";
import { SaveJobButton } from "../../../_components/SaveJobButton";
import { CopyLink } from "../../../_components/CopyLink";
import { ApplicationTracker } from "../../../_components/ApplicationTracker";
import { AnswersCopy } from "../../../_components/Answers";
import { companyPath, jobPath, siteUrl } from "@/lib/urls";
import { JobCard } from "../../../_components/JobCard";
import { MatchPanel } from "../../../_components/MatchPanel";
import { CompanyMark } from "../../../_components/CompanyMark";
import { CompanyCard } from "./CompanyCard";
import { MarketPay } from "./MarketPay";

/** Pay context: similar titles first; if too few list pay, the same level across samepath. */
async function marketFor(job: JobDetail) {
  if (job.salaryMin === null || job.salaryMax === null || job.salaryCurrency !== "USD") return null;
  if (!job.salaryPeriod) return null;
  const similar = await salaryStats(db(), parseSearchParams({ q: job.title }));
  if (similar.count >= 5) return { stats: similar, comparedWith: "similar roles" };
  const level = SENIORITY_LABEL[job.seniority];
  if (!level) return null;
  const byLevel = await salaryStats(db(), parseSearchParams({ seniority: job.seniority }));
  return { stats: byLevel, comparedWith: `${level.toLowerCase()} roles` };
}

export const dynamic = "force-dynamic";

/**
 * Phones: room at the end of the page so the footer clears the tab bar and the apply bar, and the
 * cookie notice sits above the apply bar instead of covering pay and Apply.
 */
const APPLY_BAR_ROOM =
  "@media (max-width: 759px) { body { padding-bottom: calc(var(--tabbar-h) + 64px + env(safe-area-inset-bottom)); } .cookie-notice { bottom: calc(var(--tabbar-h) + 64px + env(safe-area-inset-bottom) + var(--space-2)); } }";

type Props = {
  params: Promise<{ id: string; slug: string }>;
  searchParams: Promise<{ report?: string }>;
};

const shortDate = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" });

const loadJob = cache((id: string) => getJob(db(), id));

const EMPLOYMENT_LABEL: Record<string, string> = {
  full_time: "Full-time",
  part_time: "Part-time",
  contract: "Contract",
  internship: "Internship",
  temporary: "Temporary",
};

const ATS_LABEL: Record<string, string> = {
  greenhouse: "Greenhouse",
  lever: "Lever",
  ashby: "Ashby",
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const job = await loadJob(id);
  if (!job) return { title: "Job not found", robots: { index: false } };
  const salary = formatSalary(job.salaryMin, job.salaryMax, job.salaryCurrency, job.salaryPeriod);
  const description = [`${job.title} at ${job.companyName}`, job.location, salary]
    .filter(Boolean)
    .join(" · ");
  return {
    title: `${job.title} at ${job.companyName}`,
    description,
    alternates: { canonical: jobPath(job) },
    robots: job.closedAt || job.reviewStatus ? { index: false, follow: true } : undefined,
    openGraph: {
      title: `${job.title} at ${job.companyName}`,
      description,
      type: "website",
      url: jobPath(job),
    },
  };
}

/** schema.org JobPosting, so open listings can appear in Google for Jobs. */
function jobPostingJsonLd(job: JobDetail, description: string) {
  const unit: Record<string, string> = {
    year: "YEAR",
    month: "MONTH",
    week: "WEEK",
    day: "DAY",
    hour: "HOUR",
  };
  const type: Record<string, string> = {
    full_time: "FULL_TIME",
    part_time: "PART_TIME",
    contract: "CONTRACTOR",
    internship: "INTERN",
    temporary: "TEMPORARY",
  };
  return {
    "@context": "https://schema.org",
    "@type": "JobPosting",
    title: job.title,
    description,
    identifier: { "@type": "PropertyValue", name: job.companyName, value: job.id },
    datePosted: (job.postedAt ?? job.lastSeenAt).toISOString(),
    validThrough: new Date(job.lastSeenAt.getTime() + 30 * 86_400_000).toISOString(),
    hiringOrganization: {
      "@type": "Organization",
      name: job.companyName,
      sameAs: `https://${job.companyDomain}`,
    },
    url: `${siteUrl()}${jobPath(job)}`,
    directApply: false,
    ...(type[job.employmentType] ? { employmentType: type[job.employmentType] } : {}),
    ...(job.remoteType === "remote"
      ? {
          jobLocationType: "TELECOMMUTE",
          applicantLocationRequirements: { "@type": "Country", name: "USA" },
        }
      : {}),
    ...(job.location
      ? {
          jobLocation: {
            "@type": "Place",
            address: { "@type": "PostalAddress", addressLocality: job.location },
          },
        }
      : {}),
    ...(job.salaryMin !== null && job.salaryCurrency && job.salaryPeriod
      ? {
          baseSalary: {
            "@type": "MonetaryAmount",
            currency: job.salaryCurrency,
            value: {
              "@type": "QuantitativeValue",
              minValue: job.salaryMin,
              maxValue: job.salaryMax,
              unitText: unit[job.salaryPeriod],
            },
          },
        }
      : {}),
  };
}

export default async function JobPage({ params, searchParams }: Props) {
  const { id, slug } = await params;
  const { report } = await searchParams;
  const job = await loadJob(id);
  if (!job) notFound();
  const canonical = jobPath(job);
  if (canonical !== `/jobs/${id}/${slug}`) permanentRedirect(canonical);
  const userId = await currentUserId();
  // Removed listings are gone; direct posts awaiting review are visible only to their company.
  if (job.hiddenAt) notFound();
  const unlisted = job.reviewStatus === "pending" || job.reviewStatus === "rejected";
  if (unlisted && !(userId && (await isMember(db(), userId, job.companyId)))) notFound();
  const userAgent = (await headers()).get("user-agent") ?? "";
  if (!unlisted && !/bot|crawl|spider|slurp|preview/i.test(userAgent)) {
    // After the response: view counting and analytics shouldn't hold up the page, and a bare
    // promise would be dropped when the serverless function is frozen.
    after(async () => {
      await recordJobEvent(db(), job.id, "view", userId);
      await track("job_viewed", { jobId: job.id, company: job.companyDomain, userId });
    });
  }
  const [isSaved, application, clicked, tailored, answers] = userId
    ? await Promise.all([
        savedJobIds(db(), userId, [job.id]).then((ids) => ids.has(job.id)),
        getApplication(db(), userId, job.id),
        clickedApply(db(), userId, job.id),
        getTailoredResume(db(), userId, job.id),
        // Only where you fill in the employer's own form.
        job.applyOnSamepath || job.closedAt ? null : getAnswers(db(), userId),
      ])
    : [false, undefined, false, null, null];

  // Earned by answering applicants within a week; only for roles people apply to here.
  const repliesFast =
    job.applyOnSamepath && !job.closedAt ? (await replyRecord(db(), job.companyId)).badge : false;
  const description = sanitizeDescription(job.descriptionHtml);
  // The employer's must-haves when they picked some (direct posts), else what the text names.
  const wanted = job.closedAt
    ? []
    : roleSkills(
        job.mustHaveSkills,
        skillsInText(`${job.title}\n${htmlToText(job.descriptionHtml)}`),
      );
  const mustHave = wanted.length > 0 && job.mustHaveSkills.length > 0;
  const profile = userId && wanted.length ? await getProfile(db(), userId) : null;
  const mine = profile ? new Set(profile.blocks.flatMap((b) => b.skills).map(skillKey)) : null;
  const levels = profile ? roleFit(wanted, profile).levels : {};
  const hasCount = mine ? wanted.filter((s) => mine.has(s)).length : 0;
  const salary = formatSalaryParts(
    job.salaryMin,
    job.salaryMax,
    job.salaryCurrency,
    job.salaryPeriod,
  );
  const posted = formatPosted(job.postedAt);
  const remote = REMOTE_LABEL[job.remoteType];
  const seniority = SENIORITY_LABEL[job.seniority];
  const companySize = companySizeLabel(job.companySize);
  const companyStage = companyStageLabel(job.companyStage);
  const lastRound = formatLastRound(job.companyLastRoundUsdM, job.companyLastRoundOn);
  const employment = EMPLOYMENT_LABEL[job.employmentType];
  const visa = VISA_LABEL[job.visaSponsorship ?? "unknown"];
  const field = job.category === "other" ? null : JOB_CATEGORY_LABEL[job.category as JobCategory];
  const industry = job.companyIndustry ? INDUSTRY_LABEL[job.companyIndustry as Industry] : null;
  const [ats] = job.sourceName.split(":");
  const source =
    job.sourceKind === "direct"
      ? "Posted directly by the employer"
      : `From ${job.companyName}’s ${ATS_LABEL[ats ?? ""] ?? "hiring system"} board`;
  const more = job.closedAt
    ? null
    : (
        await searchJobs(db(), {
          q: "",
          l: "",
          remote: [],
          seniority: [],
          category: [],
          industry: [],
          hourly: false,
          paid: false,
          visa: false,
          company: job.companyDomain,
          untracked: false,
          salary: undefined,
          posted: undefined,
          sort: undefined,
          page: undefined,
        })
      ).jobs
        .filter((j) => j.id !== job.id)
        .slice(0, 4);

  const [market, similar, directory, reopened] = await Promise.all([
    job.closedAt ? null : marketFor(job),
    job.closedAt || unlisted ? [] : similarJobs(db(), job, 4),
    companyDirectory(db(), { q: job.companyDomain, limit: 5 }),
    job.closedAt ? null : reopenedAfter(db(), job.id),
  ]);
  const companyStats = directory.find((c) => c.domain === job.companyDomain) ?? null;
  const listed = [...(more ?? []), ...similar].map((j) => j.id);
  const [fits, stages] = await Promise.all([fitsFor(listed), stagesFor(listed)]);

  return (
    <div className="sw-container job-page">
      {job.closedAt || unlisted ? null : (
        <script
          type="application/ld+json"
          // JSON-LD is data, not executable script; "<" is escaped so description HTML can't close the tag.
          dangerouslySetInnerHTML={{
            // nosemgrep: typescript.react.security.audit.react-dangerouslysetinnerhtml.react-dangerouslysetinnerhtml -- reviewed: JSON, not HTML, with "<" escaped
            __html: JSON.stringify(jobPostingJsonLd(job, description)).replace(/</g, "\\u003c"),
          }}
        />
      )}
      <nav aria-label="Breadcrumb" className="breadcrumb sw-small">
        <Link href="/jobs">Jobs</Link>
        <span aria-hidden="true"> / </span>
        <Link href={companyPath(job.companyDomain)}>{job.companyName}</Link>
      </nav>

      {unlisted ? (
        <div className="closed-notice review-notice" role="note">
          <Badge tone="ochre">
            {job.reviewStatus === "rejected" ? "Not approved" : "In review"}
          </Badge>
          <p>
            Only people at {job.companyName} can see this post until it’s approved.{" "}
            <Link href="/employers/dashboard">Back to your dashboard</Link>
          </p>
        </div>
      ) : null}

      {job.closedAt ? (
        <div className="closed-notice" role="note">
          <Badge tone="berry">Closed</Badge>
          <p>
            {job.companyName} stopped accepting applications for this role.{" "}
            <Link href={`/jobs?q=${encodeURIComponent(job.title)}`}>See similar open jobs</Link>.
          </p>
        </div>
      ) : null}

      <div className="job-layout">
        <article className="job-main" aria-labelledby="job-title">
          <header className="job-header job-hero">
            <CompanyMark name={job.companyName} domain={job.companyDomain} size="md" />
            <div className="job-hero-text">
              <p className="job-company">
                <Link href={companyPath(job.companyDomain)}>{job.companyName}</Link>
                {job.companyVerified ? <Badge tone="fern">Verified employer</Badge> : null}
              </p>
              <h1 id="job-title" className="sw-h1">
                {job.title}
              </h1>
              <p className="job-location">{[job.location, remote].filter(Boolean).join(" · ")}</p>
              <ul className="job-chips" aria-label="At a glance">
                {seniority ? <li>{seniority}</li> : null}
                {employment ? <li>{employment}</li> : null}
                {job.visaSponsorship === "yes" ? <li>{visa}</li> : null}
                {posted ? <li>{posted}</li> : null}
              </ul>
            </div>
          </header>
          <MatchPanel
            wanted={wanted}
            mine={mine}
            levels={levels}
            mustHave={mustHave}
            signedIn={!!userId}
            next={jobPath(job)}
          />
          {/* Feed headings are normalized to h3/h4, so this keeps the outline in order. */}
          <h2 className="sw-visually-hidden">About the role</h2>
          {/* nosemgrep: typescript.react.security.audit.react-dangerouslysetinnerhtml.react-dangerouslysetinnerhtml -- reviewed: description comes from sanitizeDescription() (sanitize-html allowlist) */}
          <div className="job-description" dangerouslySetInnerHTML={{ __html: description }} />
          {market && job.salaryMin !== null && job.salaryMax !== null && job.salaryPeriod ? (
            <MarketPay
              job={{
                salaryMin: job.salaryMin,
                salaryMax: job.salaryMax,
                salaryPeriod: job.salaryPeriod,
              }}
              stats={market.stats}
              comparedWith={market.comparedWith}
            />
          ) : null}
        </article>

        <aside className="job-aside" aria-label="Job summary">
          <Card className="job-summary">
            {wanted.length ? (
              <div className="job-summary-skills">
                <p className="sw-label">Skills</p>
                <p className="job-summary-fit">
                  {mine?.size
                    ? `You have ${String(hasCount)} of ${String(wanted.length)}`
                    : `Asks for ${String(wanted.length)}`}
                </p>
                <ul className="skill-strip-list" aria-label="Skills this role names">
                  {wanted.slice(0, 6).map((s) => (
                    <li key={s} className={mine?.has(s) ? "skill-tag is-mine" : "skill-tag"}>
                      {mine?.has(s) ? <span aria-hidden="true">✓ </span> : null}
                      {skillLabel(s)}
                    </li>
                  ))}
                  {wanted.length > 6 ? (
                    <li className="skill-tag">+{wanted.length - 6} more</li>
                  ) : null}
                </ul>
              </div>
            ) : null}
            <dl className="job-facts">
              {field ? (
                <>
                  <dt>Field</dt>
                  <dd>{field}</dd>
                </>
              ) : null}
              {industry ? (
                <>
                  <dt>Industry</dt>
                  <dd>{industry}</dd>
                </>
              ) : null}
              {employment ? (
                <>
                  <dt>Type</dt>
                  <dd>{employment}</dd>
                </>
              ) : null}
              {seniority ? (
                <>
                  <dt>Level</dt>
                  <dd>{seniority}</dd>
                </>
              ) : null}
              <dt>Pay</dt>
              <dd>
                {salary ? (
                  <>
                    <span className="sw-numeric">{salary.range}</span> {salary.period}
                    {job.salaryFromText ? (
                      <span className="sw-small sw-muted"> (from the description)</span>
                    ) : null}
                  </>
                ) : (
                  <span className="sw-muted">Not listed</span>
                )}
              </dd>
              {remote ? (
                <>
                  <dt>Arrangement</dt>
                  <dd>{remote}</dd>
                </>
              ) : null}
              {visa ? (
                <>
                  <dt>Visa</dt>
                  <dd>
                    {visa}
                    <span className="sw-visually-hidden">, according to the job description</span>
                  </dd>
                </>
              ) : null}
              {posted ? (
                <>
                  <dt>Posted</dt>
                  <dd>{posted.replace("Posted ", "")}</dd>
                </>
              ) : null}
              {reopened ? (
                <>
                  <dt>Open again</dt>
                  <dd>
                    {job.companyName} closed this role on {shortDate.format(reopened)}, then
                    reposted it
                  </dd>
                </>
              ) : null}
              {companySize ? (
                <>
                  <dt>Company size</dt>
                  <dd>{companySize}</dd>
                </>
              ) : null}
              {companyStage ? (
                <>
                  <dt>Company stage</dt>
                  <dd>{companyStage}</dd>
                </>
              ) : null}
              {lastRound ? (
                <>
                  <dt>Last raised</dt>
                  <dd>{lastRound}</dd>
                </>
              ) : null}
              <dt>Source</dt>
              <dd>{source}</dd>
              <dt>Last checked</dt>
              <dd>{formatPosted(job.lastSeenAt)?.replace("Posted ", "") ?? "recently"}</dd>
            </dl>
            {repliesFast ? (
              <p
                className="reply-badge"
                title={`${job.companyName} answered at least 9 in 10 recent applicants within 7 days`}
              >
                <span aria-hidden="true">✓</span> Replies within a week
              </p>
            ) : null}
            {job.closedAt ? null : job.applyOnSamepath ? (
              <ButtonLink href={`/jobs/${job.id}/application`} variant="primary" block>
                Apply with your samepath profile
              </ButtonLink>
            ) : (
              <ButtonLink
                href={`/jobs/${job.id}/apply`}
                variant="primary"
                block
                target="_blank"
                rel="noopener nofollow"
              >
                Apply on {job.companyName}’s site
                <span className="sw-visually-hidden"> (opens in a new tab)</span>
              </ButtonLink>
            )}
            {job.closedAt || unlisted ? null : (
              <ButtonLink
                href={
                  userId
                    ? `/jobs/${job.id}/resume`
                    : `/signin?next=${encodeURIComponent(`/jobs/${job.id}/resume`)}`
                }
                variant="secondary"
                block
              >
                Tailor my resume
              </ButtonLink>
            )}
            {tailored ? (
              <p className="sw-small tailored-note">
                Resume downloaded{" "}
                {tailored.downloadedAt.toLocaleDateString("en-US", {
                  month: "short",
                  day: "numeric",
                  timeZone: "UTC",
                })}
                . <Link href={`/jobs/${job.id}/resume?sent=1`}>See what you sent</Link>
              </p>
            ) : null}
            <SaveJobButton
              jobId={job.id}
              saved={isSaved}
              back={canonical}
              title={job.title}
              size="md"
            />
            {unlisted ? null : (
              <CopyLink url={`${siteUrl()}${canonical}`} label="Copy job link" block />
            )}
            {unlisted ? null : (
              <ApplicationTracker
                jobId={job.id}
                title={job.title}
                companyName={job.companyName}
                back={canonical}
                status={application}
                clicked={clicked}
              />
            )}
            {answers && !unlisted ? <AnswersCopy answers={answers} /> : null}
            <p className="sw-small sw-muted">
              You’ll apply on the employer’s own site. samepath never sees your application.
            </p>
          </Card>
          {companyStats && !unlisted ? <CompanyCard company={companyStats} /> : null}
          {unlisted ? null : <ReportJob jobId={job.id} back={canonical} status={report} />}
        </aside>
      </div>

      {more?.length ? (
        <section className="more-jobs" aria-labelledby="more-heading">
          <h2 id="more-heading" className="sw-h2">
            More at {job.companyName}
          </h2>
          <ol className="job-grid">
            {more.map((j) => (
              <li key={j.id}>
                <JobCard
                  job={j}
                  showCompany={false}
                  fit={fits.get(j.id)}
                  applied={stages.get(j.id)}
                />
              </li>
            ))}
          </ol>
          <Link href={companyPath(job.companyDomain)}>See all {job.companyName} jobs</Link>
        </section>
      ) : null}

      {similar.length ? (
        <section className="similar-jobs" aria-labelledby="similar-heading">
          <h2 id="similar-heading" className="sw-h2">
            Similar jobs at other companies
          </h2>
          <ol className="job-grid">
            {similar.map((j) => (
              <li key={j.id}>
                <JobCard job={j} fit={fits.get(j.id)} applied={stages.get(j.id)} />
              </li>
            ))}
          </ol>
        </section>
      ) : null}

      {/* Phones: how you fit and Apply stay in reach while reading, just above the tab bar. */}
      {job.closedAt || unlisted ? null : <style>{APPLY_BAR_ROOM}</style>}
      {job.closedAt || unlisted ? null : (
        <div className="apply-bar">
          <span className="apply-bar-pay">
            {wanted.length ? (
              mine?.size ? (
                <>
                  <span className="sw-numeric">
                    {hasCount} of {wanted.length}
                  </span>{" "}
                  <span className="sw-small sw-muted">skills match</span>
                </>
              ) : (
                <>
                  <span className="sw-numeric">{wanted.length}</span>{" "}
                  <span className="sw-small sw-muted">
                    {wanted.length === 1 ? "skill" : "skills"} asked for
                  </span>
                </>
              )
            ) : (
              <span className="sw-small sw-muted">{job.companyName}</span>
            )}
          </span>
          {job.applyOnSamepath ? (
            <ButtonLink href={`/jobs/${job.id}/application`} variant="primary">
              Apply
              <span className="sw-visually-hidden"> with your samepath profile</span>
            </ButtonLink>
          ) : (
            <ButtonLink
              href={`/jobs/${job.id}/apply`}
              variant="primary"
              target="_blank"
              rel="noopener nofollow"
            >
              Apply
              <span className="sw-visually-hidden">
                {" "}
                at {job.companyName}’s site (opens in a new tab)
              </span>
            </ButtonLink>
          )}
        </div>
      )}
    </div>
  );
}
