import type { Metadata } from "next";
import { applicantStatuses } from "@samepath/employers";
import {
  NEW_JOB_DAYS,
  parseSearchParams,
  savedSearchCounts,
  toQueryString,
} from "@samepath/search";
import { Badge, Button, Checkbox, EmptyState } from "@samepath/ui";
import {
  APPLICATION_FILTER_LABEL,
  APPLICATION_FILTERS,
  applicationSummary,
  byMostNew,
  applyClicksToConfirm,
  CLOSED_STAGES,
  followUpDue,
  getAnswers,
  inApplicationFilter,
  listApplications,
  listSavedJobs,
  listSavedSearches,
  MAX_COMPARE,
  MAX_SAVED_SEARCHES,
  parseApplicationFilter,
  STAGE_LABEL,
  tailoredResumeDates,
} from "@samepath/members";
import Link from "next/link";
import { db } from "@/lib/db";
import { requireUserId } from "@/lib/session";
import { STAGE_TONE } from "@/lib/stage-tone";
import { jobPath } from "@/lib/urls";
import { AnswersForm } from "../_components/Answers";
import { FollowUp } from "../_components/FollowUp";
import { JobCard } from "../_components/JobCard";
import {
  MarkAppliedButton,
  ApplicationNoteForm,
  InterviewDayForm,
  InterviewLine,
  RemoveApplicationButton,
  StageForm,
} from "../_components/ApplicationTracker";
import { deleteSearchAction, updateFrequencyAction } from "./actions";

export const dynamic = "force-dynamic";

const dateFmt = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" });

export const metadata: Metadata = { title: "Saved", robots: { index: false } };

type Props = {
  searchParams: Promise<{
    tab?: string;
    saved?: string;
    error?: string;
    show?: string;
    sort?: string;
  }>;
};

const NOTICE: Record<string, string> = {
  new: "Search saved. We’ll email you when new jobs match.",
  updated: "Alert settings updated.",
  deleted: "Search removed.",
  answers: "Answers saved.",
  "answers-too-long": "One of your answers is too long. Shorten it and save again.",
};

