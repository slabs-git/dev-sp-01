import { money, PLANS, type PlanKey } from "@samepath/billing";
import { Badge, Button } from "@samepath/ui";
import type { ReactNode } from "react";

export type PlanCta =
  | { kind: "buy"; action: (formData: FormData) => Promise<void>; companyId?: string }
  | { kind: "current"; note?: string }
  | { kind: "link"; href: string; label: string }
  | { kind: "soon" };

/** One plan on the pricing page, the employer billing page or an upgrade prompt. */
export function PlanCard({
  plan,
  cta,
  highlight = false,
  children,
}: {
  plan: PlanKey;
  cta: PlanCta;
  highlight?: boolean;
  children?: ReactNode;
}) {
  const p = PLANS[plan];
  const id = `plan-${plan}`;
  return (
    <article className={`plan-card${highlight ? " is-highlight" : ""}`} aria-labelledby={id}>
      <header className="plan-head">
        <h3 id={id} className="sw-h3">
          {p.label}
        </h3>
        {cta.kind === "current" ? <Badge tone="fern">Your plan</Badge> : null}
      </header>
      <p className="plan-price">
        <span className="plan-amount sw-numeric">{money(p.monthlyCents)}</span>
        <span className="sw-small sw-muted">
          {" "}
          / month{p.owner === "company" ? " per company" : ""}
        </span>
      </p>
      <p className="sw-muted plan-blurb">{p.blurb}</p>
      <ul className="plan-perks">
        {p.perks.map((perk) => (
          <li key={perk}>{perk}</li>
        ))}
      </ul>
      {children}
      <div className="plan-cta">
        {cta.kind === "buy" ? (
          <form action={cta.action}>
            <input type="hidden" name="plan" value={plan} />
            {cta.companyId ? <input type="hidden" name="companyId" value={cta.companyId} /> : null}
            <Button type="submit" variant={highlight ? "primary" : "secondary"} block>
              {p.trialDays ? `Start ${String(p.trialDays)}-day free trial` : `Get ${p.label}`}
            </Button>
          </form>
        ) : cta.kind === "link" ? (
          <a className="sw-btn sw-btn-secondary sw-btn-md sw-btn-block" href={cta.href}>
            {cta.label}
          </a>
        ) : cta.kind === "current" ? (
          <p className="sw-small sw-muted">{cta.note ?? "Active"}</p>
        ) : (
          <Button type="button" block disabled>
            Payments open soon
          </Button>
        )}
        {p.trialDays && cta.kind === "buy" ? (
          <p className="sw-small sw-muted plan-fine">
            No charge for {p.trialDays} days. Cancel before then and you pay nothing.
          </p>
        ) : null}
      </div>
    </article>
  );
}
