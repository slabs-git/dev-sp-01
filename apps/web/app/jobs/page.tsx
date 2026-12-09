import type { Metadata } from "next";
import { Badge, EmptyState } from "@samepath/ui";
import { parseSearchParams, searchJobs, toQueryString } from "@samepath/search";
import Link from "next/link";
import { savedJobIds, skillLabel, understandSearch } from "@samepath/members";
import { db } from "@/lib/db";
import { currentUserId } from "@/lib/session";
import { SaveSearchForm } from "./SaveSearchForm";
import { JobCard } from "../_components/JobCard";
import { Pagination } from "../_components/Pagination";
import { SearchFilters } from "./SearchFilters";
import { ActiveFilters, activeChips } from "./ActiveFilters";

export const dynamic = "force-dynamic";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

/** Plain-language searches ("remote senior Go jobs over $180k") are read into filters first. */
async function readParams(searchParams: Props["searchParams"]) {
  const typed = parseSearchParams(await searchParams);
  const asked = understandSearch(typed);
  return { typed, asked, params: asked?.params ?? typed };
}

function headingFor(p: ReturnType<typeof parseSearchParams>) {
  if (p.q) return `${p.q} jobs`;
  if (p.skills?.length) return `Jobs using ${p.skills.map(skillLabel).join(", ")}`;
  return "Tech jobs";
}

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const { asked, params: p } = await readParams(searchParams);
  const what = headingFor(p);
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
    !p.skills?.length &&
    !p.exact &&
    !asked &&
    (p.page ?? 1) === 1;
  return {
    title: `${what}${where}`,
    description: `${what}${where} from employers’ own hiring systems, with salary ranges up front.`,
    alternates: { canonical: `/jobs${toQueryString({ q: p.q, l: p.l })}` },
    robots: indexable ? undefined : { index: false, follow: true },
  };
}

export default async function JobsPage({ searchParams }: Props) {
  const { typed, asked, params } = await readParams(searchParams);
  const [result, userId] = await Promise.all([searchJobs(db(), params), currentUserId()]);
  const saved = userId
    ? await savedJobIds(
        db(),
        userId,
        result.jobs.map((j) => j.id),
      )
    : new Set<string>();
  const here = `/jobs${toQueryString(params)}`;
  const heading = headingFor(params);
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
        {asked ? (
          <div className="search-understood">
            <p className="sw-small search-understood-chips">
              <span className="sw-body-strong">Searching for</span>
              {asked.understood.map((u) => (
                <Badge key={u} tone="fern" dot={false}>
                  {u}
                </Badge>
              ))}
            </p>
            <p className="sw-small sw-muted">
              We read “{typed.q}” as these filters. Change them under Filters, or{" "}
              <Link href={`/jobs${toQueryString({ ...typed, exact: true, page: 1 })}`}>
                search these exact words
              </Link>
              .
            </p>
          </div>
        ) : null}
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
