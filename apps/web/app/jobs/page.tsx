import type { Metadata } from "next";
import { Badge, EmptyState } from "@samepath/ui";
import { JOB_CATEGORY_LABEL } from "@samepath/core";
import {
  countJobs,
  getJob,
  parseSearchParams,
  searchFacets,
  searchJobs,
  toQueryString,
  type SearchParams,
} from "@samepath/search";
import Link from "next/link";
import {
  applicationStages,
  listHiddenCompanies,
  savedJobIds,
  skillLabel,
  understandSearch,
} from "@samepath/members";
import { db } from "@/lib/db";
import { fitsFor } from "@/lib/fit";
import { previewable, toPreview } from "@/lib/preview";
import { currentUserId } from "@/lib/session";
import { SaveSearchForm } from "./SaveSearchForm";
import { JobCard } from "../_components/JobCard";
import { Pagination } from "../_components/Pagination";
import { SearchFilters } from "./SearchFilters";
import { ActiveFilters, activeChips } from "./ActiveFilters";
import { SkillStrip } from "../_components/SkillStrip";
import { topSkills } from "@/lib/skill-summary";
import { ShortcutsHelp } from "../_components/ShortcutsHelp";
import { SplitView } from "./SplitView";

export const dynamic = "force-dynamic";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const SORTS = [
  { value: "relevance", label: "Best match" },
  { value: "newest", label: "Newest" },
  { value: "salary", label: "Highest pay" },
] as const;

/** Plain-language searches ("remote senior Go jobs over $180k") are read into filters first. */
async function readParams(searchParams: Props["searchParams"]) {
  const raw = await searchParams;
  const typed = parseSearchParams(raw);
  const asked = understandSearch(typed);
  // The job shown beside the results on wide screens. Not part of the search itself.
  const job = typeof raw.job === "string" && UUID.test(raw.job) ? raw.job : undefined;
  return { typed, asked, params: asked?.params ?? typed, job };
}

function headingFor(p: SearchParams) {
  if (p.q) return `${p.q} jobs`;
  if (p.skills?.length) return `Jobs using ${p.skills.map(skillLabel).join(", ")}`;
  if (p.category.length === 1) return `${JOB_CATEGORY_LABEL[p.category[0]!]} jobs`;
  return "All jobs";
}

/** Sort as links: no JavaScript needed, and each order has its own URL. */
function SortLinks({ params }: { params: SearchParams }) {
  const current = params.sort ?? (params.q || params.skills?.length ? "relevance" : "newest");
  return (
    <nav className="sort-links sw-small" aria-label="Sort results">
      <span className="sw-muted">Sort by</span>
      {SORTS.map((s) => (
        <Link
          key={s.value}
          href={`/jobs${toQueryString({ ...params, sort: s.value, page: 1 })}`}
          aria-current={current === s.value ? "true" : undefined}
          prefetch={false}
          rel="nofollow"
        >
          {s.label}
        </Link>
      ))}
    </nav>
  );
}

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const { asked, params: p, job } = await readParams(searchParams);
  const what = headingFor(p);
  const where = p.l ? ` in ${p.l}` : "";
  // Filtered and paginated result pages are not indexed; landing pages carry search traffic (M4).
  const indexable =
    !p.remote.length &&
    !p.seniority.length &&
    !p.salary &&
    !p.paid &&
    !p.visa &&
    !p.category.length &&
    !p.industry.length &&
    !p.hourly &&
    !p.untracked &&
    !p.posted &&
    !p.sort &&
    !p.company &&
    !p.skills?.length &&
    !p.exact &&
    !asked &&
    !job &&
    (p.page ?? 1) === 1;
  return {
    title: `${what}${where}`,
    description: `${what}${where} from employers’ own hiring systems, with the skills each one asks for.`,
    alternates: { canonical: `/jobs${toQueryString({ q: p.q, l: p.l })}` },
    robots: indexable ? undefined : { index: false, follow: true },
  };
}

