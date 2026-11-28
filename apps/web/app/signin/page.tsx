import type { Metadata } from "next";
import { Button, Card, Input } from "@samepath/ui";
import { redirect } from "next/navigation";
import { auth, googleEnabled } from "@/auth";
import { safeRedirect } from "@/lib/safe-redirect";
import { emailSignIn, googleSignIn } from "./actions";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Sign in", robots: { index: false } };

const ERRORS: Record<string, string> = {
  email: "Enter an email address, like you@example.com.",
  send: "We couldn’t send the link just now. Try again in a minute.",
  throttled: "That’s a lot of sign-in links in a short time. Wait a little, then try again.",
  Verification: "That link has expired or was already used. Ask for a new one below.",
  OAuthAccountNotLinked: "That email already uses a sign-in link. Sign in with your email instead.",
};

type Props = { searchParams: Promise<{ next?: string; error?: string }> };

export default async function SignInPage({ searchParams }: Props) {
  const sp = await searchParams;
  const next = safeRedirect(sp.next);
  if ((await auth())?.user) redirect(next);
  const error = sp.error
    ? (ERRORS[sp.error] ?? "Something went wrong signing you in. Try again.")
    : null;
  return (
    <div className="sw-container auth-page">
      <Card className="auth-card">
        <div className="auth-arch" aria-hidden="true" />
        <h1 className="sw-h1">Sign in or create an account</h1>
        <p className="sw-muted">
          Save jobs, get alerts for your searches, and see how you match each role. No password
          needed.
        </p>
        <form action={emailSignIn} className="auth-form">
          <input type="hidden" name="next" value={next} />
          <Input
            name="email"
            type="email"
            label="Email"
            autoComplete="email"
            required
            placeholder="you@example.com"
            error={error ?? undefined}
          />
          <Button type="submit" variant="primary" block>
            Email me a sign-in link
          </Button>
        </form>
        {googleEnabled ? (
          <>
            <div className="auth-divider" aria-hidden="true">
              <span>or</span>
            </div>
            <form action={googleSignIn}>
              <input type="hidden" name="next" value={next} />
              <Button type="submit" block>
                Continue with Google
              </Button>
            </form>
          </>
        ) : null}
        <p className="sw-small sw-muted">
          We never sell your data, and recruiters only see your profile if you opt in.
        </p>
      </Card>
    </div>
  );
}
