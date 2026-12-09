import type { Metadata } from "next";
import { EmptyState } from "@samepath/ui";
import { parseSearchParams, searchJobs, toQueryString } from "@samepath/search";
import Link from "next/link";
import { savedJobIds } from "@samepath/members";
import { db } from "@/lib/db";
import { currentUserId } from "@/lib/session";
import { SaveSearchForm } from "./SaveSearchForm";
import { JobCard } from "../_components/JobCard";
import { Pagination } from "../_components/Pagination";
import { SearchFilters } from "./SearchFilters";
import { ActiveFilters, activeChips } from "./ActiveFilters";

export const dynamic = "force-dynamic";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const p = parseSearchParams(await searchParams);
  const what = p.q ? `${p.q} jobs` : "Tech jobs";
  const where = p.l ? ` in ${p.l}` : "";
  // Filtered and paginated result pages are not indexed; landing pages carry search traffic (M4).
  const indexable =
    !p.remote.length &&
    !p.seniority.length &&
    !p.salary &&
    !p.paid &&
    !p.visa &&
    !p.posted &&
    !p.sort &&
    !p.company &&
    (p.page ?? 1) === 1;
  return {
    title: `${what}${where}`,
    description: `${what}${where} from employers’ own hiring systems, with salary ranges up front.`,
    alternates: { canonical: `/jobs${toQueryString({ q: p.q, l: p.l })}` },
    robots: indexable ? undefined : { index: false, follow: true },
  };
}

export default async function JobsPage({ searchParams }: Props) {
  const params = parseSearchParams(await searchParams);
  const [result, userId] = await Promise.all([searchJobs(db(), params), currentUserId()]);
  const saved = userId
    ? await savedJobIds(
        db(),
        userId,
        result.jobs.map((j) => j.id),
      )
    : new Set<string>();
  const here = `/jobs${toQueryString(params)}`;
  const heading = params.q ? `${params.q} jobs` : "Tech jobs";
  const chips = activeChips(params);
  return (
    <div className="sw-container">
      <div className="search-head">
        <h1 className="sw-h1">
          {heading}
          {params.l ? ` in ${params.l}` : ""}
        </h1>
        <p className="sw-muted" role="status">
          <span className="sw-numeric">{result.total.toLocaleString("en-US")}</span> open{" "}
          {result.total === 1 ? "job" : "jobs"}
          {params.company ? (
            <>
              {" "}
              at <span className="sw-body-strong">{params.company}</span>
            </>
          ) : null}
        </p>
      </div>
      <div className="search-layout">
        <aside className="search-filters" aria-label="Filters">
          <h2 className="sw-h3 filters-title">Filters</h2>
          <SearchFilters params={params} />
        </aside>
        <section aria-labelledby="results-heading" className="search-results">
          <h2 id="results-heading" className="sw-visually-hidden">
            Results
          </h2>
          {/* Alerts only make sense for a narrowed search, so the form waits for one; it sits
              with the results so it's clear which search it saves. */}
          {chips.length ? (
            <div className="results-bar">
              <ActiveFilters params={params} chips={chips} />
              <SaveSearchForm
                query={toQueryString({ ...params, sort: undefined, page: undefined })}
              />
            </div>
          ) : null}
          {result.jobs.length ? (
            <>
              <ol className="job-list">
                {result.jobs.map((job) => (
                  <li key={job.id}>
                    <JobCard job={job} save={{ saved: saved.has(job.id), back: here }} />
                  </li>
                ))}
              </ol>
              <Pagination params={params} page={result.page} pageCount={result.pageCount} />
            </>
          ) : (
            <EmptyState
              title="No jobs match yet"
              action={<Link href="/jobs">Clear all filters</Link>}
            >
              Try a broader keyword, a nearby city, or fewer filters. New roles arrive several times
              a day.
            </EmptyState>
          )}
        </section>
      </div>
    </div>
  );
}
