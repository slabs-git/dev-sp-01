import type { Metadata } from "next";
import { Badge, Button, StatCard, type BadgeTone } from "@samepath/ui";
import {
  duplicateGroups,
  duplicateRate,
  openReports,
  overview,
  removedListings,
  reviewQueue,
  sourceHealth,
} from "@samepath/admin";
import { pendingPromotions } from "@samepath/employers";
import { photosForReview, unreviewedPhotoCount, type PhotoForReview } from "@samepath/members";
import { formatPosted, formatSalary } from "@samepath/search";
import Link from "next/link";
import { money, PLANS, revenue } from "@samepath/billing";
import { requireAdmin } from "@/lib/admin";
import { billingOn } from "@/lib/billing";
import { db } from "@/lib/db";
import {
  approveAction,
  approvePhotoAction,
  reviewPromotionAction,
  takeDownPhotoAction,
  rejectAction,
  removeJobAction,
  resolveReportAction,
  restoreJobAction,
  toggleSourceAction,
} from "./actions";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Admin", robots: { index: false, follow: false } };

const TABS = [
  { id: "overview", label: "Overview" },
  { id: "review", label: "Review queue" },
  { id: "reports", label: "Reports" },
  { id: "sources", label: "Sources" },
  { id: "duplicates", label: "Duplicates" },
  { id: "removed", label: "Removed" },
  { id: "photos", label: "Photos" },
  { id: "promotions", label: "Promotions" },
  { id: "revenue", label: "Revenue" },
] as const;
type Tab = (typeof TABS)[number]["id"];

const DONE: Record<string, string> = {
  approved: "Approved. The job is live and dated today.",
  rejected: "Rejected. The employer sees your note on their dashboard.",
  removed: "Listing removed.",
  dismissed: "Report dismissed.",
  restored: "Listing restored.",
  updated: "Source updated.",
  "photo-ok": "Photo approved.",
  "promo-approved": "Promotion approved. It’s in the home page rotation now.",
  "promo-rejected": "Promotion not approved. The employer sees your note.",
  "promo-refunded": "Promotion not approved and refunded in full. The employer sees your note.",
  "photo-removed": "Photo taken down. The card shows initials and the member sees why.",
};

/** Reasons a member sees when their photo is taken down: plain, specific, not accusatory. */
const PHOTO_REASONS = [
  "This doesn’t look like a photo of you.",
  "The photo isn’t appropriate for a work profile.",
  "The photo includes contact details or text.",
  "The photo appears to be someone else.",
];

const REASON: Record<string, string> = {
  scam: "Scam or fake",
  closed: "Already closed",
  wrong_pay: "Pay is wrong",
  duplicate: "Duplicate",
  discriminatory: "Discriminatory",
  other: "Other",
};

const SOURCE_TONE: Record<string, BadgeTone> = {
  active: "fern",
  degraded: "ochre",
  failing: "berry",
  disabled: "neutral",
};

const ago = (d: Date | null) => formatPosted(d)?.replace("Posted ", "") ?? "never";

type Props = { searchParams: Promise<{ tab?: string; done?: string; error?: string }> };

