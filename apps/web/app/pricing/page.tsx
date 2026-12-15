import type { Metadata } from "next";
import Link from "next/link";
import {
  activePlans,
  FREE_TAILORED_PER_MONTH,
  money,
  PROMOTION_PRICES,
  type PlanKey,
} from "@samepath/billing";
import { billingOn } from "@/lib/billing";
import { db } from "@/lib/db";
import { currentUserId } from "@/lib/session";
import { PlanCard, type PlanCta } from "../_components/PlanCard";
import { buyPlanAction } from "./actions";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Pricing",
  description:
    "Samepath is free for job seekers. Plus removes the tailoring cap; employers pay for candidate matching, workforce planning and home page promotions.",
  alternates: { canonical: "/pricing" },
};

export default async function PricingPage() {
  const userId = await currentUserId();
  const on = billingOn();
  const mine = new Set<PlanKey>(
    userId && on
      ? (await activePlans(db(), { ownerType: "user", ownerId: userId })).map((p) => p.plan)
      : [],
  );
  const personal = (plan: PlanKey): PlanCta =>
    !on
      ? { kind: "soon" }
      : mine.has(plan)
        ? { kind: "current", note: "Manage it from your account." }
        : userId
          ? { kind: "buy", action: buyPlanAction }
          : {
              kind: "link",
              href: `/signin?next=${encodeURIComponent("/pricing")}`,
              label: "Sign in to start",
            };
  const company: PlanCta = on
    ? { kind: "link", href: "/employers/billing", label: "Choose for your company" }
    : { kind: "soon" };

  return (
    <div className="sw-container pricing-page">
      <header className="page-head pricing-head">
        <h1 className="sw-h1">Pricing</h1>
        <p className="pricing-lead">
          Searching, saving, alerts and your profile are free and stay free. Pay only for the things
          that save you hours.
        </p>
        {!on ? (
          <p className="notice" role="status">
            Payments aren&rsquo;t switched on yet. During early access every feature on this page is
            free.
          </p>
        ) : null}
      </header>

      <section aria-labelledby="seekers-h" className="pricing-section">
        <h2 id="seekers-h" className="sw-h2">
          For job seekers
        </h2>
        <div className="plan-grid">
          <article className="plan-card" aria-labelledby="plan-free">
            <header className="plan-head">
              <h3 id="plan-free" className="sw-h3">
                Free
              </h3>
            </header>
            <p className="plan-price">
              <span className="plan-amount sw-numeric">$0</span>
            </p>
            <p className="sw-muted plan-blurb">Everything you need to find the right job.</p>
            <ul className="plan-perks">
              <li>Every listing, straight from the employer</li>
              <li>Alerts, saved searches and an application tracker</li>
              <li>Your profile, share card and skill growth</li>
              <li>{FREE_TAILORED_PER_MONTH} tailored resumes a month</li>
            </ul>
          </article>
          <PlanCard plan="plus" cta={personal("plus")} highlight />
          <PlanCard plan="developer" cta={personal("developer")} />
        </div>
      </section>

      <section aria-labelledby="employers-h" className="pricing-section">
        <h2 id="employers-h" className="sw-h2">
          For employers
        </h2>
        <p className="sw-muted">
          Claiming your company, confirming imported roles and posting new ones are free.{" "}
          <Link href="/employers">How it works</Link>
        </p>
        <div className="plan-grid">
          <PlanCard plan="hire" cta={company} />
          <PlanCard plan="workforce" cta={company} highlight />
          <article className="plan-card" aria-labelledby="plan-promo">
            <header className="plan-head">
              <h3 id="plan-promo" className="sw-h3">
                Home page promotion
              </h3>
            </header>
            <p className="plan-price">
              <span className="sw-small sw-muted">from </span>
              <span className="plan-amount sw-numeric">{money(PROMOTION_PRICES[7])}</span>
            </p>
            <p className="sw-muted plan-blurb">
              Put one role in the first slot job seekers see, labelled &ldquo;Promoted&rdquo;.
            </p>
            <ul className="plan-perks">
              {Object.entries(PROMOTION_PRICES).map(([days, cents]) => (
                <li key={days}>
                  {days} days: <span className="sw-numeric">{money(cents)}</span>
                </li>
              ))}
              <li>Refunded in full if we don&rsquo;t approve it</li>
            </ul>
            <div className="plan-cta">
              <a
                className="sw-btn sw-btn-secondary sw-btn-md sw-btn-block"
                href="/employers/promote"
              >
                Promote a role
              </a>
            </div>
          </article>
        </div>
      </section>

      <section aria-labelledby="faq-h" className="pricing-section pricing-faq">
        <h2 id="faq-h" className="sw-h2">
          Questions
        </h2>
        <dl>
          <dt>Will job seekers ever pay to apply or to be seen?</dt>
          <dd>
            No. Every listing links to the employer&rsquo;s own posting, and nobody can pay to rank
            higher in search. Promotions sit in one labelled slot on the home page.
          </dd>
          <dt>How do payments work?</dt>
          <dd>
            Checkout and invoices run through Stripe. We never see or store your card. Change or
            cancel any time from your account or your company&rsquo;s billing page.
          </dd>
          <dt>What happens when a trial ends?</dt>
          <dd>
            Employer plans start with a free trial. If you cancel before it ends you aren&rsquo;t
            charged; otherwise the monthly price starts then.
          </dd>
        </dl>
      </section>
    </div>
  );
}
