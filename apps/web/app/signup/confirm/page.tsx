import type { Metadata } from "next";
import { confirmPasswordEmail } from "@samepath/members";
import { Button, Card } from "@samepath/ui";
import Link from "next/link";
import { db } from "@/lib/db";
import { confirmEmailAction } from "./actions";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Confirm your email", robots: { index: false } };

type Props = {
  searchParams: Promise<{ u?: string; e?: string; s?: string; done?: string; error?: string }>;
};

export default async function ConfirmEmailPage({ searchParams }: Props) {
  const sp = await searchParams;
  const secret = process.env.AUTH_SECRET;
  // Only checks the link. Confirming takes the button, so a mail scanner opening it does nothing.
  const state = sp.done
    ? "confirmed"
    : sp.error
      ? sp.error
      : secret
        ? await confirmPasswordEmail(db(), sp, secret, { apply: false })
        : "invalid";
  return (
    <div className="sw-container auth-page">
      <Card className="auth-card" role="status">
        <div className="auth-arch" aria-hidden="true" />
        {state === "confirmed" ? (
          <>
            <h1 className="sw-h1">Email confirmed</h1>
            <p>Thanks. Your password is set for good, and alerts will reach this address.</p>
            <p>
              <Link href="/account">Go to your account</Link>
            </p>
          </>
        ) : state === "valid" ? (
          <>
            <h1 className="sw-h1">Confirm your email</h1>
            <p>One click and this address is confirmed for your samepath account.</p>
            <form action={confirmEmailAction}>
              <input type="hidden" name="u" value={sp.u} />
              <input type="hidden" name="e" value={sp.e} />
              <input type="hidden" name="s" value={sp.s} />
              <Button type="submit" variant="primary" block>
                Confirm my email
              </Button>
            </form>
          </>
        ) : (
          <>
            <h1 className="sw-h1">
              {state === "expired" ? "That link has expired" : "That link doesn’t work"}
            </h1>
            <p>
              Sign in and send a new confirmation link from{" "}
              <Link href="/account">your account</Link>.
            </p>
          </>
        )}
      </Card>
    </div>
  );
}
