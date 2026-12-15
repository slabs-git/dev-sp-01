import type { Metadata } from "next";
import { Button, Card, Input } from "@samepath/ui";
import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { safeRedirect } from "@/lib/safe-redirect";
import { passwordSignIn } from "../actions";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Sign in with a password", robots: { index: false } };

const ERRORS: Record<string, string> = {
  missing: "Enter your username or email and your password.",
  wrong: "That username or email and password don’t match. Check them and try again.",
  throttled: "Too many tries in a short time. Wait 15 minutes, or sign in with an email link.",
};

type Props = { searchParams: Promise<{ next?: string; error?: string; login?: string }> };

export default async function PasswordSignInPage({ searchParams }: Props) {
  const sp = await searchParams;
  const next = safeRedirect(sp.next);
  if ((await auth())?.user) redirect(next);
  const error = sp.error ? (ERRORS[sp.error] ?? ERRORS.wrong) : undefined;
  const q = next === "/account" ? "" : `?next=${encodeURIComponent(next)}`;
  return (
    <div className="sw-container auth-page">
      <Card className="auth-card">
        <div className="auth-arch" aria-hidden="true" />
        <h1 className="sw-h1">Sign in with a password</h1>
        <form action={passwordSignIn} className="auth-form">
          <input type="hidden" name="next" value={next} />
          <Input
            name="login"
            label="Username or email"
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            required
            defaultValue={sp.login ?? ""}
          />
          <Input
            name="password"
            type="password"
            label="Password"
            autoComplete="current-password"
            required
            error={error}
          />
          <Button type="submit" variant="primary" block>
            Sign in
          </Button>
        </form>
        <div className="auth-alt">
          <span>
            Forgot your password? <Link href={`/signin${q}`}>Get a sign-in link by email</Link>,
            then set a new one in your account.
          </span>
          <span>
            New here? <Link href={`/signup${q}`}>Create an account</Link>
          </span>
        </div>
      </Card>
    </div>
  );
}
