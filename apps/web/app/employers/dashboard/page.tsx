import type { Metadata } from "next";
import { Badge, Button, type BadgeTone } from "@samepath/ui";
import {
  CORE_STAGES,
  STAGE_LABEL,
  collaboratorJobIds,
  companyListings,
  REPLY_MIN_APPLICATIONS,
  replyRecord,
  skillMap,
  STALE_DAYS,
  stageCounts,
  waitingCounts,
  type Listing,
  type ListingStatus,
  type Stage,
} from "@samepath/employers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { requireMembership } from "@/lib/employer";
import { confirmListingAction, removeListingAction } from "../actions";
import { EmployerNav } from "../_components/EmployerNav";
import { SkillGarden } from "../_components/skill-garden/SkillGarden";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Your roles", robots: { index: false } };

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

/**
 * The employer home: every role and how many people are at each step of hiring for it.
 * One click opens a role's applicants; that board is where the work happens.
 */
export default async function RolesPage({ searchParams }: Props) {
  const sp = await searchParams;
  const { userId, membership, manages } = await requireMembership(
    sp.company,
    "/employers/dashboard",
  );
  // Finance and planners work on the planning side; they have no roles to review.
  if (membership.role === "finance" || membership.role === "planner")
    redirect(`/employers/needs?company=${membership.companyId}`);
  // A hiring manager sees just the roles they've been added to.
  const seats = manages ? null : await collaboratorJobIds(db(), userId, membership.companyId);
  const scope = seats ? { jobIds: [...seats] } : {};
  const [all, counts, waiting, replies, garden] = await Promise.all([
    companyListings(db(), membership.companyId),
    stageCounts(db(), membership.companyId, scope),
    waitingCounts(db(), membership.companyId, scope),
    replyRecord(db(), membership.companyId),
    skillMap(db(), membership.companyId, seats ? { jobIds: [...seats] } : {}),
  ]);
  const waitingTotal = [...waiting.values()].reduce((n, x) => n + x, 0);
  const firstWaiting = [...waiting.keys()][0];
  const listings = all.filter((l) => !seats || seats.has(l.id));
  const q = `?company=${membership.companyId}`;
  const view = sp.view === "closed" ? "closed" : "active";
  const active = listings.filter((l) => ACTIVE.includes(l.status));
  const closed = listings.filter((l) => !ACTIVE.includes(l.status));
  const shown = view === "closed" ? closed : active;
  const fresh = listings.reduce((n, l) => n + (counts.get(l.id)?.applied ?? 0), 0);
  const notice = sp.claimed
    ? `You now manage ${membership.name} on samepath.`
    : sp.done
      ? DONE[sp.done]
      : undefined;

  return (
    <div className="sw-container control roles-home">
      <EmployerNav companyId={membership.companyId} current="roles" role={membership.role} />
      <header className="roles-head">
        <h1 className="sw-h1">{membership.name}</h1>
        <p className="sw-muted">
          {!manages
            ? "Roles you’re reviewing."
            : fresh
              ? `${String(fresh)} new ${fresh === 1 ? "applicant is" : "applicants are"} waiting for a first look.`
              : "Post a role, review who applies, and move them through to hired."}
        </p>
      </header>
      {notice ? (
        <p className="notice" role="status">
          {notice}
        </p>
      ) : null}

      {waitingTotal && firstWaiting ? (
        <div className="waiting-panel" role="status">
          <p>
            <strong>
              {waitingTotal} {waitingTotal === 1 ? "person has" : "people have"} waited more than{" "}
              {STALE_DAYS} days
            </strong>{" "}
            in one stage. A quick move, either way, tells them where they stand.
          </p>
          <Link href={`/employers/jobs/${firstWaiting}/pipeline${q}`}>Open the first role</Link>
        </div>
      ) : null}
      {manages && replies.judged >= REPLY_MIN_APPLICATIONS ? (
        <p className="sw-small roles-reply">
          {replies.badge ? (
            <>
              <span className="reply-badge">Replies within a week</span> shows on your listings. You
              answered {replies.onTime} of {replies.judged} recent applicants within 7 days.
            </>
          ) : (
            <>
              You answered {replies.onTime} of {replies.judged} recent applicants within 7 days.
              Answer 9 in 10 and your listings earn the “Replies within a week” badge.
            </>
          )}
        </p>
      ) : null}

      {garden.people.length ? <SkillGarden data={garden} companyId={membership.companyId} /> : null}

      {listings.length ? (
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
      ) : null}

      {shown.length ? (
        <ul className="roles-list" aria-label="Roles">
          {shown.map((l) => (
            <RoleRow
              key={l.id}
              l={l}
              counts={counts.get(l.id)}
              waiting={waiting.get(l.id) ?? 0}
              companyId={membership.companyId}
              manages={manages}
              q={q}
            />
          ))}
        </ul>
      ) : view === "closed" ? (
        <p className="sw-muted">No closed roles.</p>
      ) : (
        <div className="empty-panel roles-empty">
          <p className="sw-h3">
            {manages ? "No roles yet" : "You haven’t been added to any open roles yet."}
          </p>
          {manages ? (
            <>
              <p className="sw-muted">
                People apply with their samepath profile, and each applicant lands on the role’s
                board, ready for you to review.
              </p>
              <div>
                <Link href={`/employers/post${q}`} className="sw-btn sw-btn-primary sw-btn-md">
                  Post your first role
                </Link>
              </div>
            </>
          ) : null}
        </div>
      )}
    </div>
  );
}

