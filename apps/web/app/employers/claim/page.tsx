import type { Metadata } from "next";
import { Button, Card, Input } from "@samepath/ui";
import { emailDomain, membershipsFor, PERSONAL_DOMAINS } from "@samepath/employers";
import { getCompany } from "@samepath/search";
import Link from "next/link";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { currentUser } from "@/lib/session";
import { claimAction } from "./actions";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Claim your company", robots: { index: false } };

const ERRORS: Record<string, string> = {
  personal_email:
    "Sign in with your work email. Personal addresses like Gmail can’t verify a company.",
  unverified: "Sign in again with the email link to verify your address first.",
  name_required: "Add your company’s name to create its page.",
};

export default async function ClaimPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const user = await currentUser();
  if (!user) redirect("/signin?next=/employers/claim");
  const { error } = await searchParams;
  const memberships = await membershipsFor(db(), user.id);
  const domain = emailDomain(user.email);
  const personal = PERSONAL_DOMAINS.has(domain);
  // Exact-domain lookup only: subdomains of a listed company are matched when claiming.
  const existing = personal ? null : await getCompany(db(), domain);

  return (
    <div className="sw-container auth-page">
      <Card className="auth-card">
        <div className="auth-arch" aria-hidden="true" />
        <h1 className="sw-h1">Claim your company</h1>
        {memberships.length ? (
          <p>
            You already manage {memberships.map((m) => m.name).join(", ")}.{" "}
            <Link href="/employers/dashboard">Go to your dashboard</Link>
          </p>
        ) : null}
        {error && ERRORS[error] ? (
          <p className="sw-field-error" role="alert">
            {ERRORS[error]}
          </p>
        ) : null}
        {personal ? (
          <p>
            You’re signed in as <strong>{user.email}</strong>. To claim a company,{" "}
            <Link href="/account">sign out</Link> and sign in again with your work email.
          </p>
        ) : (
          <form action={claimAction} className="auth-form">
            <p>
              You’re signed in as <strong>{user.email}</strong>, so you can manage{" "}
              {existing ? <strong>{existing.name}</strong> : <span>the company at {domain}</span>}.
              Your email address is the verification: nobody outside {domain} can claim it.
            </p>
            {existing ? null : (
              <Input
                name="companyName"
                label="Company name"
                required
                maxLength={120}
                hint={`We don’t list ${domain} yet. We’ll create its page.`}
              />
            )}
            <Button type="submit" variant="primary" block>
              {existing ? `Claim ${existing.name}` : "Create and claim"}
            </Button>
          </form>
        )}
      </Card>
    </div>
  );
}
