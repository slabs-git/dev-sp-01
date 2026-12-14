import type { Metadata } from "next";
import Link from "next/link";
import { Badge, Button, type BadgeTone } from "@samepath/ui";
import { companyListings, companyPromotions, type PromotionState } from "@samepath/employers";
import { db } from "@/lib/db";
import { requireManager } from "@/lib/employer";
import { money, PROMOTION_PRICES } from "@samepath/billing";
import { billingOn } from "@/lib/billing";
import {
  cancelPromotionAction,
  createPromotionAction,
  payPromotionAction,
  togglePromotionAction,
} from "../actions";
import { PromoteForm } from "./PromoteForm";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Promote a role", robots: { index: false } };

type Props = {
  searchParams: Promise<{ company?: string; done?: string; error?: string; field?: string }>;
};

const STATE: Record<PromotionState, { label: string; tone: BadgeTone }> = {
  awaiting_payment: { label: "Waiting for payment", tone: "ochre" },
  in_review: { label: "In review", tone: "ochre" },
  running: { label: "Running", tone: "fern" },
  scheduled: { label: "Scheduled", tone: "neutral" },
  paused: { label: "Paused", tone: "neutral" },
  not_approved: { label: "Not approved", tone: "berry" },
  ended: { label: "Ended", tone: "neutral" },
};

const DONE: Record<string, string> = {
  submitted: "Submitted. We review promotions within one business day.",
  paid: "Paid, thank you. We review promotions within one business day, and refund in full if we don’t approve one.",
  unpaid:
    "Checkout was cancelled, so nothing was charged. Pay from the list below when you’re ready, or remove it.",
  removed: "Removed. Nothing was charged.",
  paused: "Paused. It’s off the home page until you resume it.",
  resumed: "Resumed. It’s back in the home page rotation.",
};

const day = (d: Date) =>
  d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

export default async function PromotePage({ searchParams }: Props) {
  const sp = await searchParams;
  const { membership } = await requireManager(sp.company, "/employers/promote");
  const [listings, promos] = await Promise.all([
    companyListings(db(), membership.companyId),
    companyPromotions(db(), membership.companyId),
  ]);
  const live = listings.filter((l) => l.status === "live");
  const q = `?company=${membership.companyId}`;

  return (
    <div className="sw-container control">
      <nav aria-label="Breadcrumb" className="crumbs sw-small">
        <Link href={`/employers/dashboard${q}`}>{membership.name}</Link>
        <span aria-hidden="true"> / </span>
        <span aria-current="page">Promote a role</span>
      </nav>
      <header className="control-head">
        <div>
          <h1 className="sw-h1">Promote a role</h1>
          <p className="sw-muted">
            Put a role at the top of the samepath home page, the first thing job seekers see.
          </p>
        </div>
      </header>
      {sp.done && DONE[sp.done] ? (
        <p className="notice" role="status">
          {DONE[sp.done]}
        </p>
      ) : null}

      {live.length ? (
        <PromoteForm
          roles={live.map((l) => ({
            id: l.id,
            title: l.title,
            company: membership.name,
            meta: l.location ?? "Location not listed",
          }))}
          companyId={membership.companyId}
          action={createPromotionAction}
          error={sp.error ? { field: sp.field ?? "", message: sp.error } : undefined}
          prices={
            billingOn()
              ? Object.fromEntries(
                  Object.entries(PROMOTION_PRICES).map(([d, c]) => [Number(d), money(c)]),
                )
              : undefined
          }
        />
      ) : (
        <div className="empty-panel">
          <p className="sw-body-strong">You need a live role to promote.</p>
          <p className="sw-muted">
            <Link href={`/employers/post${q}`}>Post a job</Link> or confirm an imported one first.
          </p>
        </div>
      )}

      <section aria-labelledby="promos-h" className="dashboard-section">
        <h2 id="promos-h" className="sw-h2">
          Your promotions
        </h2>
        {promos.length ? (
          <ul className="roles">
            {promos.map((p) => (
              <li key={p.id} className="role promo-row">
                <div className="role-main">
                  <span className="role-title">{p.headline}</span>
                  <p className="role-sub sw-small sw-muted">
                    <Badge tone={STATE[p.state].tone}>{STATE[p.state].label}</Badge>
                    <span>{p.jobTitle}</span>
                    <span className="sw-numeric">
                      {day(p.startsAt)} – {day(p.endsAt)}
                    </span>
                  </p>
                  {p.state === "not_approved" && p.reviewNote ? (
                    <p className="sw-small role-note">Reviewer: {p.reviewNote}</p>
                  ) : null}
                </div>
                <dl className="role-stats">
                  <div>
                    <dt>Seen</dt>
                    <dd className="sw-numeric">{p.impressions.toLocaleString("en-US")}</dd>
                  </div>
                  <div>
                    <dt>Clicks</dt>
                    <dd className="sw-numeric">{p.clicks.toLocaleString("en-US")}</dd>
                  </div>
                  <div>
                    <dt>Click rate</dt>
                    <dd className="sw-numeric">
                      {p.ctr === null ? "–" : `${(p.ctr * 100).toFixed(1)}%`}
                    </dd>
                  </div>
                </dl>
                <div className="role-actions">
                  {p.state === "awaiting_payment" ? (
                    <>
                      <form action={payPromotionAction}>
                        <input type="hidden" name="companyId" value={membership.companyId} />
                        <input type="hidden" name="id" value={p.id} />
                        <Button type="submit" size="sm" variant="primary">
                          Pay now
                        </Button>
                      </form>
                      <form action={cancelPromotionAction}>
                        <input type="hidden" name="companyId" value={membership.companyId} />
                        <input type="hidden" name="id" value={p.id} />
                        <Button type="submit" size="sm" variant="quiet">
                          Remove
                        </Button>
                      </form>
                    </>
                  ) : null}
                  {p.state === "running" || p.state === "paused" ? (
                    <form action={togglePromotionAction}>
                      <input type="hidden" name="companyId" value={membership.companyId} />
                      <input type="hidden" name="id" value={p.id} />
                      <input type="hidden" name="pause" value={p.state === "running" ? "1" : "0"} />
                      <Button
                        type="submit"
                        size="sm"
                        variant="secondary"
                        aria-label={`${p.state === "running" ? "Pause" : "Resume"} ${p.headline}`}
                      >
                        {p.state === "running" ? "Pause" : "Resume"}
                      </Button>
                    </form>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="sw-muted">No promotions yet.</p>
        )}
      </section>
    </div>
  );
}
