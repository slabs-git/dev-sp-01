import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Link from "next/link";
import { Badge, type BadgeTone } from "@samepath/ui";
import { skillLabel } from "@samepath/members";
import { jobInsights, matchCandidates, STRONG_MATCH, type JobInsights } from "@samepath/employers";
import { db } from "@/lib/db";
import { requireMembership } from "@/lib/employer";
import { CandidateCard } from "../../_components/CandidateCard";
import { ViewsChart } from "../../_components/ViewsChart";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Job performance", robots: { index: false } };

type Props = {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ company?: string; done?: string; error?: string }>;
};

const STATUS: Record<JobInsights["status"], { label: string; tone: BadgeTone }> = {
  live: { label: "Live", tone: "fern" },
  in_review: { label: "In review", tone: "ochre" },
  rejected: { label: "Not approved", tone: "berry" },
  closed: { label: "Closed", tone: "neutral" },
  removed: { label: "Removed", tone: "neutral" },
};

const pct = (r: number | null) =>
  r === null ? "–" : `${(r * 100).toFixed(1).replace(/\.0$/, "")}%`;
const money = (n: number) => `$${Math.round(n / 1000).toString()}k`;

export default async function JobControlPage({ params, searchParams }: Props) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const { membership } = await requireMembership(sp.company, `/employers/jobs/${id}`);
  const insights = await jobInsights(db(), membership.companyId, id);
  if (!insights) notFound();
  const matches = await matchCandidates(db(), membership.companyId, id, { limit: 12 });
  const candidates = matches?.candidates ?? [];
  const strong = candidates.filter((c) => c.score >= STRONG_MATCH).length;
  const live = insights.status === "live";
  const q = `?company=${membership.companyId}`;
  const rateVsSite =
    insights.applyRate !== null && insights.siteApplyRate
      ? insights.applyRate / insights.siteApplyRate
      : null;
  const todo = insights.checklist.filter((c) => !c.done);

  return (
    <div className="sw-container control">
      <nav aria-label="Breadcrumb" className="crumbs sw-small">
        <Link href={`/employers/dashboard${q}`}>{membership.name}</Link>
        <span aria-hidden="true"> / </span>
        <span aria-current="page">{insights.title}</span>
      </nav>

      <header className="control-head">
        <div>
          <h1 className="sw-h1">{insights.title}</h1>
          <p className="sw-muted control-meta">
            <Badge tone={STATUS[insights.status].tone}>{STATUS[insights.status].label}</Badge>
            {insights.location ? <span>{insights.location}</span> : null}
            <span>
              {insights.source === "direct" ? "Direct post" : "Imported from your hiring system"}
            </span>
            {insights.daysLive !== null ? (
              <span className="sw-numeric">
                {insights.daysLive === 0
                  ? "Live since today"
                  : `Live ${String(insights.daysLive)} ${insights.daysLive === 1 ? "day" : "days"}`}
              </span>
            ) : null}
          </p>
        </div>
        {live ? (
          <Link href={`/jobs/${insights.id}`} className="sw-btn sw-btn-secondary sw-btn-md">
            View listing
          </Link>
        ) : null}
      </header>

      {sp.done === "invited" ? (
        <p className="notice" role="status">
          Invite sent. We emailed them a link to the role; you’ll see their application in your
          hiring system if they apply.
        </p>
      ) : null}
      {sp.error ? (
        <p className="sw-field-error" role="alert">
          {sp.error}
        </p>
      ) : null}

      <section aria-labelledby="perf-h" className="control-grid">
        <h2 id="perf-h" className="sw-visually-hidden">
          Performance, last 30 days
        </h2>
        <div className="metric metric-wide">
          <p className="metric-label">Views · 30 days</p>
          <p className="metric-value sw-numeric">{insights.views.toLocaleString("en-US")}</p>
          <ViewsChart daily={insights.daily} />
          <p className="metric-note">Last 14 days, today highlighted</p>
        </div>
        <div className="metric">
          <p className="metric-label">Apply rate</p>
          <p className="metric-value sw-numeric">{pct(insights.applyRate)}</p>
          <p className="metric-note">
            {insights.applyClicks.toLocaleString("en-US")} apply clicks
            {rateVsSite !== null ? (
              <>
                {" · "}
                <span className={rateVsSite >= 1 ? "is-good" : "is-watch"}>
                  {rateVsSite >= 1 ? "above" : "below"} the samepath average of{" "}
                  {pct(insights.siteApplyRate)}
                </span>
              </>
            ) : null}
          </p>
        </div>
        <div className="metric">
          <p className="metric-label">Saved by job seekers</p>
          <p className="metric-value sw-numeric">{insights.saves.toLocaleString("en-US")}</p>
          <p className="metric-note">People who want to come back to it</p>
        </div>
        <div className="metric">
          <p className="metric-label">Pay vs market</p>
          {insights.pay ? (
            <>
              <p className="metric-value sw-numeric">
                {insights.pay.deltaPct > 0 ? "+" : ""}
                {insights.pay.deltaPct}%
              </p>
              <p className="metric-note">
                Against the {money(insights.pay.median)} median of {insights.pay.comparables}{" "}
                similar open roles
              </p>
            </>
          ) : (
            <>
              <p className="metric-value metric-value-quiet">Not enough data</p>
              <p className="metric-note">We compare once 5 similar roles list pay</p>
            </>
          )}
        </div>
        <div className="metric">
          <p className="metric-label">Strong matches</p>
          <p className="metric-value sw-numeric">{strong}</p>
          <p className="metric-note">
            Open to work, half your skills or more · {insights.invites} invited
          </p>
        </div>
      </section>

      <div className="control-cols">
        <section aria-labelledby="cand-h" id="candidates" className="control-main">
          <div className="section-head">
            <h2 id="cand-h" className="sw-h2">
              Open-to-work candidates
            </h2>
            <p className="sw-small sw-muted">
              People who asked to be found, ranked by the skills your listing names, then by how
              complete and verified their profile is. You see skills and work, never photos or pay
              expectations, so the first look stays on what they can do.
            </p>
          </div>
          {!matches?.jobSkills.length ? (
            <div className="empty-panel">
              <p className="sw-body-strong">We couldn’t read any skills from this listing.</p>
              <p className="sw-muted">
                Matching compares the tools and skills your description names with candidates’
                profiles. Name the ones the role uses and matches appear here.
              </p>
            </div>
          ) : !live ? (
            <div className="empty-panel">
              <p className="sw-body-strong">Matches appear once this listing is live.</p>
              <p className="sw-muted">
                We show open-to-work candidates for approved, open listings only.
              </p>
            </div>
          ) : candidates.length ? (
            <ol className="cand-list">
              {candidates.map((c) => (
                <CandidateCard
                  key={c.userId}
                  c={c}
                  companyId={membership.companyId}
                  jobId={insights.id}
                  canInvite={live}
                />
              ))}
            </ol>
          ) : (
            <div className="empty-panel">
              <p className="sw-body-strong">No open-to-work matches yet.</p>
              <p className="sw-muted">
                New people turn on “open to work” every day; we’ll show them here as they do.
              </p>
            </div>
          )}
        </section>

        <aside className="control-aside" aria-label="Listing details">
          <section className="side-panel" aria-labelledby="health-h">
            <h2 id="health-h" className="side-title">
              Listing health{" "}
              <span className="sw-numeric">
                {insights.checklist.length - todo.length}/{insights.checklist.length}
              </span>
            </h2>
            <ul className="health">
              {insights.checklist.map((c) => (
                <li key={c.id} className={c.done ? "is-done" : "is-todo"}>
                  <span className="health-mark" aria-hidden="true">
                    {c.done ? "✓" : "!"}
                  </span>
                  <span>
                    <span className="health-label">
                      {c.label}
                      <span className="sw-visually-hidden">{c.done ? " (done)" : " (to do)"}</span>
                    </span>
                    {c.done ? null : <span className="health-hint">{c.hint}</span>}
                  </span>
                </li>
              ))}
            </ul>
          </section>
          <section className="side-panel" aria-labelledby="skills-h">
            <h2 id="skills-h" className="side-title">
              Skills we read from it
            </h2>
            {insights.skills.length ? (
              <ul className="skill-chips">
                {insights.skills.map((s) => (
                  <li key={s}>{skillLabel(s)}</li>
                ))}
              </ul>
            ) : (
              <p className="sw-small sw-muted">None yet.</p>
            )}
            <p className="sw-small sw-muted">
              Matching uses these. Edit the description in your hiring system to change them.
            </p>
          </section>
        </aside>
      </div>
    </div>
  );
}
