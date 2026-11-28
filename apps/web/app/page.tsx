import { Badge, Button, Card, Input, StatCard } from "@samepath/ui";
import { boardStats } from "@samepath/search";
import { db } from "@/lib/db";
import { indexableLandingPages } from "@/lib/landing";
import Link from "next/link";

export const dynamic = "force-dynamic";

const PROMISES = [
  {
    title: "Real",
    body: "Every listing comes straight from the employer’s own hiring system or a verified employer. No reposts, no scraped aggregator copies.",
  },
  {
    title: "Recent",
    body: "We check every job against its source several times a day. When a role closes, it leaves samepath within 24 hours.",
  },
  {
    title: "Shows its pay",
    body: "Salary ranges sit at the top of every listing, so you can skip the roles that won’t work before you apply.",
  },
];

const STEPS = [
  {
    title: "Build your profile in blocks",
    body: "Add your experience one block at a time: the role, the skills you used, the outcomes you moved.",
  },
  {
    title: "See how you match, skill by skill",
    body: "Every job shows which required skills you have and which you’re missing, so the score is never a mystery.",
  },
  {
    title: "Apply at the source",
    body: "We send you to the employer’s own application. Your data stays yours, and recruiters only see you if you opt in.",
  },
];

export default async function Home() {
  const [stats, landing] = await Promise.all([boardStats(db()), indexableLandingPages()]);
  const popular = landing
    .filter((p) => !p.city)
    .sort((a, b) => b.count - a.count)
    .slice(0, 12);
  return (
    <div className="sw-container">
      <section className="home-hero" aria-labelledby="hero-heading">
        <div>
          <h1 id="hero-heading" className="sw-display">
            Tech jobs that are real, recent and show their pay.
          </h1>
          <p className="home-lede">
            Search engineering, data, product and design roles straight from employers’ own hiring
            systems. Free for job seekers, always.
          </p>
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
              placeholder="e.g. backend engineer, React"
              autoComplete="off"
            />
            <Input name="l" label="Location" placeholder="City or remote" autoComplete="off" />
            <Button type="submit" variant="primary">
              Search jobs
            </Button>
          </form>
        </div>
        <div className="home-art" aria-hidden="true">
          <div className="home-arch home-arch-1" />
          <div className="home-arch home-arch-2" />
          <div className="home-arch home-arch-3" />
          <div className="home-arch home-arch-4" />
        </div>
      </section>

      {stats.jobs ? (
        <section className="home-section" aria-labelledby="stats-heading">
          <h2 id="stats-heading" className="sw-label">
            On samepath today
          </h2>
          <div className="home-stats">
            <StatCard label="Open tech jobs" value={stats.jobs.toLocaleString("en-US")} />
            <StatCard label="Companies hiring" value={stats.companies.toLocaleString("en-US")} />
            <StatCard
              label="Jobs that show pay"
              value={Math.round(stats.salaryShare * 100)}
              unit="%"
            />
          </div>
        </section>
      ) : null}

      {popular.length ? (
        <section className="home-section" aria-labelledby="popular-heading">
          <h2 id="popular-heading" className="sw-label">
            Popular searches
          </h2>
          <ul className="home-popular">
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

      <section className="home-section" aria-labelledby="promise-heading">
        <h2 id="promise-heading" className="sw-label">
          Our promise
        </h2>
        <ul className="home-promises">
          {PROMISES.map((p) => (
            <li key={p.title}>
              <Card>
                <h3 className="sw-h2">{p.title}</h3>
                <p>{p.body}</p>
              </Card>
            </li>
          ))}
        </ul>
      </section>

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

      <section className="home-section" aria-labelledby="match-heading">
        <Card className="match-demo">
          <h2 id="match-heading" className="sw-h2">
            Matches 7 of 9 required skills
          </h2>
          <p className="sw-muted" style={{ margin: 0 }}>
            An example of the match summary you’ll see on every job once your profile is set up.
          </p>
          <div className="match-demo-row" aria-label="Skills you have">
            {["TypeScript", "React", "Node.js", "PostgreSQL", "AWS", "GraphQL", "Testing"].map(
              (s) => (
                <Badge key={s} tone="fern">
                  {s}
                </Badge>
              ),
            )}
          </div>
          <div className="match-demo-row" aria-label="Skills you’re missing">
            {["SQL tuning", "Tableau"].map((s) => (
              <Badge key={s} tone="ochre">
                Missing: {s}
              </Badge>
            ))}
          </div>
        </Card>
      </section>
    </div>
  );
}