export default async function SavedPage({ searchParams }: Props) {
  const sp = await searchParams;
  const tab = sp.tab === "searches" || sp.tab === "applications" ? sp.tab : "jobs";
  const userId = await requireUserId(`/saved${tab === "jobs" ? "" : `?tab=${tab}`}`);
  const [jobs, searches, applications, toConfirm, answers] = await Promise.all([
    listSavedJobs(db(), userId),
    listSavedSearches(db(), userId),
    listApplications(db(), userId),
    tab === "applications" ? applyClicksToConfirm(db(), userId) : [],
    tab === "applications" ? getAnswers(db(), userId) : {},
  ]);
  const resumes = await tailoredResumeDates(
    db(),
    userId,
    applications.map((a) => a.id),
  );
  // For roles applied to on samepath, the hiring team's own stage, kept current by their board.
  const fromTeam =
    tab === "applications" ? await applicantStatuses(db(), userId) : new Map<string, never>();
  // What each saved search finds today, so the list says where to look first.
  const counts =
    tab === "searches"
      ? await Promise.all(
          searches.map(async (s) => {
            const read = parseSearchParams(new URLSearchParams(s.query));
            const p = read.untracked ? { ...read, trackedBy: userId } : read;
            const c = await savedSearchCounts(db(), p);
            const freshHref = `/jobs${toQueryString({ ...read, posted: NEW_JOB_DAYS, sort: "newest" })}`;
            return { ...c, freshHref };
          }),
        )
      : [];
  // Saved searches: newest saved first, or "Most new this week" (?sort=new), kept across forms.
  const mostNew = tab === "searches" && sp.sort === "new";
  const searchOrder = mostNew ? byMostNew(counts) : searches.map((_, i) => i);
  // Saved jobs you also track show their stage, as on search results.
  const stageOf = new Map(applications.map((a) => [a.id, a.stage]));
  const active = applications.filter((a) => !CLOSED_STAGES.has(a.stage)).length;
  const summary = applicationSummary(applications);
  // The Applications tab's view (All / Active / Interviewing / Closed), kept across its forms.
  const show = parseApplicationFilter(sp.show);
  const appsBack = `/saved?tab=applications${show === "all" ? "" : `&show=${show}`}`;
  const shown = applications.filter((a) => inApplicationFilter(a.stage, show));
  // The Saved jobs tab can hide jobs that have closed ("Open" view), kept when you unsave one.
  const openOnly = tab === "jobs" && sp.show === "open";
  const openJobs = jobs.filter((j) => !j.closedAt);
  const closedCount = jobs.length - openJobs.length;
  const savedShown = openOnly ? openJobs : jobs;
  const savedBack = openOnly ? "/saved?show=open" : "/saved";
  // Two or more open saved jobs can be compared side by side (/saved/compare).
  const canCompare = openJobs.length >= 2;
  const filterCount = (f: (typeof APPLICATION_FILTERS)[number]) =>
    applications.filter((a) => inApplicationFilter(a.stage, f)).length;
  const notice =
    sp.error === "throttled"
      ? "You’ve saved a lot of searches in the last hour. Try again later."
      : sp.error === "limit"
        ? `You can keep up to ${MAX_SAVED_SEARCHES} saved searches. Remove one to add another.`
        : sp.saved
          ? NOTICE[sp.saved]
          : undefined;

  return (
    <div className="sw-container">
      <header className="page-head">
        <h1 className="sw-h1">Saved</h1>
      </header>
      <nav className="tabs" aria-label="Saved items">
        <Link
          href="/saved"
          className={tab === "jobs" ? "tab is-active" : "tab"}
          aria-current={tab === "jobs" ? "page" : undefined}
        >
          Jobs <span className="sw-numeric">({jobs.length})</span>
        </Link>
        <Link
          href="/saved?tab=searches"
          className={tab === "searches" ? "tab is-active" : "tab"}
          aria-current={tab === "searches" ? "page" : undefined}
        >
          Searches and alerts <span className="sw-numeric">({searches.length})</span>
        </Link>
        <Link
          href="/saved?tab=applications"
          className={tab === "applications" ? "tab is-active" : "tab"}
          aria-current={tab === "applications" ? "page" : undefined}
        >
          Applications <span className="sw-numeric">({active})</span>
        </Link>
      </nav>
      {notice ? (
        <p className="notice" role="status">
          {notice}
        </p>
      ) : null}

      {tab === "applications" ? (
        <>
          <AnswersForm answers={answers} open={sp.saved?.startsWith("answers") ?? false} />
          {toConfirm.length ? (
            <section className="apply-confirm" aria-labelledby="confirm-heading">
              <h2 id="confirm-heading" className="sw-h3">
                Did you apply?
              </h2>
              <p className="sw-small sw-muted">
                You opened these applications in the last two weeks.
              </p>
              <ul className="apply-confirm-list">
                {toConfirm.map((j) => (
                  <li key={j.id}>
                    <span>
                      <Link href={jobPath(j)} className="sw-body-strong" prefetch={false}>
                        {j.title}
                      </Link>{" "}
                      <span className="sw-small sw-muted">at {j.companyName}</span>
                    </span>
                    <MarkAppliedButton
                      jobId={j.id}
                      back={appsBack}
                      title={j.title}
                      label="Yes, I applied"
                      variant="secondary"
                    />
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          {applications.length ? (
            <>
              <h2 className="sw-visually-hidden">Your applications</h2>
              <div className="app-summary-row">
                {summary ? <p className="app-summary sw-small">{summary}</p> : null}
                <a
                  className="sw-btn sw-btn-secondary sw-btn-sm app-export"
                  href="/saved/applications/export"
                  download
                >
                  Download CSV
                </a>
              </div>
              {applications.length > 1 ? (
                <nav className="sort-links app-filters sw-small" aria-label="Show applications">
                  <span className="sw-muted">Show</span>
                  {APPLICATION_FILTERS.map((f) => (
                    <Link
                      key={f}
                      href={{
                        pathname: "/saved",
                        query:
                          f === "all" ? { tab: "applications" } : { tab: "applications", show: f },
                      }}
                      aria-current={show === f ? "true" : undefined}
                      prefetch={false}
                    >
                      {APPLICATION_FILTER_LABEL[f]}{" "}
                      <span className="sw-numeric">({filterCount(f)})</span>
                    </Link>
                  ))}
                </nav>
              ) : null}
              {shown.length ? null : (
                <p className="sw-muted app-filter-empty">
                  No {APPLICATION_FILTER_LABEL[show].toLowerCase()} applications.{" "}
                  <Link href="/saved?tab=applications">Show all</Link>
                </p>
              )}
              <ol className="job-list saved-list">
                {shown.map((a) => (
                  <li key={a.id} className="tracked-job">
                    <JobCard job={a} closed={!!a.closedAt} />
                    <div className="tracked-job-status">
                      <Badge tone={STAGE_TONE[a.stage]}>{STAGE_LABEL[a.stage]}</Badge>
                      <span className="sw-small sw-muted">
                        Applied {dateFmt.format(a.appliedAt)}
                        {a.updatedAt.getTime() - a.appliedAt.getTime() > 60_000
                          ? ` · updated ${dateFmt.format(a.updatedAt)}`
                          : ""}
                      </span>
                      {resumes.has(a.id) ? (
                        <Link
                          href={`/jobs/${a.id}/resume?sent=1`}
                          className="sw-small"
                          aria-label={`Resume you sent for ${a.title}`}
                        >
                          Resume you sent
                        </Link>
                      ) : null}
                      {fromTeam.get(a.id) ? (
                        <p
                          className="tracked-from-team sw-small"
                          data-closed={fromTeam.get(a.id)?.closed}
                        >
                          <strong>From the team: {fromTeam.get(a.id)?.label}.</strong>{" "}
                          {fromTeam.get(a.id)?.line}{" "}
                          <span className="sw-muted">
                            Updated {dateFmt.format(fromTeam.get(a.id)?.at ?? a.updatedAt)}.
                          </span>
                        </p>
                      ) : (
                        <StageForm jobId={a.id} stage={a.stage} back={appsBack} title={a.title} />
                      )}
                      <RemoveApplicationButton jobId={a.id} back={appsBack} title={a.title} />
                    </div>
                    <InterviewLine day={a.interviewOn} />
                    {!fromTeam.get(a.id) && (a.stage === "interviewing" || a.interviewOn) ? (
                      <InterviewDayForm
                        jobId={a.id}
                        day={a.interviewOn}
                        back={appsBack}
                        title={a.title}
                      />
                    ) : null}
                    {!fromTeam.get(a.id) && followUpDue(a) !== null ? (
                      <FollowUp days={followUpDue(a)!} job={a} />
                    ) : null}
                    <ApplicationNoteForm
                      jobId={a.id}
                      note={a.note}
                      back={appsBack}
                      title={a.title}
                    />
                  </li>
                ))}
              </ol>
            </>
          ) : toConfirm.length ? null : (
            <EmptyState
              title="No applications tracked yet"
              action={<Link href="/jobs">Find jobs</Link>}
            >
              After you apply on an employer’s site, choose I applied on the job page. You can then
              follow each application through interviews and offers here.
            </EmptyState>
          )}
        </>
      ) : tab === "jobs" ? (
        jobs.length ? (
          <>
            <h2 className="sw-visually-hidden">Saved jobs</h2>
            {closedCount ? (
              <nav className="sort-links app-filters sw-small" aria-label="Show saved jobs">
                <span className="sw-muted">Show</span>
                <Link href="/saved" aria-current={openOnly ? undefined : "true"} prefetch={false}>
                  All <span className="sw-numeric">({jobs.length})</span>
                </Link>
                <Link
                  href={{ pathname: "/saved", query: { show: "open" } }}
                  aria-current={openOnly ? "true" : undefined}
                  prefetch={false}
                >
                  Still open <span className="sw-numeric">({openJobs.length})</span>
                </Link>
              </nav>
            ) : null}
            {savedShown.length ? null : (
              <p className="sw-muted app-filter-empty">
                All your saved jobs have closed. <Link href="/jobs">Find open jobs</Link>
              </p>
            )}
            {canCompare ? (
              <form
                id="compare-form"
                action="/saved/compare"
                method="get"
                className="compare-bar sw-small"
              >
                <span className="sw-muted">
                  Tick Compare on 2 or {MAX_COMPARE} open jobs to see them side by side.
                </span>
                <Button type="submit" variant="secondary" size="sm">
                  Compare selected
                </Button>
              </form>
            ) : null}
            <ol className="job-list saved-list">
              {savedShown.map((job) => (
                <li key={job.id}>
                  <JobCard
                    job={job}
                    closed={!!job.closedAt}
                    applied={stageOf.get(job.id)}
                    save={{ saved: true, back: savedBack }}
                  />
                  {canCompare && !job.closedAt ? (
                    <Checkbox
                      name="id"
                      value={job.id}
                      form="compare-form"
                      className="compare-pick sw-small"
                      label="Compare"
                      aria-label={`Compare ${job.title} at ${job.companyName}`}
                    />
                  ) : null}
                </li>
              ))}
            </ol>
            {closedCount && !openOnly ? (
              <p className="sw-small sw-muted">
                Closed jobs stay here for 30 days so you can find similar roles.
              </p>
            ) : null}
          </>
        ) : (
          <EmptyState
            title="Nothing saved yet"
            action={<Link href="/jobs">Find jobs to save</Link>}
          >
            Tap Save on any job to keep it here. Saved jobs follow you to any device you sign in on.
          </EmptyState>
        )
      ) : searches.length ? (
        <>
          {searches.length > 1 ? (
            <nav className="sort-links app-filters sw-small" aria-label="Sort saved searches">
              <span className="sw-muted">Sort by</span>
              <Link
                href={{ pathname: "/saved", query: { tab: "searches" } }}
                aria-current={mostNew ? undefined : "true"}
                prefetch={false}
              >
                Newest saved
              </Link>
              <Link
                href={{ pathname: "/saved", query: { tab: "searches", sort: "new" } }}
                aria-current={mostNew ? "true" : undefined}
                prefetch={false}
              >
                Most new this week
              </Link>
            </nav>
          ) : null}
          <ul className="saved-searches">
            {searchOrder.map((i) => {
              const s = searches[i];
              if (!s) return null;
              return (
                <li key={s.id} className="saved-search">
                  <div className="saved-search-main">
                    <Link href={{ pathname: "/jobs", search: s.query }} className="sw-body-strong">
                      {s.label}
                    </Link>
                    <span className="sw-small sw-muted saved-search-meta">
                      {counts[i] ? (
                        <>
                          <span className="sw-numeric">
                            {counts[i].total.toLocaleString("en-US")}{" "}
                            {counts[i].total === 1 ? "open job" : "open jobs"}
                          </span>
                          {counts[i].fresh ? (
                            <>
                              {" · "}
                              <Link href={counts[i].freshHref} className="saved-search-fresh">
                                <span className="sw-numeric">
                                  {counts[i].fresh.toLocaleString("en-US")}
                                </span>{" "}
                                new this week
                                <span className="sw-visually-hidden"> for {s.label}</span>
                              </Link>
                            </>
                          ) : null}
                          {" · "}
                        </>
                      ) : null}
                      {s.alertFrequency === "none" ? "Alerts off" : `Emails ${s.alertFrequency}`}
                    </span>
                  </div>
                  <form action={updateFrequencyAction} className="saved-search-form">
                    <input type="hidden" name="id" value={s.id} />
                    {mostNew ? <input type="hidden" name="sort" value="new" /> : null}
                    <label htmlFor={`freq-${s.id}`} className="sw-visually-hidden">
                      Email alerts for {s.label}
                    </label>
                    <select
                      id={`freq-${s.id}`}
                      name="frequency"
                      className="sw-select"
                      defaultValue={s.alertFrequency}
                    >
                      <option value="daily">Daily</option>
                      <option value="weekly">Weekly</option>
                      <option value="none">Off</option>
                    </select>
                    <Button type="submit" size="sm">
                      Update
                    </Button>
                  </form>
                  <form action={deleteSearchAction}>
                    <input type="hidden" name="id" value={s.id} />
                    {mostNew ? <input type="hidden" name="sort" value="new" /> : null}
                    <Button
                      type="submit"
                      variant="quiet"
                      size="sm"
                      aria-label={`Remove saved search: ${s.label}`}
                    >
                      Remove
                    </Button>
                  </form>
                </li>
              );
            })}
          </ul>
        </>
      ) : (
        <EmptyState title="No saved searches yet" action={<Link href="/jobs">Search jobs</Link>}>
          Run a search, then choose Save search to get new matches by email, daily or weekly.
        </EmptyState>
      )}
    </div>
  );
}
