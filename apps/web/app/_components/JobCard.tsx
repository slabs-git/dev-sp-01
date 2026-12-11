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
import { SaveJobButton } from "./SaveJobButton";

/** One search result. The title is the link; salary sits first because it's the brand promise. */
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
            {job.location ? <span aria-hidden="true"> · </span> : null}
          </>
        ) : null}
        {job.location ? <span>{job.location}</span> : null}
      </p>
      {/* Two groups, so on phones the date and Save always share their own line instead of
          wrapping wherever the badges happen to end. */}
      <div className="job-card-row">
        <div className="job-card-tags">
          {fresh ? <span className="job-card-new">New</span> : null}
          {salary ? (
            <span className="job-card-salary">
              <span className="sw-numeric">{salary.range}</span>{" "}
              <span className="sw-small sw-muted">{salary.period}</span>
            </span>
          ) : (
            <span className="sw-small sw-muted">Pay not listed</span>
          )}
          {remote ? (
            <Badge tone={job.remoteType === "remote" ? "fern" : "neutral"}>{remote}</Badge>
          ) : null}
          {seniority ? <Badge dot={false}>{seniority}</Badge> : null}
          {/* Only the yes: on a card, "no" is noise for most readers. The job page says both. */}
          {job.visaSponsorship === "yes" ? <Badge dot={false}>{VISA_LABEL.yes}</Badge> : null}
          {closed ? <Badge tone="berry">Closed</Badge> : null}
        </div>
        {posted || save ? (
          <div className="job-card-foot">
            {/* Shown once you've opened this job in the split view. */}
            <span className="job-card-viewed sw-small">Viewed</span>
            {posted ? <span className="sw-small sw-muted job-card-posted">{posted}</span> : null}
            {save ? (
              <SaveJobButton jobId={job.id} saved={save.saved} back={save.back} title={job.title} />
            ) : null}
          </div>
        ) : null}
      </div>
    </article>
  );
}
