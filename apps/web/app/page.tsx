import { Button, Input } from "@samepath/ui";
import { livePromotions } from "@samepath/employers";
import {
  interviewNote,
  knownSkills,
  recentlyViewed,
  savedJobIds,
  unreadCount,
  upcomingInterviews,
} from "@samepath/members";
import { todayDay } from "./_components/ApplicationTracker";
import { boardStats, companyDirectory, REMOTE_LABEL, ROLE_FAMILIES } from "@samepath/search";
import Link from "next/link";
import { db } from "@/lib/db";
import { fitsFor } from "@/lib/fit";
import { stagesFor } from "@/lib/stages";
import { FEED_TABS, homeFeed, type FeedTab } from "@/lib/feed";
import { indexableLandingPages, landingCounts } from "@/lib/landing";
import { currentUserId } from "@/lib/session";
import { topSkills } from "@/lib/skill-summary";
import { jobPath } from "@/lib/urls";
import { JobCard } from "./_components/JobCard";
import { PromoCarousel } from "./_components/PromoCarousel";
import { CompanyMark } from "./_components/CompanyMark";
import { SkillStrip } from "./_components/SkillStrip";

/** One-tap searches under the search box, the way Indeed and LinkedIn suggest them. */
const QUICK_SEARCHES = [
  { label: "Remote", href: "/jobs?remote=remote" },
  { label: "Sponsors visas", href: "/jobs?visa=1" },
  { label: "Posted this week", href: "/jobs?posted=7" },
  { label: "Entry level", href: "/jobs?seniority=entry" },
  { label: "Senior and staff", href: "/jobs?seniority=senior,staff" },
];

export const dynamic = "force-dynamic";

const TAB_LABEL: Record<FeedTab, string> = {
  "for-you": "For you",
  latest: "Latest",
  trending: "Trending",
};

const STEPS = [
  {
    title: "Every job is read for its skills",
    body: "We pick out the skills each listing asks for and show them up front, so you can see in seconds where yours fit and what you’d grow into.",
  },
  {
    title: "Your skills get recognized",
    body: "Jobs, projects, learning, volunteering and breaks all count. Add skills and outcomes one milestone at a time, then show them off on a card that proves what you can do.",
  },
  {
    title: "Every listing is checked at the source",
    body: "We read employers’ own hiring systems several times a day and drop roles once they close, so what you see is still open.",
  },
  {
    title: "You apply on the employer’s site",
    body: "We send you to the employer’s own application. Your data stays yours; employers only find you if you say you’re open to work.",
  },
];

type Props = { searchParams: Promise<{ feed?: string; page?: string }> };

