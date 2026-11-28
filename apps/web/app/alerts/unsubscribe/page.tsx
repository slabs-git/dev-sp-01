import type { Metadata } from "next";
import { Button, Card } from "@samepath/ui";
import { verifyUnsubscribe } from "@samepath/members";
import Link from "next/link";
import { alertsSecret } from "@/lib/alerts";
import { confirmUnsubscribe } from "./actions";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Email alerts", robots: { index: false } };

type Props = { searchParams: Promise<{ id?: string; sig?: string; status?: string }> };

/**
 * Unsubscribe without signing in. The link only shows a button: mail scanners that open links
 * must not unsubscribe people, so the change happens on the form post.
 */
export default async function UnsubscribePage({ searchParams }: Props) {
  const { id = "", sig = "", status } = await searchParams;
  const valid = status === undefined && verifyUnsubscribe(id, sig, alertsSecret());
  return (
    <div className="sw-container auth-page">
      <Card className="auth-card">
        <div className="auth-arch" aria-hidden="true" />
        {status === "done" ? (
          <div role="status" className="sw-stack">
            <h1 className="sw-h1">Alerts turned off</h1>
            <p>
              You won’t get emails for that search any more. It’s still saved if you want it back.
            </p>
            <p>
              <Link href="/saved?tab=searches">Manage your saved searches</Link>
            </p>
          </div>
        ) : valid ? (
          <form action={confirmUnsubscribe} className="sw-stack">
            <h1 className="sw-h1">Turn off these alerts?</h1>
            <p className="sw-muted">
              You’ll stop getting emails for this saved search. You can turn them back on any time.
            </p>
            <input type="hidden" name="id" value={id} />
            <input type="hidden" name="sig" value={sig} />
            <div>
              <Button type="submit" variant="primary">
                Turn off alerts
              </Button>
            </div>
          </form>
        ) : (
          <div className="sw-stack">
            <h1 className="sw-h1">This link doesn’t work</h1>
            <p className="sw-muted">
              It may have been cut short in your email app.{" "}
              <Link href="/saved?tab=searches">Sign in to manage your alerts</Link> instead.
            </p>
          </div>
        )}
      </Card>
    </div>
  );
}