export default async function AdminPage({ searchParams }: Props) {
  await requireAdmin();
  const sp = await searchParams;
  const tab: Tab = TABS.some((t) => t.id === sp.tab) ? (sp.tab as Tab) : "overview";
  const counts = await overview(db());
  const badge: Partial<Record<Tab, number>> = {
    review: counts.pendingReviews,
    reports: counts.openReports,
    sources: counts.failingSources + counts.degradedSources,
  };

  return (
    <div className="sw-container admin">
      <header className="page-head">
        <p className="sw-label">samepath admin</p>
        <h1 className="sw-h1">{TABS.find((t) => t.id === tab)?.label}</h1>
      </header>
      <nav className="tabs" aria-label="Admin sections">
        {TABS.map((t) => (
          <Link
            key={t.id}
            href={`/admin?tab=${t.id}`}
            className={t.id === tab ? "tab is-active" : "tab"}
            aria-current={t.id === tab ? "page" : undefined}
          >
            {t.label}
            {badge[t.id] ? <span className="sw-numeric"> ({badge[t.id]})</span> : null}
          </Link>
        ))}
      </nav>
      {sp.done && DONE[sp.done] ? (
        <p className="notice" role="status">
          {DONE[sp.done]}
        </p>
      ) : null}
      {sp.error ? (
        <p className="sw-field-error" role="alert">
          {sp.error}
        </p>
      ) : null}

      {tab === "overview" ? <Overview counts={counts} /> : null}
      {tab === "review" ? <Review /> : null}
      {tab === "reports" ? <Reports /> : null}
      {tab === "sources" ? <Sources /> : null}
      {tab === "duplicates" ? <Duplicates /> : null}
      {tab === "removed" ? <Removed /> : null}
      {tab === "photos" ? <Photos /> : null}
      {tab === "promotions" ? <Promotions /> : null}
      {tab === "revenue" ? <Revenue /> : null}
    </div>
  );
}

async function Overview({ counts }: { counts: Awaited<ReturnType<typeof overview>> }) {
  const dupRate = await duplicateRate(db());
  return (
    <div className="home-stats">
      <StatCard label="Open jobs" value={counts.openJobs.toLocaleString("en-US")} />
      <StatCard
        label="Awaiting review"
        value={counts.pendingReviews}
        target="within 1 business day"
      />
      <StatCard label="Open reports" value={counts.openReports} />
      <StatCard label="Failing sources" value={counts.failingSources} />
      <StatCard
        label="Duplicate rate"
        value={(dupRate * 100).toFixed(1)}
        unit="%"
        target="under 2%"
      />
      <StatCard label="People signed up" value={counts.users.toLocaleString("en-US")} />
      <StatCard label="Companies claimed" value={counts.companiesClaimed} />
    </div>
  );
}

