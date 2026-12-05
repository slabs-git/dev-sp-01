import type { Metadata } from "next";
import Link from "next/link";
import { getTeamInvite } from "@samepath/employers";
import { Button, Card } from "@samepath/ui";
import { db } from "@/lib/db";
import { currentUser } from "@/lib/session";
import { acceptTeamInviteAction } from "./actions";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Join a hiring team", robots: { index: false } };

type Props = { params: Promise<{ token: string }>; searchParams: Promise<{ error?: string }> };

export default async function JoinTeamPage({ params, searchParams }: Props) {
  const [{ token }, sp] = await Promise.all([params, searchParams]);
  const [invite, user] = await Promise.all([getTeamInvite(db(), token), currentUser()]);
  const next = `/employers/join/${token}`;

  if (!invite || invite.state === "expired") {
    return (
      <div className="sw-container verify-page">
        <Card className="verify-card join-card">
          <h1 className="sw-h2">This invitation {invite ? "has expired" : "isn’t valid"}</h1>
          <p className="sw-muted">
            Ask whoever invited you to send a new one. Invitations work for two weeks and each link
            is for one person.
          </p>
        </Card>
      </div>
    );
  }
  const manager = invite.role === "hiring_manager";
  const sameEmail = user?.email.toLowerCase() === invite.email;

  return (
    <div className="sw-container verify-page">
      <Card className="verify-card join-card">
        <p className="sw-label">Hiring team invitation</p>
        <h1 className="sw-h2">Join {invite.companyName} on samepath</h1>
        <p>
          {invite.inviterName ?? `Someone at ${invite.companyName}`} invited{" "}
          <strong>{invite.email}</strong>{" "}
          {manager ? "to review candidates for:" : "to help run hiring, with access to every role."}
        </p>
        {manager ? (
          <ul className="join-roles">
            {invite.jobs.map((j) => (
              <li key={j.id}>{j.title}</li>
            ))}
          </ul>
        ) : null}
        {manager ? (
          <p className="sw-small sw-muted">
            You’ll see the shortlist for {invite.jobs.length === 1 ? "that role" : "those roles"},
            and can leave a thumbs up or down and notes for the team.
          </p>
        ) : null}
        {sp.error ? (
          <p className="sw-field-error" role="alert">
            {sp.error}
          </p>
        ) : null}

        {invite.state === "accepted" ? (
          <>
            <p className="notice" role="status">
              This invitation has already been accepted.
            </p>
            <div>
              <Link
                href={`/employers/dashboard?company=${invite.companyId}`}
                className="sw-btn sw-btn-primary sw-btn-md"
              >
                Go to the dashboard
              </Link>
            </div>
          </>
        ) : !user ? (
          <>
            <div>
              <Link
                href={`/signin?next=${encodeURIComponent(next)}`}
                className="sw-btn sw-btn-primary sw-btn-md"
              >
                Sign in to accept
              </Link>
            </div>
            <p className="sw-small sw-muted">
              Use {invite.email}. We’ll email you a sign-in link; there’s no password.
            </p>
          </>
        ) : sameEmail ? (
          <form action={acceptTeamInviteAction}>
            <input type="hidden" name="token" value={token} />
            <Button type="submit" variant="primary">
              Accept and join
            </Button>
          </form>
        ) : (
          <p className="sw-field-error" role="alert">
            You’re signed in as {user.email}, but this invitation is for {invite.email}. Sign out,
            then sign in with that address to accept.
          </p>
        )}
      </Card>
    </div>
  );
}