export default async function Home({ searchParams }: Props) {
  const sp = await searchParams;
  const userId = await currentUserId();
  const requested = FEED_TABS.find((t) => t === sp.feed);
  const tab: FeedTab = requested ?? (userId ? "for-you" : "latest");
  const page = Math.max(1, Math.min(20, Number(sp.page) || 1));
  const today = todayDay();
  const [promos, feed, stats, landing, unread, counts, hiring, recent, interviews] =
    await Promise.all([
      livePromotions(db()),
      homeFeed({ tab, userId, page }),
      boardStats(db()),
      indexableLandingPages(),
      userId ? unreadCount(db(), userId) : Promise.resolve(0),
      landingCounts(),
      companyDirectory(db(), { limit: 8 }),
      userId ? recentlyViewed(db(), userId) : Promise.resolve([]),
      userId ? upcomingInterviews(db(), userId, today) : Promise.resolve([]),
    ]);
  // Role families with open jobs, biggest first: "explore by role", with live counts.
  const families = ROLE_FAMILIES.map((f) => ({ ...f, count: counts[`${f.key}-jobs`] ?? 0 }))
    .filter((f) => f.count > 0)
    .sort((a, b) => b.count - a.count)
    .slice(0, 8);
  const saved = userId
    ? await savedJobIds(
        db(),
        userId,
        feed.entries.flatMap((e) => (e.kind === "job" ? [e.job.id] : [])),
      )
    : new Set<string>();
  const feedIds = feed.entries.flatMap((e) => (e.kind === "job" ? [e.job.id] : []));
  const [fits, stages] = await Promise.all([fitsFor(feedIds), stagesFor(feedIds)]);
  const inDemand = topSkills(fits.values(), 10);
  const popular = landing
    .filter((p) => !p.city)
    .sort((a, b) => b.count - a.count)
    .slice(0, 8);
  const tabs = FEED_TABS.filter((t) => t !== "for-you" || userId);
  const back = `/?feed=${feed.tab}${page > 1 ? `&page=${String(page)}` : ""}`;

  return (
    <div className="sw-container home">
      <section className="home-intro home-hero-v2" aria-labelledby="hero-heading">
        <div className="home-hero-top">
          <h1 id="hero-heading" className="sw-display home-title">
            Show what you can do. <em>Find where it fits.</em>
          </h1>
          {stats.jobs ? (
            <dl className="home-proof" aria-label="On samepath today">
              <div>
                <dt>Open jobs</dt>
                <dd className="sw-numeric">{stats.jobs.toLocaleString("en-US")}</dd>
              </div>
              <div>
                <dt>Companies hiring</dt>
                <dd className="sw-numeric">{stats.companies.toLocaleString("en-US")}</dd>
              </div>
              <div>
                <dt>Skills we recognize</dt>
                <dd className="sw-numeric">{knownSkills().length.toLocaleString("en-US")}</dd>
              </div>
            </dl>
          ) : null}
        </div>
        <form
          className="home-search"
          action="/jobs"
          method="get"
          role="search"
          aria-label="Search jobs"
        >
          <Input
            name="q"
            label="Role or skill"
            placeholder="e.g. remote backend job using Go and Kubernetes"
            autoComplete="off"
            data-slash-search="page"
            aria-keyshortcuts="/"
          />
          <Input name="l" label="Location" placeholder="City or remote" autoComplete="off" />
          <Button type="submit" variant="primary">
            Search jobs
          </Button>
        </form>
        <ul className="quick-searches" aria-label="Quick searches">
          <li className="quick-searches-label" aria-hidden="true">
            Try
          </li>
          {QUICK_SEARCHES.map((q) => (
            <li key={q.href}>
              <Link href={q.href} className="quick-search" prefetch={false}>
                {q.label}
              </Link>
            </li>
          ))}
        </ul>
      </section>

      {promos.length ? (
        <PromoCarousel
          slides={promos.map((p) => ({
            id: p.id,
            company: p.company,
            verified: p.verified,
            headline: p.headline,
            pitch: p.pitch,
            role: p.job.title,
            details: [p.job.location, REMOTE_LABEL[p.job.remoteType as keyof typeof REMOTE_LABEL]]
              .filter(Boolean)
              .join(" · "),
          }))}
        />
      ) : null}

      <div className="home-layout">
        <section className="feed" aria-labelledby="feed-heading">
          <div className="feed-head">
            <h2 id="feed-heading" className="sw-h2">
              Your feed
            </h2>
            <nav aria-label="Feed" className="seg">
              {tabs.map((t) => (
                <Link
                  key={t}
                  href={`/?feed=${t}`}
                  aria-current={feed.tab === t ? "page" : undefined}
                >
                  {TAB_LABEL[t]}
                </Link>
              ))}
            </nav>
          </div>

          {feed.tab === "for-you" && !feed.hasSkills ? (
            <div className="empty-panel">
              <p className="sw-body-strong">
                Tell us your skills and this feed fills with roles that fit.
              </p>
              <p className="sw-muted">
                Add a milestone to your profile with the skills you use. It takes a minute, and
                every job here will show why it matches.
              </p>
              <div>
                <Link href="/profile#add-block" className="sw-btn sw-btn-primary sw-btn-md">
                  Add your skills
                </Link>
              </div>
            </div>
          ) : feed.entries.length ? (
            <ol className="feed-list">
              {feed.entries.map((e, i) =>
                e.kind === "job" ? (
                  <li key={e.job.id} className="feed-item">
                    {e.reason ? (
                      <p className="feed-reason" data-tag={e.tag}>
                        {e.reason}
                      </p>
                    ) : null}
                    <JobCard
                      job={e.job}
                      fit={fits.get(e.job.id)}
                      applied={stages.get(e.job.id)}
                      {...(userId ? { save: { saved: saved.has(e.job.id), back } } : {})}
                    />
                  </li>
                ) : (
                  <li
                    key={`moment-${e.moment.domain}-${String(i)}`}
                    className="feed-item feed-moment"
                  >
                    <p className="feed-reason">Hiring now</p>
                    <div className="moment">
                      <p className="moment-title">
                        <Link href={`/companies/${encodeURIComponent(e.moment.domain)}`}>
                          {e.moment.name}
                        </Link>{" "}
                        opened {e.moment.count} roles this week
                        {e.moment.verified ? (
                          <span className="moment-verified"> · Verified employer</span>
                        ) : null}
                      </p>
                      <ul className="moment-roles">
                        {e.moment.titles.map((t) => (
                          <li key={t}>{t}</li>
                        ))}
                      </ul>
                    </div>
                  </li>
                ),
              )}
            </ol>
          ) : (
            <div className="empty-panel">
              <p className="sw-body-strong">
                {feed.tab === "for-you"
                  ? "No new matches in the last two weeks."
                  : "Nothing here yet."}
              </p>
              <p className="sw-muted">
                {feed.tab === "for-you"
                  ? "We’ll notify you as soon as one lands. Meanwhile, see what’s new across samepath."
                  : "Check back soon."}
              </p>
              {feed.tab === "for-you" ? (
                <div>
                  <Link href="/?feed=latest">See the latest jobs</Link>
                </div>
              ) : null}
            </div>
          )}

          {feed.hasMore || page > 1 ? (
            <nav className="feed-more" aria-label="More of the feed">
              {page > 1 ? (
                <Link href={`/?feed=${feed.tab}&page=${String(page - 1)}`}>Newer</Link>
              ) : (
                <span />
              )}
              {feed.hasMore ? (
                <Link
                  href={`/?feed=${feed.tab}&page=${String(page + 1)}`}
                  className="sw-btn sw-btn-secondary sw-btn-md"
                >
                  More jobs
                </Link>
              ) : null}
            </nav>
          ) : null}
        </section>

        <aside className="home-rail" aria-label="samepath today">
          {userId ? (
            <section className="side-panel" aria-labelledby="you-h">
              <h2 id="you-h" className="side-title">
                For you
              </h2>
              <p className="sw-small">
                {unread ? (
                  <Link href="/notifications">
                    {unread} new {unread === 1 ? "notification" : "notifications"}
                  </Link>
                ) : (
                  "You’re all caught up."
                )}
              </p>
              <p className="sw-small">
                <Link href="/profile#card">Your card</Link> · <Link href="/saved">Saved jobs</Link>{" "}
                · <Link href="/notifications#settings">Notification settings</Link>
              </p>
            </section>
          ) : (
            <section className="side-panel rail-cta" aria-labelledby="join-h">
              <h2 id="join-h" className="sw-h3">
                Make this feed yours
              </h2>
              <p className="sw-small">
                Add your skills and we’ll put matching roles first, then tell you when new ones
                land.
              </p>
              <div>
                <Link href="/signin?next=%2Fprofile" className="sw-btn sw-btn-primary sw-btn-sm">
                  Get started free
                </Link>
              </div>
            </section>
          )}
          {interviews.length ? (
            <section className="side-panel" aria-labelledby="interviews-h">
              <h2 id="interviews-h" className="side-title">
                Upcoming interviews
              </h2>
              <ul className="rail-links rail-recent rail-interviews">
                {interviews.map((j) => (
                  <li key={j.id}>
                    <span className="rail-when">{interviewNote(j.interviewOn, today)}</span>
                    <Link href={jobPath(j)}>{j.title}</Link>
                    <span className="sw-small">{j.companyName}</span>
                  </li>
                ))}
              </ul>
              <p className="sw-small">
                <Link href="/saved?tab=applications">All applications</Link>
              </p>
            </section>
          ) : null}
          {recent.length ? (
            <section className="side-panel" aria-labelledby="recent-h">
              <h2 id="recent-h" className="side-title">
                Recently viewed
              </h2>
              <ul className="rail-links rail-recent">
                {recent.map((j) => (
                  <li key={j.id}>
                    <Link href={jobPath(j)}>{j.title}</Link>
                    <span className="sw-small">{j.companyName}</span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          {inDemand.length ? (
            <section className="side-panel" aria-labelledby="demand-heading">
              <h2 id="demand-heading" className="side-title">
                Skills in demand
              </h2>
              <SkillStrip
                skills={inDemand}
                label={
                  userId
                    ? "Named most in your feed. Ticked ones are yours."
                    : "Named most in the jobs here"
                }
                className="skill-strip-stack"
              />
            </section>
          ) : null}
          {popular.length ? (
            <section className="side-panel" aria-labelledby="popular-heading">
              <h2 id="popular-heading" className="side-title">
                Popular searches
              </h2>
              <ul className="rail-links">
                {popular.map((p) => (
                  <li key={p.slug}>
                    <Link href={`/browse/${p.slug}`}>{p.heading}</Link>
                  </li>
                ))}
                <li>
                  <Link href="/browse">All roles and cities</Link>
                </li>
              </ul>
            </section>
          ) : null}
          <section className="side-panel" aria-labelledby="hiring-h">
            <h2 id="hiring-h" className="side-title">
              Hiring?
            </h2>
            <p className="sw-small">
              Promote a role right under the search on this page, and see who’s open to work.
            </p>
            <p className="sw-small">
              <Link href="/employers">samepath for employers</Link>
            </p>
          </section>
        </aside>
      </div>

      {families.length ? (
        <section className="home-band" aria-labelledby="roles-heading">
          <div className="home-band-head">
            <h2 id="roles-heading" className="sw-h2">
              Explore by role
            </h2>
            <Link href="/browse" className="sw-small">
              All roles and cities
            </Link>
          </div>
          <ul className="category-grid">
            {families.map((f) => (
              <li key={f.key}>
                <Link href={`/browse/${f.key}-jobs`} className="category-tile" prefetch={false}>
                  <span className="category-tile-name">{f.name}</span>
                  <span className="sw-small sw-muted">
                    <span className="sw-numeric">{f.count.toLocaleString("en-US")}</span> open{" "}
                    {f.count === 1 ? "job" : "jobs"}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {hiring.length ? (
        <section className="home-band" aria-labelledby="hiring-heading">
          <div className="home-band-head">
            <h2 id="hiring-heading" className="sw-h2">
              Companies hiring now
            </h2>
            <Link href="/companies" className="sw-small">
              All companies
            </Link>
          </div>
          <ul className="company-strip">
            {hiring.map((c) => (
              <li key={c.domain}>
                <Link
                  href={`/companies/${encodeURIComponent(c.domain)}`}
                  className="company-chip"
                  prefetch={false}
                >
                  <CompanyMark name={c.name} domain={c.domain} size="sm" />
                  <span className="company-chip-text">
                    <span className="company-chip-name">{c.name}</span>
                    <span className="sw-small sw-muted">
                      <span className="sw-numeric">{c.openJobs.toLocaleString("en-US")}</span> open{" "}
                      {c.openJobs === 1 ? "role" : "roles"}
                      {c.newThisWeek ? ` · ${String(c.newThisWeek)} new` : ""}
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {userId ? null : (
        <section className="home-about" aria-labelledby="how-heading">
          <h2 id="how-heading" className="sw-h2">
            Why samepath is different
          </h2>
          <div className="home-about-body">
            {STEPS.map((s) => (
              <p key={s.title}>
                <strong>{s.title}.</strong> {s.body}
              </p>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