export default async function JobsPage({ searchParams }: Props) {
  const { typed, asked, params: read, job: picked } = await readParams(searchParams);
  const userId = await currentUserId();
  // "Hide jobs I track" needs to know whose jobs to leave out.
  // Companies the person hid stay out of every search (unless one is asked for by name).
  const params = userId
    ? { ...read, hiddenBy: userId, ...(read.untracked ? { trackedBy: userId } : {}) }
    : read;
  const [result, facets, hiddenCount] = await Promise.all([
    searchJobs(db(), params),
    searchFacets(db(), params),
    userId && !params.company
      ? listHiddenCompanies(db(), userId).then((h) => h.length)
      : Promise.resolve(0),
  ]);
  // The job beside the results on wide screens: the one in the URL, or else the first result.
  const selectedId = picked ?? result.jobs[0]?.id;
  const [saved, stages, selected] = await Promise.all([
    userId
      ? savedJobIds(
          db(),
          userId,
          result.jobs.map((j) => j.id),
        )
      : Promise.resolve(new Set<string>()),
    userId
      ? applicationStages(
          db(),
          userId,
          result.jobs.map((j) => j.id),
        )
      : Promise.resolve(new Map<string, never>()),
    selectedId ? getJob(db(), selectedId) : Promise.resolve(null),
  ]);
  const fits = await fitsFor(result.jobs.map((j) => j.id));
  // Skills already searched for are in the chips; the strip suggests the next ones.
  const asking = topSkills(fits.values(), 12)
    .filter((s) => !params.skills?.includes(s.key))
    .slice(0, 8);
  const preview = previewable(selected) ? toPreview(selected) : null;
  const here = `/jobs${toQueryString(params)}`;
  const heading = headingFor(params);
  const chips = activeChips(params);
  // No results: how many jobs each filter is hiding, so one tap gets back to some. These counts
  // only run on an empty page, so a normal search pays nothing for them.
  const rescues = result.total
    ? []
    : (
        await Promise.all(
          chips.slice(0, 8).map(async (c) => ({
            chip: c,
            n: await countJobs(db(), { ...params, ...c.without, page: undefined }),
          })),
        )
      )
        .filter((r) => r.n > 0)
        .sort((a, b) => b.n - a.n)
        .slice(0, 3);
  return (
    <div className="sw-container search-page">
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
          {hiddenCount ? (
            <>
              {" · "}
              <Link href="/account#hidden" className="hidden-companies-link">
                {hiddenCount === 1 ? "1 company hidden" : `${hiddenCount} companies hidden`}
              </Link>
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
              We read “{typed.q}” as these filters. Change them with the filters below, or{" "}
              <Link href={`/jobs${toQueryString({ ...typed, exact: true, page: 1 })}`}>
                search these exact words
              </Link>
              .
            </p>
          </div>
        ) : null}
      </div>
      <SearchFilters params={params} facets={facets} signedIn={Boolean(userId)} />
      <ShortcutsHelp />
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
            <div className="results-meta">
              <SkillStrip
                skills={asking}
                label={
                  result.pageCount > 1
                    ? "Skills the jobs on this page ask for"
                    : "Skills these jobs ask for"
                }
                href={(key) =>
                  `/jobs${toQueryString({ ...params, skills: [...(params.skills ?? []), key], page: undefined })}`
                }
              />
              <SortLinks params={params} />
            </div>
            <SplitView initial={preview}>
              <ol className="job-list">
                {result.jobs.map((job) => (
                  <li key={job.id}>
                    <JobCard
                      job={job}
                      save={{ saved: saved.has(job.id), back: here }}
                      fit={fits.get(job.id)}
                      applied={stages.get(job.id)}
                      hide={userId && !params.company ? { back: here } : undefined}
                    />
                  </li>
                ))}
              </ol>
              <Pagination params={params} page={result.page} pageCount={result.pageCount} />
            </SplitView>
          </>
        ) : (
          <EmptyState
            title="No jobs match yet"
            action={
              <>
                {rescues.length ? (
                  <ul className="empty-rescue" aria-label="Searches with results">
                    {rescues.map(({ chip, n }) => (
                      <li key={chip.key}>
                        <Link
                          href={`/jobs${toQueryString({ ...params, ...chip.without, page: 1 })}`}
                          prefetch={false}
                        >
                          Without {chip.label}: {n.toLocaleString("en-US")}{" "}
                          {n === 1 ? "job" : "jobs"}
                        </Link>
                      </li>
                    ))}
                  </ul>
                ) : null}
                <Link href="/jobs">Clear all filters</Link>
              </>
            }
          >
            {rescues.length
              ? "No job fits every filter here. Dropping one of these brings some back:"
              : "Try a broader keyword, a nearby city, or fewer filters. New roles arrive several times a day."}
          </EmptyState>
        )}
      </section>
    </div>
  );
}
