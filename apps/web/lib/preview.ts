import "server-only";
import { htmlToText } from "@samepath/core";
import { skillLabel, skillsInText } from "@samepath/members";
import {
  formatPosted,
  formatSalaryParts,
  REMOTE_LABEL,
  sanitizeDescription,
  SENIORITY_LABEL,
  VISA_LABEL,
  type JobDetail,
} from "@samepath/search";
import { companyPath, jobPath } from "./urls";

const EMPLOYMENT_LABEL: Record<string, string> = {
  full_time: "Full-time",
  part_time: "Part-time",
  contract: "Contract",
  internship: "Internship",
  temporary: "Temporary",
};

/** What the search page's preview pane shows: plain data, so the client can render it too. */
export type JobPreviewData = {
  id: string;
  title: string;
  companyName: string;
  companyDomain: string;
  companyPath: string;
  companyVerified: boolean;
  path: string;
  location: string | null;
  /** Skills the listing names, as labels: what the preview leads with. */
  skills: string[];
  /** Plain facts, pay among them. */
  facts: string[];
  posted: string | null;
  /** Sanitized description HTML. */
  descriptionHtml: string;
  closed: boolean;
};

/** Listed jobs only: removed jobs and direct posts that aren't approved never preview. */
export function previewable(job: JobDetail | null): job is JobDetail {
  return (
    !!job && !job.hiddenAt && job.reviewStatus !== "pending" && job.reviewStatus !== "rejected"
  );
}

export function toPreview(job: JobDetail): JobPreviewData {
  const visa = job.visaSponsorship === "yes" ? VISA_LABEL.yes : "";
  const pay = formatSalaryParts(job.salaryMin, job.salaryMax, job.salaryCurrency, job.salaryPeriod);
  return {
    id: job.id,
    title: job.title,
    companyName: job.companyName,
    companyDomain: job.companyDomain,
    companyPath: companyPath(job.companyDomain),
    companyVerified: job.companyVerified,
    path: jobPath(job),
    location: job.location,
    skills: job.closedAt
      ? []
      : skillsInText(`${job.title}\n${htmlToText(job.descriptionHtml)}`).map(skillLabel),
    facts: [
      REMOTE_LABEL[job.remoteType],
      SENIORITY_LABEL[job.seniority],
      EMPLOYMENT_LABEL[job.employmentType],
      visa,
      pay ? `${pay.range} ${pay.period}` : "",
    ].filter((f): f is string => !!f),
    posted: formatPosted(job.postedAt),
    descriptionHtml: sanitizeDescription(job.descriptionHtml),
    closed: !!job.closedAt,
  };
}
