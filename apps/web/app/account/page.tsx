import type { Metadata } from "next";
import { accounts } from "@samepath/db";
import { getPasswordLogin, listHiddenCompanies, MIN_PASSWORD } from "@samepath/members";
import { showCompanyAction } from "../companies/actions";
import { Badge, Button, Card, Checkbox, Input } from "@samepath/ui";
import { eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { isAdmin } from "@samepath/admin";
import { listApiKeys, PLANS } from "@samepath/mcp";
import { activePlans, money, PLANS as BILLING_PLANS } from "@samepath/billing";
import { billingOn, mode } from "@/lib/billing";
import { buyPlanAction, manageBillingAction } from "../pricing/actions";
import Link from "next/link";
import { auth, socialProviders } from "@/auth";
import { db } from "@/lib/db";
import { siteUrl } from "@/lib/urls";
import { ApiKeys } from "./ApiKeys";
import {
  connectAction,
  deleteAccountAction,
  removePasswordAction,
  resendConfirmationAction,
  setPasswordAction,
  signOutAction,
} from "./actions";
import { SocialIcon } from "../signin/SocialIcon";

const PW_ERRORS: Record<string, string> = {
  username:
    "Use 3 to 30 letters, numbers, dots, dashes or underscores, starting with a letter or number.",
  username_taken: "That username is taken. Try another.",
  short: `Use at least ${MIN_PASSWORD} characters. A few words together work well.`,
  long: "That’s longer than we accept. Use 200 characters or fewer.",
  common: "That password is too easy to guess. Try a few words together.",
  same: "Pick a password that isn’t your username or email.",
  throttled: "We’ve sent a lot of emails today. Try again tomorrow.",
};

const PW_DONE: Record<string, string> = {
  saved: "Password saved.",
  removed: "Password removed. Sign in with an email link instead.",
  sent: "Confirmation link sent. Check your inbox.",
};

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Your account", robots: { index: false } };

export default async function AccountPage({
  searchParams,
}: {
  searchParams: Promise<{
    error?: string;
    done?: string;
    pw?: string;
    pwerror?: string;
    welcome?: string;
  }>;
}) {
  const session = await auth();
  if (!session?.user) redirect("/signin?next=/account");
  const { error, done, pw, pwerror, welcome } = await searchParams;
  const password = session.user.id ? await getPasswordLogin(db(), session.user.id) : null;
  const linked = session.user.id
    ? new Set(
        (
          await db()
            .select({ provider: accounts.provider })
            .from(accounts)
            .where(eq(accounts.userId, session.user.id))
        ).map((a) => a.provider),
      )
    : new Set<string>();
  const admin = session.user.id ? await isAdmin(db(), session.user.id) : false;
  const keys = session.user.id ? await listApiKeys(db(), session.user.id) : [];
  const hidden = session.user.id ? await listHiddenCompanies(db(), session.user.id) : [];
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
        <Card id="signing-in" className="account-signin">
          <h2 className="sw-h3">Signing in</h2>
          {welcome ? (
            <p className="notice" role="status">
              Welcome to samepath! We sent a link to <strong>{session.user.email}</strong> to
              confirm your address.
            </p>
          ) : null}
          {pw && PW_DONE[pw] ? (
            <p className="notice" role="status">
              {PW_DONE[pw]}
            </p>
          ) : null}
          <ul className="signin-methods">
            <li>
              <span>Email link</span>
              <Badge tone="neutral">Always on</Badge>
            </li>
            <li>
              <span>
                Password
                {password ? (
                  <>
                    {" "}
                    · username <strong>{password.username}</strong>
                  </>
                ) : null}
              </span>
              {password ? (
                password.emailConfirmed ? (
                  <Badge tone="fern">On</Badge>
                ) : (
                  <Badge tone="ochre">Confirm your email</Badge>
                )
              ) : (
                <Badge tone="neutral">Not set</Badge>
              )}
            </li>
            {socialProviders.map((p) => (
              <li key={p.id}>
                <span className="signin-method-name">
                  <SocialIcon id={p.id} />
                  {p.label}
                </span>
                {linked.has(p.id) ? (
                  <Badge tone="fern">Connected</Badge>
                ) : (
                  <form action={connectAction}>
                    <input type="hidden" name="provider" value={p.id} />
                    <Button type="submit" size="sm">
                      Connect {p.label}
                    </Button>
                  </form>
                )}
              </li>
            ))}
          </ul>
          {password && !password.emailConfirmed ? (
            <form action={resendConfirmationAction} className="account-confirm">
              <p className="sw-small sw-muted">
                Confirm your address to keep your password: until then, signing in with an email
                link{socialProviders.length ? " or a connected account" : ""} removes it.
              </p>
              <Button type="submit" size="sm">
                Send the confirmation link again
              </Button>
            </form>
          ) : null}
          <details className="account-password" open={!!pwerror && pwerror !== "throttled"}>
            <summary>{password ? "Change your username or password" : "Add a password"}</summary>
            <form action={setPasswordAction} className="auth-form">
              <Input
                name="username"
                label="Username"
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                required
                defaultValue={password?.username ?? ""}
                error={
                  pwerror === "username" || pwerror === "username_taken"
                    ? PW_ERRORS[pwerror]
                    : undefined
                }
              />
              <Input
                name="password"
                type="password"
                label={password ? "New password" : "Password"}
                autoComplete="new-password"
                required
                minLength={MIN_PASSWORD}
                hint={`At least ${MIN_PASSWORD} characters.`}
                error={
                  pwerror && !["username", "username_taken", "throttled"].includes(pwerror)
                    ? PW_ERRORS[pwerror]
                    : undefined
                }
              />
              <div>
                <Button type="submit" variant="primary">
                  Save password
                </Button>
              </div>
            </form>
            {password ? (
              <form action={removePasswordAction}>
                <Button type="submit" variant="quiet" size="sm">
                  Remove my password
                </Button>
              </form>
            ) : null}
          </details>
          {pwerror === "throttled" ? (
            <p className="sw-field-error" role="alert">
              {PW_ERRORS.throttled}
            </p>
          ) : null}
          <form action={signOutAction}>
            <Button type="submit">Sign out</Button>
          </form>
        </Card>

        <Card id="hidden">
          <h2 className="sw-h3">Hidden companies</h2>
          {hidden.length ? (
            <>
              <p className="sw-muted">
                Their jobs stay out of your searches, home feed and email alerts. Their own company
                pages still list them.
              </p>
              <ul className="hidden-companies">
                {hidden.map((c) => (
                  <li key={c.id}>
                    <Link href={`/companies/${encodeURIComponent(c.domain)}`}>{c.name}</Link>
                    <form action={showCompanyAction}>
                      <input type="hidden" name="companyId" value={c.id} />
                      <input type="hidden" name="back" value="/account#hidden" />
                      <Button
                        type="submit"
                        variant="quiet"
                        size="sm"
                        aria-label={`Show again: ${c.name}`}
                      >
                        Show again
                      </Button>
                    </form>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p className="sw-muted">
              None. To keep a company out of your job searches, choose “Hide from my job searches”
              on its page.
            </p>
          )}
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
