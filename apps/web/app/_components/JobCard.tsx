import { companyContextLine } from "@samepath/core";
import { Badge } from "@samepath/ui";
import {
  formatPosted,
  formatSalaryParts,
  REMOTE_LABEL,
  SENIORITY_LABEL,
  VISA_LABEL,
  type JobSummary,
} from "@samepath/search";
import Link from "next/link";
import { companyPath, jobPath } from "@/lib/urls";
import { CompanyMark } from "./CompanyMark";
import { PayBar } from "./PayBar";
import { SaveJobButton } from "./SaveJobButton";

/**
 * One job as a row: mark, title and plain-text facts, then pay with its bar (the brand promise
 * gets its own column), then freshness and Save. Rows sit on hairlines rather than in boxes.
 */
export function JobCard({
  job,
  showCompany = true,
  save,
  closed = false,
}: {
  job: JobSummary;
  showCompany?: boolean;
  /** Show a Save toggle: whether it's saved, and where to come back to after toggling. */
  save?: { saved: boolean; back: string };
  closed?: boolean;
}) {
  const salary = formatSalaryParts(
    job.salaryMin,
    job.salaryMax,
    job.salaryCurrency,
    job.salaryPeriod,
  );
  const posted = formatPosted(job.postedAt);
  const remote = REMOTE_LABEL[job.remoteType];
  const seniority = SENIORITY_LABEL[job.seniority];
  // Posted today or yesterday: what job sites flag as new.
  const fresh = !closed && (posted === "Posted today" || posted === "Posted yesterday");
  const context = showCompany ? companyContextLine(job.companyStage, job.companySize) : null;
  // Plain words in one line, not a row of pills: where, how, what level, and the visa yes (on a
  // row, "no" is noise for most readers; the job page says both).
  const facts: { text: string; tone?: "fern" }[] = [
    ...(job.location ? [{ text: job.location }] : []),
    // "Remote (US)" already says it.
    ...(remote && !job.location?.toLowerCase().startsWith(remote.toLowerCase())
      ? [job.remoteType === "remote" ? { text: remote, tone: "fern" as const } : { text: remote }]
      : []),
    ...(seniority ? [{ text: seniority }] : []),
    ...(job.visaSponsorship === "yes"
      ? [{ text: VISA_LABEL.yes ?? "Sponsors visas", tone: "fern" as const }]
      : []),
  ];
  return (
    <article
      className={showCompany ? "job-card job-card-with-mark" : "job-card"}
      data-job-id={job.id}
    >
      {showCompany ? (
        <CompanyMark name={job.companyName} domain={job.companyDomain} className="job-card-mark" />
      ) : null}
      <h3 className="sw-h3 job-card-title">
        {/* No viewport prefetch: a feed has dozens of cards, and each prefetch costs a request and
            main-thread time while the page is loading. Navigation still works as normal. */}
        <Link href={jobPath(job)} prefetch={false}>
          {job.title}
        </Link>
      </h3>
      <p className="job-card-meta">
        {showCompany ? (
          <>
            <Link
              href={companyPath(job.companyDomain)}
              className="job-card-company"
              prefetch={false}
            >
              {job.companyName}
            </Link>
            {context ? (
              <>
                <span aria-hidden="true"> · </span>
                <span className="job-card-context">{context}</span>
              </>
            ) : null}
          </>
        ) : null}
        {facts.map((f, i) => (
          <span key={f.text} className={f.tone ? `job-card-fact is-${f.tone}` : "job-card-fact"}>
            {showCompany || i > 0 ? <span aria-hidden="true"> · </span> : null}
            {f.text}
          </span>
        ))}
        {closed ? (
          <>
            {" "}
            <Badge tone="berry">Closed</Badge>
          </>
        ) : null}
      </p>
      <div className="job-card-pay">
        {salary ? (
          <span className="job-card-salary">
            <span className="sw-numeric">{salary.range}</span>{" "}
            <span className="sw-small sw-muted">{salary.period}</span>
          </span>
        ) : (
          <span className="sw-small sw-muted job-card-nopay">Pay not listed</span>
        )}
        <PayBar
          min={job.salaryMin}
          max={job.salaryMax}
          currency={job.salaryCurrency}
          period={job.salaryPeriod}
        />
      </div>
      {posted || save || fresh ? (
        <div className="job-card-foot">
          {fresh ? <span className="job-card-new">New</span> : null}
          {/* Shown once you've opened this job in the split view. */}
          <span className="job-card-viewed sw-small">Viewed</span>
          {posted ? <span className="sw-small sw-muted job-card-posted">{posted}</span> : null}
          {save ? (
            <SaveJobButton jobId={job.id} saved={save.saved} back={save.back} title={job.title} />
          ) : null}
        </div>
      ) : null}
    </article>
  );
}