function RoleRow({
  l,
  counts,
  waiting,
  companyId,
  manages,
  q,
}: {
  l: Listing;
  counts: Record<Stage, number> | undefined;
  waiting: number;
  companyId: string;
  manages: boolean;
  q: string;
}) {
  const href = `/employers/jobs/${l.id}/pipeline${q}`;
  const fresh = counts?.applied ?? 0;
  const total = counts ? CORE_STAGES.reduce((n, s) => n + counts[s], 0) : 0;
  const cta = fresh ? `Review ${String(fresh)} new` : "Open";
  return (
    <li className="roles-row" data-status={l.status}>
      <div className="roles-main">
        <Link href={href} className="roles-title">
          {l.title}
        </Link>
        <p className="roles-sub sw-small sw-muted">
          <Badge tone={STATUS[l.status].tone}>{STATUS[l.status].label}</Badge>
          {l.location ? <span>{l.location}</span> : null}
          <span>
            {l.source === "direct"
              ? "Direct post"
              : l.confirmed
                ? "Imported · confirmed"
                : "Imported"}
          </span>
        </p>
        {waiting ? (
          <p className="roles-sub">
            <Link href={href} className="roles-waiting">
              {waiting} waiting on you
            </Link>
          </p>
        ) : null}
        {l.reviewNote && l.status === "rejected" ? (
          <p className="sw-small role-note">Reviewer: {l.reviewNote}</p>
        ) : null}
      </div>
      {total ? (
        <ol className="roles-stages" aria-label={`People at each stage for ${l.title}`}>
          {CORE_STAGES.filter((s) => counts?.[s]).map((s) => (
            <li key={s} data-stage={s}>
              <span className="sw-numeric">{counts?.[s] ?? 0}</span> {STAGE_LABEL[s]}
            </li>
          ))}
        </ol>
      ) : (
        <p className="roles-none sw-small sw-muted">No applicants yet</p>
      )}
      <div className="roles-actions">
        <Link
          href={href}
          className={`sw-btn ${fresh ? "sw-btn-primary" : "sw-btn-secondary"} sw-btn-sm`}
          aria-label={`${cta} for ${l.title}`}
        >
          {cta}
        </Link>
        {manages && l.status === "live" && l.source === "imported" && !l.confirmed ? (
          <form action={confirmListingAction}>
            <input type="hidden" name="companyId" value={companyId} />
            <input type="hidden" name="jobId" value={l.id} />
            <Button type="submit" size="sm" variant="quiet" aria-label={`Confirm ${l.title}`}>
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
