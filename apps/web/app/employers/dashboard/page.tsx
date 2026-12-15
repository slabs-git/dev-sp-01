import type { Metadata } from "next";
import { Badge, Button, type BadgeTone } from "@samepath/ui";
import {
  companyFacts,
  companyPipeline,
  teamFor,
  hiringReport,
  collaboratorJobIds,
  companyListings,
  dailyViews,
  matchCounts,
  pipelineCounts,
  siteApplyRate,
  summarize,
  type Listing,
  type ListingStatus,
  type PipelineCount,
} from "@samepath/employers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { requireMembership } from "@/lib/employer";
import { companyPath } from "@/lib/urls";
import { confirmListingAction, removeListingAction } from "../actions";
import { ViewsChart } from "../_components/ViewsChart";
import { EmployerNav } from "../_components/EmployerNav";
import { Funnel } from "../_components/Ats";
import { listTeams } from "@samepath/planning";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Employer dashboard", robots: { index: false } };

const STATUS: Record<ListingStatus, { label: string; tone: BadgeTone }> = {
  live: { label: "Live", tone: "fern" },
  in_review: { label: "In review", tone: "ochre" },
  rejected: { label: "Not approved", tone: "berry" },
  closed: { label: "Closed", tone: "neutral" },
  removed: { label: "Removed", tone: "neutral" },
};

const DONE: Record<string, string> = {
  confirmed: "Listing confirmed. It now shows as from a verified employer.",
  removed: "Listing removed from samepath. It won’t come back with the next import.",
  posted: "Job submitted. We review direct posts within one business day.",
};

const ACTIVE: ListingStatus[] = ["live", "in_review", "rejected"];

type Props = {
  searchParams: Promise<{ company?: string; done?: string; claimed?: string; view?: string }>;
};

const fmt = (n: number) => n.toLocaleString("en-US");
const pct = (r: number | null) =>
  r === null ? "–" : `${(r * 100).toFixed(1).replace(/\.0$/, "")}%`;

