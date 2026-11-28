import type { Metadata } from "next";
import { notFound } from "next/navigation";
import {
  BLOCK_TYPE_LABEL,
  getVerificationRequest,
  RELATIONSHIP_ASKED_AS,
  type BlockType,
} from "@samepath/members";
import { Button, Card } from "@samepath/ui";
import { db } from "@/lib/db";
import { answerAction } from "./actions";

export const dynamic = "force-dynamic";

// The token is in the URL: keep it out of search engines and out of Referer headers.
export const metadata: Metadata = {
  title: "Confirm a samepath profile",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

type Props = { params: Promise<{ token: string }> };

export default async function VerifyPage({ params }: Props) {
  const { token } = await params;
  const req = await getVerificationRequest(db(), token);
  if (!req) notFound();
  const name = req.ownerName;
  const what = req.block.org ? `${req.block.title} at ${req.block.org}` : req.block.title;
  const isVouch = req.kind === "vouch";

  return (
    <div className="sw-container verify-page">
      <Card className="verify-card">
        {req.status === "open" ? (
          <>
            <h1 className="sw-h1">
              {isVouch ? `Vouch for ${name}?` : `Confirm your ${req.domain ?? ""} address`}
            </h1>
            <p>
              {isVouch
                ? `${name} listed you as ${RELATIONSHIP_ASKED_AS[req.relationship ?? "other"]} for this part of their profile. Here’s what they wrote.`
                : `${name} added this to their samepath profile and asked us to check it with your ${req.domain ?? ""} address.`}
            </p>
            <section className="verify-block" aria-label="What they wrote">
              <p className="verify-kind">{BLOCK_TYPE_LABEL[req.block.type as BlockType]}</p>
              <h2 className="sw-h3">{what}</h2>
              {req.block.outcomes.length ? (
                <ul>
                  {req.block.outcomes.map((o) => (
                    <li key={o}>{o}</li>
                  ))}
                </ul>
              ) : null}
            </section>
            <p className="sw-muted sw-small">
              {isVouch
                ? "Confirming adds “vouched for” to this part of their profile, with how you know them. Your name and email are never shown, and you don’t need an account."
                : "Confirming adds a “verified with a work email” mark to this part of their profile. Only the domain is shown, never your address."}
            </p>
            <form action={answerAction} className="verify-actions">
              <input type="hidden" name="token" value={token} />
              <Button type="submit" name="answer" value="confirm" variant="primary">
                {isVouch ? "I vouch for this work" : "Yes, this is my work address"}
              </Button>
              <Button type="submit" name="answer" value="decline" variant="quiet">
                {isVouch ? "I can’t vouch for this" : "This wasn’t me"}
              </Button>
            </form>
          </>
        ) : req.status === "confirmed" ? (
          <>
            <h1 className="sw-h1">Thank you</h1>
            <p>
              {isVouch
                ? `${name}’s profile now shows that someone vouched for “${what}”. That means a lot to someone looking for work.`
                : `“${what}” on ${name}’s profile is now verified with ${req.domain ?? "your work"} email.`}
            </p>
          </>
        ) : req.status === "declined" ? (
          <>
            <h1 className="sw-h1">Declined</h1>
            <p>Nothing was added to {name}’s profile. Thanks for being honest.</p>
          </>
        ) : (
          <>
            <h1 className="sw-h1">This link has expired</h1>
            <p>Links work for a limited time. {name} can send a new one from their profile.</p>
          </>
        )}
      </Card>
    </div>
  );
}
