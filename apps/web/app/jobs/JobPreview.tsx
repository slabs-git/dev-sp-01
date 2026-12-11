import Link from "next/link";
import type { JobPreviewData } from "@/lib/preview";
import { CompanyMark } from "../_components/CompanyMark";

/**
 * The selected job beside the results on wide screens (the split view job sites use). Plain
 * markup from plain data, so the server renders the first one and the client swaps in the next.
 */
export function JobPreview({ job }: { job: JobPreviewData }) {
  return (
    <article className="preview" aria-labelledby="preview-title" data-job-id={job.id}>
      <header className="preview-head">
        <div className="preview-company">
          <CompanyMark name={job.companyName} domain={job.companyDomain} size="md" />
          <p>
            <Link href={job.companyPath} prefetch={false}>
              {job.companyName}
            </Link>
            {job.companyVerified ? (
              <span className="preview-verified sw-small"> · Verified employer</span>
            ) : null}
          </p>
        </div>
        <h2 id="preview-title" className="sw-h2 preview-title">
          {job.title}
        </h2>
        <p className="sw-muted preview-where">
          {[job.location, job.posted].filter(Boolean).join(" · ")}
        </p>
        <div className="preview-pay">
          {job.salary ? (
            <p>
              <span className="preview-pay-range sw-numeric">{job.salary.range}</span>{" "}
              <span className="sw-small sw-muted">{job.salary.period}</span>
              {job.salaryFromText ? (
                <span className="sw-small sw-muted"> · from the description</span>
              ) : null}
            </p>
          ) : (
            <p className="sw-muted">Pay not listed by the employer</p>
          )}
        </div>
        {job.facts.length ? (
          <ul className="preview-facts" aria-label="Job details">
            {job.facts.map((f) => (
              <li key={f}>{f}</li>
            ))}
          </ul>
        ) : null}
        <div className="preview-actions">
          {job.closed ? (
            <p className="sw-small sw-muted">This role is closed.</p>
          ) : (
            <a
              className="sw-btn sw-btn-primary sw-btn-md"
              href={`/jobs/${job.id}/apply`}
              target="_blank"
              rel="noopener nofollow"
            >
              Apply on {job.companyName}’s site
              <span className="sw-visually-hidden"> (opens in a new tab)</span>
            </a>
          )}
          <Link className="sw-btn sw-btn-secondary sw-btn-md" href={job.path} prefetch={false}>
            Open full page
            <span className="sw-visually-hidden">: {job.title}</span>
          </Link>
        </div>
      </header>
      {/* nosemgrep: typescript.react.security.audit.react-dangerouslysetinnerhtml.react-dangerouslysetinnerhtml -- reviewed: descriptionHtml comes from sanitizeDescription() (sanitize-html allowlist) */}
      <div
        className="job-description preview-body"
        dangerouslySetInnerHTML={{ __html: job.descriptionHtml }}
      />
    </article>
  );
}