export default async function DashboardPage({ searchParams }: Props) {
  const sp = await searchParams;
  const { userId, membership, all, manages } = await requireMembership(
    sp.company,
    "/employers/dashboard",
  );
  // Finance and planners work on the planning side; they have no roles to review.
  if (membership.role === "finance" || membership.role === "planner")
    redirect(`/employers/needs?company=${membership.companyId}`);
  // A hiring manager's dashboard is just the roles they've been added to.
  const seats = manages ? null : await collaboratorJobIds(db(), userId, membership.companyId);
  const listings = (await companyListings(db(), membership.companyId)).filter(
    (l) => !seats || seats.has(l.id),
  );
  const [daily, matches, siteRate, pipeline, report, tracker, facts, team, teams] =
    await Promise.all([
      dailyViews(
        db(),
        listings.map((l) => l.id),
      ),
      matchCounts(db(), membership.companyId),
      siteApplyRate(db()),
      pipelineCounts(db(), membership.companyId),
      hiringReport(db(), membership.companyId, seats ? { jobIds: [...seats] } : {}),
      companyPipeline(db(), membership.companyId, userId, seats ? { jobIds: [...seats] } : {}),
      manages ? companyFacts(db(), membership.companyId) : null,
      manages ? teamFor(db(), membership.companyId) : null,
      manages ? listTeams(db(), membership.companyId) : [],
    ]);
  const stats = summarize(listings);
  const q = `?company=${membership.companyId}`;
  const view = sp.view === "closed" ? "closed" : "active";
  const active = listings.filter((l) => ACTIVE.includes(l.status));
  const closed = listings.filter((l) => !ACTIVE.includes(l.status));
  const shown = view === "closed" ? closed : active;
  const live = listings.filter((l) => l.status === "live");
  const strongTotal = live.reduce((n, l) => n + (matches.get(l.id) ?? 0), 0);
  const applyRate = stats.views ? stats.applyClicks / stats.views : null;
  const notice = sp.claimed
    ? `You now manage ${membership.name} on samepath.`
    : sp.done
      ? DONE[sp.done]
      : undefined;

  // What needs a person, most valuable first. Each item links straight to where it's done.
  const topMatch = [...live].sort((a, b) => (matches.get(b.id) ?? 0) - (matches.get(a.id) ?? 0))[0];
  const attention: {
    id: string;
    text: string;
    href: string;
    cta: string;
    tone: "fern" | "ochre" | "berry";
  }[] = [];
  const waiting = live
    .map((l) => ({ l, n: pipeline.get(l.id)?.awaitingReply ?? 0 }))
    .filter((x) => x.n > 0)
    .sort((a, b) => b.n - a.n);
  const waitingTotal = waiting.reduce((n, x) => n + x.n, 0);
  const applicants = tracker.rows.filter((r) => r.stage === "applied");
  if (applicants.length) {
    const first = applicants[0]!;
    attention.push({
      id: "applicants",
      text: `${fmt(applicants.length)} ${applicants.length === 1 ? "applicant hasn’t" : "applicants haven’t"} been reviewed yet`,
      href: applicants.every((a) => a.job.id === first.job.id)
        ? `/employers/jobs/${first.job.id}/pipeline${q}`
        : `/employers/pipeline${q}&stage=applied`,
      cta: "Review applicants",
      tone: "fern",
    });
  }
  const stuck = tracker.rows.filter((r) => r.stale && r.stage !== "applied");
  if (stuck.length) {
    attention.push({
      id: "stale",
      text: `${fmt(stuck.length)} ${stuck.length === 1 ? "candidate has" : "candidates have"} sat in one stage for over a week`,
      href: `/employers/pipeline${q}&show=attention`,
      cta: "Move them on",
      tone: "ochre",
    });
  }
  if (waitingTotal && waiting[0]) {
    attention.push({
      id: "replies",
      text: `${fmt(waitingTotal)} interested ${waitingTotal === 1 ? "candidate is" : "candidates are"} waiting on a reply`,
      href: `/employers/jobs/${waiting[0].l.id}/pipeline${q}`,
      cta: `Open ${waiting[0].l.title}`,
      tone: "fern",
    });
  }
  if (strongTotal && topMatch) {
    attention.push({
      id: "matches",
      text: `${fmt(strongTotal)} strong ${strongTotal === 1 ? "match is" : "matches are"} open to work across your live roles`,
      href: `/employers/jobs/${topMatch.id}${q}#candidates`,
      cta: `Review ${topMatch.title}`,
      tone: "fern",
    });
  }
  const awaiting = report.awaiting[0];
  if (manages && awaiting) {
    attention.push({
      id: "outcome",
      text:
        report.awaiting.length === 1
          ? `You marked someone hired for ${awaiting.title}. Record the outcome to count the hire.`
          : `${String(report.awaiting.length)} roles have someone marked hired. Record the outcomes to count the hires.`,
      href: `/employers/jobs/${awaiting.jobId}${q}#outcome`,
      cta: "Record outcome",
      tone: "fern",
    });
  }
  const rejected = listings.filter((l) => l.status === "rejected");
  if (manages && rejected.length) {
    attention.push({
      id: "rejected",
      text: `${String(rejected.length)} ${rejected.length === 1 ? "post wasn’t" : "posts weren’t"} approved. The reviewer left a note.`,
      href: `/employers/jobs/${rejected[0]!.id}${q}`,
      cta: "See the note",
      tone: "berry",
    });
  }
  const unconfirmed = live.filter((l) => l.source === "imported" && !l.confirmed);
  if (manages && unconfirmed.length) {
    attention.push({
      id: "confirm",
      text: `${String(unconfirmed.length)} imported ${unconfirmed.length === 1 ? "role isn’t" : "roles aren’t"} confirmed yet. Confirmed roles show the verified employer badge.`,
      href: "#listings",
      cta: "Confirm below",
      tone: "ochre",
    });
  }
  const noPay = live.filter((l) => !l.hasPay);
  if (manages && noPay.length) {
    attention.push({
      id: "pay",
      text: `${String(noPay.length)} live ${noPay.length === 1 ? "role has" : "roles have"} no pay range. Listings with pay get more applies.`,
      href: `/employers/jobs/${noPay[0]!.id}${q}`,
      cta: "See which",
      tone: "ochre",
    });
  }
  const inReview = listings.filter((l) => l.status === "in_review").length;
  const inPlay = tracker.rows.filter((r) => r.stage !== "hired" && r.stage !== "passed").length;

  // First-run setup: what a new company does to get hiring, ticked off as it happens.
  const setup = manages
    ? [
        {
          id: "claim",
          done: true,
          title: "Claim your company",
          body: "Your work email verified it.",
          href: null,
        },
        {
          id: "role",
          done: listings.some((l) => l.source === "direct" || l.confirmed),
          title: "Post a role, or confirm an imported one",
          body: "Direct posts can take applications on samepath, straight into your pipeline.",
          href: `/employers/post${q}`,
          cta: "Post a role",
        },
        {
          id: "about",
          done: !!facts?.about,
          title: "Tell people who you are",
          body: "A few lines on your company page, next to the facts we measure.",
          href: `/employers/company${q}`,
          cta: "Write it",
        },
        {
          id: "team",
          done: (team?.members.length ?? 0) > 1 || (team?.invites.length ?? 0) > 0,
          title: "Invite your hiring team",
          body: "Recruiters run roles; hiring managers vote and leave notes.",
          href: `/employers/team${q}`,
          cta: "Invite",
        },
        {
          id: "pipeline",
          done: tracker.rows.length > 0,
          title: "Get your first candidate in the pipeline",
          body: "From an application, or by shortlisting an open-to-work match.",
          href: `/employers/candidates${q}`,
          cta: "Find candidates",
        },
        {
          id: "plan",
          done: teams.length > 0,
          title: "Add a team to plan staffing",
          body: "Optional: forecasts, needs and budget for each team.",
          href: `/employers/teams${q}`,
          cta: "Add a team",
        },
      ]
    : [];
  const setupDone = setup.filter((x) => x.done).length;

  return (
    <div className="sw-container control">
      <EmployerNav companyId={membership.companyId} current="roles" role={membership.role} />
      <header className="page-head dashboard-head">
        <div>
          <p className="sw-label">{manages ? "Employer dashboard" : "Roles you’re reviewing"}</p>
          <h1 className="sw-h1">{membership.name}</h1>
          <p className="sw-small">
            <Link href={companyPath(membership.domain)}>View your public page</Link>
            {all.length > 1 ? (
              <>
                {" · Switch to "}
                {all
                  .filter((m) => m.companyId !== membership.companyId)
                  .map((m, i) => (
                    <span key={m.companyId}>
                      {i ? ", " : ""}
                      <Link href={`/employers/dashboard?company=${m.companyId}`}>{m.name}</Link>
                    </span>
                  ))}
              </>
            ) : null}
          </p>
        </div>
        {manages ? (
          <div className="head-actions">
            <Link href={`/employers/promote${q}`} className="sw-btn sw-btn-secondary sw-btn-md">
              Promote a role
            </Link>
          </div>
        ) : null}
      </header>
      {notice ? (
        <p className="notice" role="status">
          {notice}
        </p>
      ) : null}

      {setup.length && setupDone < setup.length ? (
        <section aria-labelledby="setup-h" className="setup">
          <div className="setup-head">
            <h2 id="setup-h" className="sw-h3">
              Get set up to hire
            </h2>
            <p className="sw-small sw-muted sw-numeric">
              {setupDone} of {setup.length} done
            </p>
            <span className="setup-meter" aria-hidden="true">
              <span style={{ width: `${String(Math.round((setupDone / setup.length) * 100))}%` }} />
            </span>
          </div>
          <ol className="setup-steps">
            {setup.map((step) => (
              <li key={step.id} data-done={step.done ? "true" : undefined}>
                <span className="setup-tick" aria-hidden="true">
                  {step.done ? "✓" : ""}
                </span>
                <div>
                  <p className="setup-title">
                    {step.title}
                    {step.done ? <span className="sw-visually-hidden"> (done)</span> : null}
                  </p>
                  <p className="sw-small sw-muted">{step.body}</p>
                </div>
                {!step.done && step.href ? (
                  <Link href={step.href} className="sw-btn sw-btn-secondary sw-btn-sm">
                    {step.cta}
                  </Link>
                ) : null}
              </li>
            ))}
          </ol>
        </section>
      ) : null}

      {attention.length ? (
        <section aria-labelledby="attention-h" className="attention">
          <h2 id="attention-h" className="sw-label">
            Needs you
          </h2>
          <ul>
            {attention.map((a) => (
              <li key={a.id} data-tone={a.tone}>
                <span>{a.text}</span>
                <Link href={a.href}>{a.cta}</Link>
              </li>
            ))}
          </ul>
        </section>
      ) : listings.length ? (
        <p className="all-clear">
          <span aria-hidden="true">✓</span> Nothing needs you right now
          {inReview
            ? `. ${String(inReview)} ${inReview === 1 ? "post is" : "posts are"} in review.`
            : "."}
        </p>
      ) : null}

      {tracker.rows.length ? (
        <section aria-labelledby="funnel-h" className="dashboard-section">
          <div className="section-head section-head-row">
            <h2 id="funnel-h" className="sw-label">
              Pipeline · {fmt(inPlay)} in play
            </h2>
            <Link href={`/employers/pipeline${q}`} className="sw-small">
              Open the pipeline
            </Link>
          </div>
          <Funnel counts={tracker.funnel} href={(s) => `/employers/pipeline${q}&stage=${s}`} />
        </section>
      ) : null}

      <section aria-labelledby="stats-heading" className="dashboard-section">
        <h2 id="stats-heading" className="sw-label">
          Last 30 days
        </h2>
        {listings.length ? (
          <div className="kpis">
            <div className="metric">
              <p className="metric-label">Listing views</p>
              <p className="metric-value sw-numeric">{fmt(stats.views)}</p>
              <p className="metric-note">
                Across {fmt(stats.liveListings)} live {stats.liveListings === 1 ? "role" : "roles"}
              </p>
            </div>
            <div className="metric">
              <p className="metric-label">Apply rate</p>
              <p className="metric-value sw-numeric">{pct(applyRate)}</p>
              <p className="metric-note">
                {fmt(stats.applyClicks)} apply clicks
                {siteRate !== null && applyRate !== null
                  ? ` · samepath average ${pct(siteRate)}`
                  : ""}
              </p>
            </div>
            <div className="metric">
              <p className="metric-label">Saves</p>
              <p className="metric-value sw-numeric">{fmt(stats.saves)}</p>
              <p className="metric-note">Job seekers keeping your roles</p>
            </div>
            <div className="metric">
              <p className="metric-label">Strong matches</p>
              <p className="metric-value sw-numeric">{fmt(strongTotal)}</p>
              <p className="metric-note">Open to work, half the skills or more</p>
            </div>
          </div>
        ) : (
          <p className="dashboard-empty-note">
            Views, apply rate, saves and matching candidates show up here once your first role is
            live.
          </p>
        )}
      </section>

      {report.filled || report.notFilled || report.invites.sent ? (
        <section aria-labelledby="results-h" className="dashboard-section">
          <h2 id="results-h" className="sw-label">
            Hiring results · 90 days
          </h2>
          <div className="kpis">
            <div className="metric">
              <p className="metric-label">Roles filled</p>
              <p className="metric-value sw-numeric">{report.filled}</p>
              <p className="metric-note">
                {report.notFilled
                  ? `${String(report.notFilled)} closed without a hire`
                  : "With an outcome recorded"}
              </p>
            </div>
            <div className="metric">
              <p className="metric-label">Hired through samepath</p>
              <p className="metric-value sw-numeric">{report.fromSamepath}</p>
              <p className="metric-note">{report.elsewhere} filled another way</p>
            </div>
            <div className="metric">
              <p className="metric-label">Time to fill</p>
              <p className="metric-value sw-numeric">
                {report.medianDaysToFill === null ? "–" : `${String(report.medianDaysToFill)} d`}
              </p>
              <p className="metric-note">Median, posting to hire</p>
            </div>
            <div className="metric">
              <p className="metric-label">Invite response</p>
              <p className="metric-value sw-numeric">{pct(report.invites.responseRate)}</p>
              <p className="metric-note">
                {report.invites.sent} sent
                {report.invites.siteResponseRate !== null
                  ? ` · samepath average ${pct(report.invites.siteResponseRate)}`
                  : ""}
                {manages ? (
                  <>
                    {" · "}
                    <Link href={`/employers/outreach${q}`}>Outreach</Link>
                  </>
                ) : null}
              </p>
            </div>
          </div>
        </section>
      ) : null}

      <section aria-labelledby="listings-heading" id="listings" className="dashboard-section">
        <div className="section-head section-head-row">
          <h2 id="listings-heading" className="sw-h2">
            Your roles
          </h2>
          <nav aria-label="Filter roles" className="seg">
            <Link
              href={`/employers/dashboard${q}`}
              aria-current={view === "active" ? "page" : undefined}
            >
              Active <span className="sw-numeric">{active.length}</span>
            </Link>
            <Link
              href={`/employers/dashboard${q}&view=closed`}
              aria-current={view === "closed" ? "page" : undefined}
            >
              Closed <span className="sw-numeric">{closed.length}</span>
            </Link>
          </nav>
        </div>
        {shown.length ? (
          <ul className="roles">
            {shown.map((l) => (
              <RoleRow
                key={l.id}
                l={l}
                companyId={membership.companyId}
                daily={daily.get(l.id) ?? []}
                matches={matches.get(l.id) ?? 0}
                pipeline={pipeline.get(l.id)}
                manages={manages}
                q={q}
              />
            ))}
          </ul>
        ) : view === "closed" ? (
          <p className="sw-muted">No closed roles.</p>
        ) : (
          <div className="empty-panel">
            <p className="sw-body-strong">
              {manages ? "No active roles yet." : "You haven’t been added to any open roles yet."}
            </p>
            <p className="sw-muted">
              Post your first role, or connect your hiring system and we’ll import them. Every role
              gets its own page here with views, apply rate, pay against the market and matching
              candidates.
            </p>
            {manages ? (
              <div>
                <Link href={`/employers/post${q}`} className="sw-btn sw-btn-secondary sw-btn-md">
                  Post your first job
                </Link>
              </div>
            ) : null}
          </div>
        )}
        <p className="sw-small sw-muted">
          Imported roles update from your hiring system several times a day. Confirm one to show the
          verified employer badge on it; remove one to take it off samepath for good.
        </p>
      </section>
    </div>
  );
}

