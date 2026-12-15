import type { Metadata } from "next";
import { MIN_PASSWORD } from "@samepath/members";
import { Button, Card, Input } from "@samepath/ui";
import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { safeRedirect } from "@/lib/safe-redirect";
import { passwordSignUp } from "../signin/actions";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Create an account", robots: { index: false } };

type Field = "username" | "email" | "password" | "form";
const ERRORS: Record<string, [Field, string]> = {
  username: [
    "username",
    "Use 3 to 30 letters, numbers, dots, dashes or underscores, starting with a letter or number.",
  ],
  username_taken: ["username", "That username is taken. Try another."],
  email: ["email", "Enter an email address, like you@example.com."],
  email_taken: [
    "email",
    "That email already has an account. Sign in instead, then add a password in your account.",
  ],
  short: ["password", `Use at least ${MIN_PASSWORD} characters. A few words together work well.`],
  long: ["password", "That’s longer than we accept. Use 200 characters or fewer."],
  common: ["password", "That password is too easy to guess. Try a few words together."],
  same: ["password", "Pick a password that isn’t your username or email."],
  throttled: ["form", "Lots of new accounts from here just now. Try again in a while."],
};

type Props = {
  searchParams: Promise<{ next?: string; error?: string; username?: string; email?: string }>;
};

export default async function SignUpPage({ searchParams }: Props) {
  const sp = await searchParams;
  const next = safeRedirect(sp.next);
  if ((await auth())?.user) redirect(next);
  const [field, message] = (sp.error && ERRORS[sp.error]) || [null, null];
  const err = (f: Field) => (field === f ? message! : undefined);
  const q = next === "/account" ? "" : `?next=${encodeURIComponent(next)}`;
  return (
    <div className="sw-container auth-page">
      <Card className="auth-card">
        <div className="auth-arch" aria-hidden="true" />
        <h1 className="sw-h1">Create an account</h1>
        <p className="sw-muted">
          Pick a username and password. We’ll email you once to confirm your address.
        </p>
        {field === "form" ? (
          <p className="sw-field-error" role="alert">
            {message}
          </p>
        ) : null}
        <form action={passwordSignUp} className="auth-form">
          <input type="hidden" name="next" value={next} />
          <Input
            name="username"
            label="Username"
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            required
            minLength={3}
            maxLength={30}
            defaultValue={sp.username ?? ""}
            error={err("username")}
          />
          <Input
            name="email"
            type="email"
            label="Email"
            autoComplete="email"
            required
            defaultValue={sp.email ?? ""}
            error={err("email")}
          />
          <Input
            name="password"
            type="password"
            label="Password"
            autoComplete="new-password"
            required
            minLength={MIN_PASSWORD}
            hint={`At least ${MIN_PASSWORD} characters.`}
            error={err("password")}
          />
          <Button type="submit" variant="primary" block>
            Create account
          </Button>
        </form>
        <div className="auth-alt">
          <span>
            Already have an account? <Link href={`/signin${q}`}>Sign in</Link>
          </span>
        </div>
      </Card>
    </div>
  );
}
