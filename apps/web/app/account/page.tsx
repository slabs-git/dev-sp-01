import type { Metadata } from "next";
import { Badge, Button, Card, Checkbox } from "@samepath/ui";
import { redirect } from "next/navigation";
import { isAdmin } from "@samepath/admin";
import { listApiKeys, PLANS } from "@samepath/mcp";
import { activePlans, money, PLANS as BILLING_PLANS } from "@samepath/billing";
import { billingOn, mode } from "@/lib/billing";
import { buyPlanAction, manageBillingAction } from "../pricing/actions";
import Link from "next/link";
import { auth } from "@/auth";
import { db } from "@/lib/db";
import { siteUrl } from "@/lib/urls";
import { ApiKeys } from "./ApiKeys";
import { deleteAccountAction, signOutAction } from "./actions";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Your account", robots: { index: false } };

export default async function AccountPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; done?: string }>;
}) {
  const session = await auth();
  if (!session?.user) redirect("/signin?next=/account");
  const { error, done } = await searchParams;
  const admin = session.user.id ? await isAdmin(db(), session.user.id) : false;
  const keys = session.user.id ? await listApiKeys(db(), session.user.id) : [];
  const endpoint = `${siteUrl()}/api/mcp`;
  const on = billingOn();
  const plans =
    on && session.user.id
      ? await activePlans(db(), { ownerType: "user", ownerId: session.user.id })
      : [];
  const has = (k: "plus" | "developer") => plans.some((p) => p.plan === k);
  return (
    <div className="sw-container account-page">
      <header className="page-head">
        <h1 className="sw-h1">Your account</h1>
        <p>
          Signed in as <strong>{session.user.email}</strong>
          {admin ? (
            <>
              {" · "}
              <Link href="/admin">Admin console</Link>
            </>
          ) : null}
        </p>
      </header>

      <div className="account-grid">
        <Card>
          <h2 className="sw-h3">Signing in</h2>
          <p className="sw-muted">
            We email you a one-time link each time. There’s no password to forget or leak.
          </p>
          <form action={signOutAction}>
            <Button type="submit">Sign out</Button>
          </form>
        </Card>

        <Card>
          <h2 className="sw-h3">Your data</h2>
          <p className="sw-muted">
            Download everything samepath holds about you: your account, profile, saved jobs,
            searches and activity.
          </p>
          <a className="sw-btn sw-btn-secondary sw-btn-md" href="/account/export" download>
            Download my data (JSON)
          </a>
        </Card>

        <Card id="billing">
          <h2 className="sw-h3">Your plan</h2>
          {done === "plus" || done === "developer" ? (
            <p className="notice" role="status">
              Thanks! {BILLING_PLANS[done].label} is on.
            </p>
          ) : null}
          <p className="sw-muted">
            {plans.length
              ? `You’re on ${plans.map((p) => BILLING_PLANS[p.plan].label).join(" and ")}.`
              : on
                ? "You’re on Free. Searching, alerts, your profile and the tracker stay free."
                : "Everything is free during early access."}
          </p>
          {on ? (
            <div className="account-plan-actions">
              {!has("plus") ? (
                <form action={buyPlanAction}>
                  <input type="hidden" name="plan" value="plus" />
                  <Button type="submit" variant="primary">
                    Get Plus, {money(BILLING_PLANS.plus.monthlyCents)}/month
                  </Button>
                </form>
              ) : null}
              {plans.length && mode() === "stripe" ? (
                <form action={manageBillingAction}>
                  <Button type="submit">Manage billing</Button>
                </form>
              ) : null}
              <Link href="/pricing">See what each plan includes</Link>
            </div>
          ) : null}
        </Card>

        <Card id="api-keys">
          <h2 className="sw-h3">Use Samepath in your AI assistant</h2>
          <p className="sw-muted">
            Add <code>{endpoint}</code> as a connector (MCP server) in Claude or another assistant
            to search jobs, read listings and check pay from a chat. It works without a key; a free
            key adds your saved jobs and a higher allowance.
          </p>
          <ApiKeys
            endpoint={endpoint}
            keys={keys.map((k) => ({
              id: k.id,
              name: k.name,
              prefix: k.prefix,
              plan: PLANS[k.plan].label,
              lastUsed: k.lastUsedAt
                ? k.lastUsedAt.toLocaleDateString("en-US", { month: "short", day: "numeric" })
                : null,
            }))}
          />
          {on && !has("developer") ? (
            <form action={buyPlanAction} className="account-dev-plan">
              <input type="hidden" name="plan" value="developer" />
              <p className="sw-small sw-muted">
                Building on Samepath? The Developer API plan lifts every key to 100,000 calls a
                month for {money(BILLING_PLANS.developer.monthlyCents)}.
              </p>
              <Button type="submit" size="sm">
                Get the Developer API plan
              </Button>
            </form>
          ) : null}
        </Card>

        <Card className="account-danger">
          <h2 className="sw-h3">Delete your account</h2>
          <p className="sw-muted">
            This removes your account, profile, saved jobs and alerts right away. It can’t be
            undone.
          </p>
          <form action={deleteAccountAction} className="sw-stack">
            <Checkbox
              name="confirm"
              value="delete"
              label="I understand this deletes my account for good"
              required
            />
            {error === "confirm" ? (
              <p className="sw-field-error" role="alert">
                Tick the box to confirm.
              </p>
            ) : null}
            <div>
              <Button type="submit" variant="danger">
                Delete my account
              </Button>
            </div>
          </form>
          <Badge tone="neutral">Deleted within seconds, not 30 days</Badge>
        </Card>
      </div>
    </div>
  );
}