function RoleRow({
  l,
  companyId,
  daily,
  matches,
  pipeline,
  manages,
  q,
}: {
  l: Listing;
  companyId: string;
  daily: number[];
  matches: number;
  pipeline: PipelineCount | undefined;
  manages: boolean;
  q: string;
}) {
  const rate = l.views ? l.applyClicks / l.views : null;
  const href = `/employers/jobs/${l.id}${q}`;
  return (
    <li className="role" data-status={l.status}>
      <div className="role-main">
        <Link href={href} className="role-title">
          {l.title}
        </Link>
        <p className="role-sub sw-small sw-muted">
          <Badge tone={STATUS[l.status].tone}>{STATUS[l.status].label}</Badge>
          {l.location ? <span>{l.location}</span> : null}
          <span>
            {l.source === "direct"
              ? "Direct post"
              : l.confirmed
                ? "Imported · confirmed"
                : "Imported"}
          </span>
          {l.hasPay ? null : <span className="role-flag">No pay range</span>}
        </p>
        {l.reviewNote && l.status === "rejected" ? (
          <p className="sw-small role-note">Reviewer: {l.reviewNote}</p>
        ) : null}
      </div>
      <div className="role-trend">
        <ViewsChart daily={daily} size="sm" />
      </div>
      <dl className="role-stats">
        <div>
          <dt>Views</dt>
          <dd className="sw-numeric">{fmt(l.views)}</dd>
        </div>
        <div>
          <dt>Apply rate</dt>
          <dd className="sw-numeric">{pct(rate)}</dd>
        </div>
        <div>
          <dt>Pipeline</dt>
          <dd className="sw-numeric">
            {pipeline?.active ? (
              <Link
                href={`/employers/jobs/${l.id}/pipeline${q}`}
                aria-label={`${String(pipeline.active)} in the pipeline for ${l.title}`}
              >
                {pipeline.active}
              </Link>
            ) : (
              0
            )}
          </dd>
        </div>
        <div>
          <dt>Matches</dt>
          <dd className="sw-numeric">
            {l.status === "live" && matches ? (
              <Link
                href={`${href}#candidates`}
                aria-label={`${String(matches)} strong matches for ${l.title}`}
              >
                {matches}
              </Link>
            ) : (
              matches
            )}
          </dd>
        </div>
      </dl>
      <div className="role-actions">
        <Link
          href={href}
          className="sw-btn sw-btn-secondary sw-btn-sm"
          aria-label={`Open ${l.title}`}
        >
          Open
        </Link>
        {manages && l.status === "live" && l.source === "imported" && !l.confirmed ? (
          <form action={confirmListingAction}>
            <input type="hidden" name="companyId" value={companyId} />
            <input type="hidden" name="jobId" value={l.id} />
            <Button type="submit" size="sm" aria-label={`Confirm ${l.title}`}>
              Confirm
            </Button>
          </form>
        ) : null}
        {manages && (l.status === "live" || l.status === "in_review") ? (
          <form action={removeListingAction}>
            <input type="hidden" name="companyId" value={companyId} />
            <input type="hidden" name="jobId" value={l.id} />
            <input type="hidden" name="reason" value="Removed by employer" />
            <Button
              type="submit"
              size="sm"
              variant="quiet"
              aria-label={`Remove ${l.title} from samepath`}
            >
              Remove
            </Button>
          </form>
        ) : null}
      </div>
    </li>
  );
}