async function Revenue() {
  if (!billingOn()) {
    return (
      <p className="sw-muted">
        Payments are off. Set STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET to start selling plans and
        promotions (see docs/billing.md).
      </p>
    );
  }
  const r = await revenue(db());
  return (
    <>
      <div className="home-stats">
        <StatCard label="Monthly recurring revenue" value={money(r.mrrCents)} />
        <StatCard label="Annual run rate" value={money(r.mrrCents * 12)} />
        <StatCard label="Free trials running" value={r.trials} />
        <StatCard
          label="Promotions this month"
          value={money(r.promotionsThisMonthCents)}
          target={`${String(r.promotionsThisMonth)} paid`}
        />
      </div>
      <table className="admin-table">
        <caption className="sw-small sw-muted">Paying subscriptions by plan</caption>
        <thead>
          <tr>
            <th scope="col">Plan</th>
            <th scope="col">Paying</th>
            <th scope="col">Price</th>
          </tr>
        </thead>
        <tbody>
          {Object.values(PLANS).map((p) => (
            <tr key={p.key}>
              <th scope="row">{p.label}</th>
              <td className="sw-numeric">{r.payingByPlan[p.key]}</td>
              <td className="sw-numeric">{money(p.monthlyCents)}/mo</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

async function Review() {
  const queue = await reviewQueue(db());
  if (!queue.length)
    return (
      <p className="sw-muted">
        Nothing waiting. Direct posts appear here as soon as employers submit them.
      </p>
    );
  return (
    <ul className="admin-list">
      {queue.map((j) => (
        <li key={j.id} className="admin-item">
          <div className="admin-item-main">
            <Link href={`/jobs/${j.id}`} className="sw-body-strong">
              {j.title}
            </Link>
            <span className="sw-small sw-muted">
              {j.company} ({j.domain}) · {j.location} ·{" "}
              {formatSalary(j.salaryMin, j.salaryMax, "USD", j.salaryPeriod)} · submitted{" "}
              {ago(j.submittedAt)}
            </span>
            <span className="sw-small">
              Applies at{" "}
              <a href={j.applyUrl} rel="noopener nofollow" target="_blank">
                {j.applyUrl}
              </a>
            </span>
          </div>
          <div className="admin-item-actions">
            <form action={approveAction}>
              <input type="hidden" name="jobId" value={j.id} />
              <Button
                type="submit"
                variant="primary"
                size="sm"
                aria-label={`Approve ${j.title} at ${j.company}`}
              >
                Approve
              </Button>
            </form>
            <form action={rejectAction} className="admin-reject">
              <input type="hidden" name="jobId" value={j.id} />
              <label htmlFor={`note-${j.id}`} className="sw-visually-hidden">
                Note to the employer about {j.title}
              </label>
              <input
                id={`note-${j.id}`}
                name="note"
                className="sw-input admin-note"
                placeholder="What should they fix?"
                required
                minLength={5}
              />
              <Button type="submit" size="sm" aria-label={`Reject ${j.title} at ${j.company}`}>
                Reject
              </Button>
            </form>
          </div>
        </li>
      ))}
    </ul>
  );
}

async function Reports() {
  const list = await openReports(db());
  if (!list.length) return <p className="sw-muted">No open reports.</p>;
  return (
    <ul className="admin-list">
      {list.map((r) => (
        <li key={r.id} className="admin-item">
          <div className="admin-item-main">
            <span className="sw-row">
              <Badge
                tone={r.reason === "scam" || r.reason === "discriminatory" ? "berry" : "ochre"}
              >
                {REASON[r.reason]}
              </Badge>
              <Link href={`/jobs/${r.jobId}`} className="sw-body-strong">
                {r.jobTitle}
              </Link>
              <span className="sw-small sw-muted">{r.company}</span>
            </span>
            {r.details ? <q className="admin-quote">{r.details}</q> : null}
            <span className="sw-small sw-muted">
              Reported {ago(r.createdAt)}
              {r.reportsOnJob > 1 ? ` · ${r.reportsOnJob} open reports on this job` : ""}
              {r.jobHidden ? " · already removed" : ""}
            </span>
          </div>
          <div className="admin-item-actions">
            <form action={resolveReportAction}>
              <input type="hidden" name="reportId" value={r.id} />
              <input type="hidden" name="action" value="remove" />
              <Button
                type="submit"
                variant="danger"
                size="sm"
                aria-label={`Remove listing: ${r.jobTitle}`}
              >
                Remove listing
              </Button>
            </form>
            <form action={resolveReportAction}>
              <input type="hidden" name="reportId" value={r.id} />
              <input type="hidden" name="action" value="dismiss" />
              <Button
                type="submit"
                variant="quiet"
                size="sm"
                aria-label={`Dismiss report on ${r.jobTitle}`}
              >
                Dismiss
              </Button>
            </form>
          </div>
        </li>
      ))}
    </ul>
  );
}

async function Sources() {
  const list = await sourceHealth(db());
  return (
    <div className="table-box">
      <table className="data-table">
        <thead>
          <tr>
            <th scope="col">Source</th>
            <th scope="col">Status</th>
            <th scope="col" className="num">
              Errors
            </th>
            <th scope="col">Last run</th>
            <th scope="col" className="num">
              Open jobs
            </th>
            <th scope="col">
              <span className="sw-visually-hidden">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {list.map((s) => (
            <tr key={s.id}>
              <th scope="row">
                {s.name}
                {s.company ? (
                  <span className="sw-small sw-muted table-sub">{s.company}</span>
                ) : null}
              </th>
              <td>
                <Badge tone={SOURCE_TONE[s.status] ?? "neutral"}>{s.status}</Badge>
                {s.stale ? <span className="sw-small table-sub">Not run in 12 h</span> : null}
              </td>
              <td className="num sw-numeric">{s.errorCount}</td>
              <td>{s.kind === "direct" ? "—" : ago(s.lastRunAt)}</td>
              <td className="num sw-numeric">{s.openJobs}</td>
              <td className="actions">
                {s.kind === "direct" ? null : (
                  <form action={toggleSourceAction}>
                    <input type="hidden" name="sourceId" value={s.id} />
                    <input
                      type="hidden"
                      name="enable"
                      value={s.status === "disabled" ? "1" : "0"}
                    />
                    <Button
                      type="submit"
                      size="sm"
                      variant="quiet"
                      aria-label={`${s.status === "disabled" ? "Resume" : "Pause"} ${s.name}`}
                    >
                      {s.status === "disabled" ? "Resume" : "Pause"}
                    </Button>
                  </form>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

async function Duplicates() {
  const groups = await duplicateGroups(db());
  if (!groups.length) return <p className="sw-muted">No duplicates among open listings.</p>;
  return (
    <>
      <p className="sw-muted">
        Search already shows each of these once. Remove a copy here only if it’s wrong.
      </p>
      <div className="table-box">
        <table className="data-table">
          <thead>
            <tr>
              <th scope="col">Role</th>
              <th scope="col">Company</th>
              <th scope="col" className="num">
                Copies
              </th>
              <th scope="col">Sources</th>
            </tr>
          </thead>
          <tbody>
            {groups.map((g) => (
              <tr key={g.fingerprint}>
                <th scope="row">{g.title}</th>
                <td>{g.company}</td>
                <td className="num sw-numeric">{g.copies}</td>
                <td>{g.sources}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

async function Removed() {
  const list = await removedListings(db());
  return (
    <>
      <form
        action={removeJobAction}
        className="admin-remove-form"
        aria-label="Remove a listing by id"
      >
        <input type="hidden" name="tab" value="removed" />
        <label htmlFor="remove-job" className="sw-field-label">
          Remove a listing by job id
        </label>
        <input
          id="remove-job"
          name="jobId"
          className="sw-input"
          required
          pattern="[0-9a-fA-F-]{36}"
          placeholder="00000000-0000-0000-0000-000000000000"
        />
        <label htmlFor="remove-reason" className="sw-field-label">
          Reason
        </label>
        <input
          id="remove-reason"
          name="reason"
          className="sw-input"
          required
          placeholder="e.g. Asks applicants for payment"
        />
        <div>
          <Button type="submit" variant="danger" size="sm">
            Remove listing
          </Button>
        </div>
      </form>
      {list.length ? (
        <ul className="admin-list">
          {list.map((j) => (
            <li key={j.id} className="admin-item">
              <div className="admin-item-main">
                <span className="sw-body-strong">{j.title}</span>
                <span className="sw-small sw-muted">
                  {j.company} · removed {ago(j.hiddenAt)} · {j.reason}
                </span>
              </div>
              <form action={restoreJobAction}>
                <input type="hidden" name="jobId" value={j.id} />
                <Button type="submit" size="sm" aria-label={`Restore ${j.title}`}>
                  Restore
                </Button>
              </form>
            </li>
          ))}
        </ul>
      ) : (
        <p className="sw-muted">Nothing removed.</p>
      )}
    </>
  );
}

async function Photos() {
  const [queue, reviewed, waiting] = await Promise.all([
    photosForReview(db()),
    photosForReview(db(), { reviewed: true, limit: 24 }),
    unreviewedPhotoCount(db()),
  ]);
  return (
    <>
      <p className="sw-small sw-muted">
        New and replaced photos wait here. Public cards show a photo right away; check the queue
        daily. Taking one down puts the member’s initials back and shows them the reason.
      </p>
      <section aria-labelledby="photo-queue-h" className="dashboard-section">
        <h2 id="photo-queue-h" className="sw-h3">
          To review <span className="sw-numeric">{waiting}</span>
        </h2>
        {queue.length ? (
          <ul className="photo-grid">
            {queue.map((p) => (
              <PhotoTile key={p.userId} photo={p} />
            ))}
          </ul>
        ) : (
          <p className="sw-muted">All caught up.</p>
        )}
      </section>
      {reviewed.length ? (
        <section aria-labelledby="photo-done-h" className="dashboard-section">
          <h2 id="photo-done-h" className="sw-h3">
            Recently approved
          </h2>
          <ul className="photo-grid">
            {reviewed.map((p) => (
              <PhotoTile key={p.userId} photo={p} />
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}

function PhotoTile({ photo: p }: { photo: PhotoForReview }) {
  return (
    <li className="photo-tile">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={`/admin/photo/${p.userId}?v=${p.version}`}
        alt={`Uploaded by ${p.name}`}
        width={160}
        height={160}
      />
      <div className="photo-tile-meta">
        <span className="sw-body-strong">{p.name}</span>
        <span className="sw-small sw-muted">
          {p.isPublic && p.handle ? (
            <Link href={`/p/${p.handle}`}>@{p.handle}</Link>
          ) : (
            "Private card"
          )}
          {" · "}
          {ago(p.uploadedAt)}
        </span>
      </div>
      {p.reviewedAt ? null : (
        <form action={approvePhotoAction}>
          <input type="hidden" name="userId" value={p.userId} />
          <input type="hidden" name="version" value={p.version} />
          <Button type="submit" size="sm" aria-label={`Looks fine: photo from ${p.name}`}>
            Looks fine
          </Button>
        </form>
      )}
      <form action={takeDownPhotoAction} className="photo-takedown">
        <input type="hidden" name="userId" value={p.userId} />
        <label className="sw-visually-hidden" htmlFor={`reason-${p.userId}`}>
          Reason for {p.name}
        </label>
        <select id={`reason-${p.userId}`} name="reason" className="sw-select">
          {PHOTO_REASONS.map((r) => (
            <option key={r}>{r}</option>
          ))}
        </select>
        <Button
          type="submit"
          size="sm"
          variant="danger"
          aria-label={`Take down photo from ${p.name}`}
        >
          Take down
        </Button>
      </form>
    </li>
  );
}

async function Promotions() {
  const pending = await pendingPromotions(db());
  return (
    <>
      <p className="sw-small sw-muted">
        Promotions show at the top of the home page, labelled “Promoted”. Approve ones that are
        accurate, specific and about the linked role; no claims we can’t check, no pressure tactics.
      </p>
      {pending.length ? (
        <ul className="admin-list">
          {pending.map((p) => (
            <li key={p.id} className="admin-item admin-promo">
              <div className="admin-item-main">
                <span className="sw-body-strong">{p.headline}</span>
                <span>{p.pitch}</span>
                <span className="sw-small sw-muted">
                  {p.company} · <Link href={`/jobs/${p.jobId}`}>{p.jobTitle}</Link> · submitted{" "}
                  {ago(p.createdAt)}
                </span>
              </div>
              <form action={reviewPromotionAction} className="admin-promo-form">
                <input type="hidden" name="id" value={p.id} />
                <label htmlFor={`pnote-${p.id}`} className="sw-field-label">
                  Note to the employer (needed to reject)
                </label>
                <input id={`pnote-${p.id}`} name="note" className="sw-input" />
                <div className="sp-row">
                  <Button
                    type="submit"
                    name="decision"
                    value="approve"
                    size="sm"
                    aria-label={`Approve promotion: ${p.headline}`}
                  >
                    Approve
                  </Button>
                  <Button
                    type="submit"
                    name="decision"
                    value="reject"
                    size="sm"
                    variant="danger"
                    aria-label={`Reject promotion: ${p.headline}`}
                  >
                    Reject
                  </Button>
                </div>
              </form>
            </li>
          ))}
        </ul>
      ) : (
        <p className="sw-muted">No promotions waiting.</p>
      )}
    </>
  );
}
