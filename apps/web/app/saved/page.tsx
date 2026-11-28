import type { Metadata } from "next";
import { Button, EmptyState } from "@samepath/ui";
import { listSavedJobs, listSavedSearches, MAX_SAVED_SEARCHES } from "@samepath/members";
import Link from "next/link";
import { db } from "@/lib/db";
import { requireUserId } from "@/lib/session";
import { JobCard } from "../_components/JobCard";
import { deleteSearchAction, updateFrequencyAction } from "./actions";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Saved", robots: { index: false } };

type Props = { searchParams: Promise<{ tab?: string; saved?: string; error?: string }> };

const NOTICE: Record<string, string> = {
  new: "Search saved. We’ll email you when new jobs match.",
  updated: "Alert settings updated.",
  deleted: "Search removed.",
};

export default async function SavedPage({ searchParams }: Props) {
  const sp = await searchParams;
  const tab = sp.tab === "searches" ? "searches" : "jobs";
  const userId = await requireUserId(`/saved${tab === "searches" ? "?tab=searches" : ""}`);
  const [jobs, searches] = await Promise.all([
    listSavedJobs(db(), userId),
    listSavedSearches(db(), userId),
  ]);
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
      </nav>
      {notice ? (
        <p className="notice" role="status">
          {notice}
        </p>
      ) : null}

      {tab === "jobs" ? (
        jobs.length ? (
          <>
            <h2 className="sw-visually-hidden">Saved jobs</h2>
            <ol className="job-list saved-list">
              {jobs.map((job) => (
                <li key={job.id}>
                  <JobCard
                    job={job}
                    closed={!!job.closedAt}
                    save={{ saved: true, back: "/saved" }}
                  />
                </li>
              ))}
            </ol>
            <p className="sw-small sw-muted">
              Closed jobs stay here for 30 days so you can find similar roles.
            </p>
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
        <ul className="saved-searches">
          {searches.map((s) => (
            <li key={s.id} className="saved-search">
              <div className="saved-search-main">
                <Link href={`/jobs${s.query}`} className="sw-body-strong">
                  {s.label}
                </Link>
                <span className="sw-small sw-muted">
                  {s.alertFrequency === "none" ? "Alerts off" : `Emails ${s.alertFrequency}`}
                </span>
              </div>
              <form action={updateFrequencyAction} className="saved-search-form">
                <input type="hidden" name="id" value={s.id} />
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
          ))}
        </ul>
      ) : (
        <EmptyState title="No saved searches yet" action={<Link href="/jobs">Search jobs</Link>}>
          Run a search, then choose Save search to get new matches by email, daily or weekly.
        </EmptyState>
      )}
    </div>
  );
}
