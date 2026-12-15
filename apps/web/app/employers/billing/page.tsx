import type { Metadata } from "next";
import Link from "next/link";
import { activePlans, money, PLANS, planFor, type Feature, type PlanKey } from "@samepath/billing";
import { Button } from "@samepath/ui";
import { billingOn, mode } from "@/lib/billing";
import { db } from "@/lib/db";
import { requireMembership } from "@/lib/employer";
import { safeRedirect } from "@/lib/safe-redirect";
import { PlanCard, type PlanCta } from "../../_components/PlanCard";
import { buyPlanAction, manageBillingAction } from "../../pricing/actions";
import { EmployerNav } from "../_components/EmployerNav";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Plan and billing", robots: { index: false } };

type Props = {
  searchParams: Promise<{
    company?: string;
    feature?: string;
    back?: string;
    done?: string;
    error?: string;
  }>;
};

/** What a locked feature is, in the words of the page that sent the employer here. */
const WHY: Record<Feature, string> = {
  candidates: "Finding candidates and inviting them to apply is part of the Hire plan.",
  employer_api: "The employer API seat comes with the Hire plan.",
  planning: "Staffing needs, forecasts, budget and analytics are part of the Workforce plan.",
  unlimited_tailoring: "",
  developer_api: "",
};

const FEATURES = new Set<string>(Object.keys(WHY));

const day = (d: Date) =>
  d.toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "UTC" });

export default async function EmployerBillingPage({ searchParams }: Props) {
  const sp = await searchParams;
  const { membership, manages } = await requireMembership(sp.company, "/employers/billing");
  const companyId = membership.companyId;
  const on = billingOn();
  const plans = on ? await activePlans(db(), { ownerType: "company", ownerId: companyId }) : [];
  const current = plans[0];
  const feature = FEATURES.has(sp.feature ?? "") ? (sp.feature as Feature) : null;
  const wanted = feature ? planFor(feature).key : null;
  const back = sp.back ? safeRedirect(sp.back, "") : "";

  const cta = (plan: PlanKey): PlanCta => {
    if (!on) return { kind: "soon" };
    if (plans.some((p) => p.plan === plan)) {
      const p = plans.find((x) => x.plan === plan)!;
      return {
        kind: "current",
        note: p.trialing
          ? `Free trial${p.currentPeriodEnd ? ` until ${day(p.currentPeriodEnd)}` : ""}`
          : p.cancelAtPeriodEnd && p.currentPeriodEnd
            ? `Ends ${day(p.currentPeriodEnd)}`
            : p.currentPeriodEnd
              ? `Renews ${day(p.currentPeriodEnd)}`
              : "Active",
      };
    }
    if (!manages) return { kind: "soon" };
    return { kind: "buy", action: buyPlanAction, companyId };
  };

  return (
    <div className="sw-container control">
      <EmployerNav companyId={companyId} current="billing" role={membership.role} />
      <header className="control-head">
        <div>
          <h1 className="sw-h1">Plan and billing</h1>
          <p className="sw-muted">
            {current
              ? `${membership.name} is on ${PLANS[current.plan].label}${current.trialing ? " (free trial)" : ""}.`
              : on
                ? `${membership.name} is on Free: claiming, posting and confirming roles cost nothing.`
                : "Payments aren’t switched on yet, so every employer feature is open during early access."}
          </p>
        </div>
        {current && manages && mode() === "stripe" ? (
          <form action={manageBillingAction}>
            <input type="hidden" name="companyId" value={companyId} />
            <Button type="submit" variant="secondary">
              Manage billing
            </Button>
          </form>
        ) : null}
      </header>

      {sp.done && sp.done in PLANS ? (
        <p className="notice" role="status">
          You&rsquo;re on {PLANS[sp.done as PlanKey].label}. Everything in it is unlocked for your
          whole team.
          {back ? (
            <>
              {" "}
              <Link href={back}>Go back to where you were</Link>
            </>
          ) : null}
        </p>
      ) : null}
      {sp.error === "owner" || (!manages && on) ? (
        <p className="notice" role="status">
          Only owners and recruiters can change the plan. Ask one of them to upgrade.
        </p>
      ) : null}
      {feature && WHY[feature] && !plans.some((p) => PLANS[p.plan].features.includes(feature)) ? (
        <div className="upgrade-callout" role="status">
          <p className="sw-body-strong">{WHY[feature]}</p>
          <p className="sw-muted">
            {PLANS[wanted!].trialDays
              ? `Try it free for ${String(PLANS[wanted!].trialDays)} days, then ${money(PLANS[wanted!].monthlyCents)} a month for your whole team.`
              : `${money(PLANS[wanted!].monthlyCents)} a month for your whole team.`}
          </p>
        </div>
      ) : null}

      <div className="plan-grid">
        <PlanCard plan="hire" cta={cta("hire")} highlight={wanted === "hire"} />
        <PlanCard plan="workforce" cta={cta("workforce")} highlight={wanted !== "hire"} />
      </div>
      <p className="sw-small sw-muted">
        Promotions are paid one at a time from{" "}
        <Link href={`/employers/promote?company=${companyId}`}>Promote a role</Link>.{" "}
        <Link href="/pricing">Compare every plan</Link>
      </p>
    </div>
  );
}
