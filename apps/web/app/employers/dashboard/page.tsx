import type { Metadata } from "next";
import { Badge, Button, StatCard, type BadgeTone } from "@samepath/ui";
import { companyListings, summarize, type ListingStatus } from "@samepath/employers";
import Link from "next/link";
import { db } from "@/lib/db";
import { requireMembership } from "@/lib/employer";
import { companyPath } from "@/lib/urls";
import { confirmListingAction, removeListingAction } from "../actions";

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

type Props = { searchParams: Promise<{ company?: string; done?: string; claimed?: string }> };

export default async function DashboardPage({ searchParams }: Props) {
  const sp = await searchParams;
  const { membership, all } = await requireMembership(sp.company, "/employers/dashboard");
  const listings = await companyListings(db(), membership.companyId);
  const stats = summarize(listings);
  const notice = sp.claimed
    ? `You now manage ${membership.name} on samepath.`
    : sp.done
      ? DONE[sp.done]
      : undefined;
  const fmt = (n: number) => n.toLocaleString("en-US");

  return (
    <div className="sw-container">
      <header className="page-head dashboard-head">
        <div>
          <p className="sw-label">Employer dashboard</p>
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
        <Link
          href={`/employers/post?company=${membership.companyId}`}
          className="sw-btn sw-btn-primary sw-btn-md"
        >
          Post a job
        </Link>
      </header>
      {notice ? (
        <p className="notice" role="status">
          {notice}
        </p>
      ) : null}

      <section aria-labelledby="stats-heading" className="dashboard-section">
        <h2 id="stats-heading" className="sw-label">
          Last 30 days
        </h2>
        <div className="home-stats">
          <StatCard label="Listing views" value={fmt(stats.views)} />
          <StatCard label="Apply clicks" value={fmt(stats.applyClicks)} />
          <StatCard label="Saves" value={fmt(stats.saves)} />
          <StatCard label="Live listings" value={fmt(stats.liveListings)} />
        </div>
      </section>

      <section aria-labelledby="listings-heading" className="dashboard-section">
        <h2 id="listings-heading" className="sw-h2">
          Your listings
        </h2>
        {listings.length ? (
          <div className="table-box">
            <table className="data-table">
              <thead>
                <tr>
                  <th scope="col">Role</th>
                  <th scope="col">Source</th>
                  <th scope="col">Status</th>
                  <th scope="col" className="num">
                    Views
                  </th>
                  <th scope="col" className="num">
                    Apply clicks
                  </th>
                  <th scope="col">
                    <span className="sw-visually-hidden">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {listings.map((l) => (
                  <tr key={l.id}>
                    <th scope="row">
                      <Link href={`/jobs/${l.id}`}>{l.title}</Link>
                      {l.location ? (
                        <span className="sw-small sw-muted table-sub">{l.location}</span>
                      ) : null}
                      {l.reviewNote && l.status === "rejected" ? (
                        <span className="sw-small table-sub">Reviewer: {l.reviewNote}</span>
                      ) : null}
                    </th>
                    <td>{l.source === "direct" ? "Direct post" : "Imported"}</td>
                    <td>
                      <Badge tone={STATUS[l.status].tone}>{STATUS[l.status].label}</Badge>
                      {l.confirmed && l.source === "imported" ? (
                        <span className="sw-small sw-muted table-sub">Confirmed</span>
                      ) : null}
                    </td>
                    <td className="num sw-numeric">{fmt(l.views)}</td>
                    <td className="num sw-numeric">{fmt(l.applyClicks)}</td>
                    <td className="actions">
                      {l.status === "live" && l.source === "imported" && !l.confirmed ? (
                        <form action={confirmListingAction}>
                          <input type="hidden" name="companyId" value={membership.companyId} />
                          <input type="hidden" name="jobId" value={l.id} />
                          <Button type="submit" size="sm" aria-label={`Confirm ${l.title}`}>
                            Confirm
                          </Button>
                        </form>
                      ) : null}
                      {l.status === "live" || l.status === "in_review" ? (
                        <form action={removeListingAction}>
                          <input type="hidden" name="companyId" value={membership.companyId} />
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
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="sw-muted">
            No listings yet. Post your first role, or connect your hiring system and we’ll import
            them.
          </p>
        )}
        <p className="sw-small sw-muted">
          Imported roles update from your hiring system several times a day. Confirm one to show the
          verified employer badge on it; remove one to take it off samepath for good.
        </p>
      </section>
    </div>
  );
}
