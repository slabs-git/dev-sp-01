import { Button, Input } from "@samepath/ui";
import { livePromotions } from "@samepath/employers";
import { savedJobIds, unreadCount } from "@samepath/members";
import { boardStats, formatSalary, REMOTE_LABEL } from "@samepath/search";
import Link from "next/link";
import { db } from "@/lib/db";
import { FEED_TABS, homeFeed, type FeedTab } from "@/lib/feed";
import { indexableLandingPages } from "@/lib/landing";
import { currentUserId } from "@/lib/session";
import { JobCard } from "./_components/JobCard";
import { PromoCarousel } from "./_components/PromoCarousel";

export const dynamic = "force-dynamic";

const TAB_LABEL: Record<FeedTab, string> = {
  "for-you": "For you",
  latest: "Latest",
  trending: "Trending",
};

const STEPS = [
  {
    title: "Build your profile in blocks",
    body: "Jobs, projects, learning, volunteering and breaks all count. Add skills and outcomes one block at a time.",
  },
  {
    title: "Get a feed that knows you",
    body: "New roles that match your skills land at the top of your feed, with the reason they match.",
  },
  {
    title: "Apply at the source",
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
  const [promos, feed, stats, landing, unread] = await Promise.all([
    livePromotions(db()),
    homeFeed({ tab, userId, page }),
    boardStats(db()),
    indexableLandingPages(),
    userId ? unreadCount(db(), userId) : Promise.resolve(0),
  ]);
  const saved = userId
    ? await savedJobIds(
        db(),
        userId,
        feed.entries.flatMap((e) => (e.kind === "job" ? [e.job.id] : [])),
      )
    : new Set<string>();
  const popular = landing
    .filter((p) => !p.city)
    .sort((a, b) => b.count - a.count)
    .slice(0, 8);
  const tabs = FEED_TABS.filter((t) => t !== "for-you" || userId);
  const back = `/?feed=${feed.tab}${page > 1 ? `&page=${String(page)}` : ""}`;

  return (
    <div className="sw-container home">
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
            salary: formatSalary(
              p.job.salaryMin,
              p.job.salaryMax,
              p.job.salaryCurrency,
              p.job.salaryPeriod,
            ),
          }))}
        />
      ) : null}

      <section className="home-intro" aria-labelledby="hero-heading">
        <h1
          id="hero-heading"
          className={promos.length || userId ? "sw-h1 home-title-compact" : "sw-display"}
        >
          Tech jobs that are real, recent and show their pay.
        </h1>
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
            placeholder="e.g. remote backend job using Go, $150K+"
            autoComplete="off"
          />
          <Input name="l" label="Location" placeholder="City or remote" autoComplete="off" />
          <Button type="submit" variant="primary">
            Search jobs
          </Button>
        </form>
      </section>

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
                Add a block to your profile with the skills you use. It takes a minute, and every
                job here will show why it matches.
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
          {stats.jobs ? (
            <section className="side-panel" aria-labelledby="today-h">
              <h2 id="today-h" className="side-title">
                On samepath today
              </h2>
              <dl className="rail-stats">
                <div>
                  <dt>Open tech jobs</dt>
                  <dd className="sw-numeric">{stats.jobs.toLocaleString("en-US")}</dd>
                </div>
                <div>
                  <dt>Companies hiring</dt>
                  <dd className="sw-numeric">{stats.companies.toLocaleString("en-US")}</dd>
                </div>
                <div>
                  <dt>Show pay</dt>
                  <dd className="sw-numeric">{Math.round(stats.salaryShare * 100)}%</dd>
                </div>
              </dl>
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
              Promote a role here, at the top of the home page, and see who’s open to work.
            </p>
            <p className="sw-small">
              <Link href="/employers">samepath for employers</Link>
            </p>
          </section>
        </aside>
      </div>

      {userId ? null : (
        <section className="home-section" aria-labelledby="how-heading">
          <h2 id="how-heading" className="sw-label">
            How samepath works
          </h2>
          <ol className="home-steps">
            {STEPS.map((s) => (
              <li key={s.title}>
                <h3 className="sw-h3">{s.title}</h3>
                <p>{s.body}</p>
              </li>
            ))}
          </ol>
        </section>
      )}
    </div>
  );
}
