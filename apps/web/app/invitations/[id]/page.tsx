import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { candidateThread, MESSAGE_MAX } from "@samepath/employers";
import { Button, Card } from "@samepath/ui";
import { Thread } from "@/app/_components/Thread";
import { db } from "@/lib/db";
import { requireUserId } from "@/lib/session";
import { interestedAction, notInterestedAction, sendReplyAction } from "../actions";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Invitation", robots: { index: false } };

type Props = {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ done?: string; error?: string }>;
};

const DONE: Record<string, string> = {
  interested: "They know you’re interested. You can message each other here.",
  sent: "Message sent.",
  declined: "Done. They’ve been told you’re not interested, and nothing else.",
};

export default async function InvitationPage({ params, searchParams }: Props) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const userId = await requireUserId(`/invitations/${id}`);
  const thread = await candidateThread(db(), userId, id);
  if (!thread) notFound();
  const open = thread.response === "interested";
  const ids = (
    <>
      <input type="hidden" name="inviteId" value={thread.id} />
      <input type="hidden" name="jobId" value={thread.jobId} />
    </>
  );

  return (
    <div className="sw-container invitation">
      <nav aria-label="Breadcrumb" className="crumbs sw-small">
        <Link href="/profile#invitations">Your invitations</Link>
        <span aria-hidden="true"> / </span>
        <span aria-current="page">{thread.company}</span>
      </nav>
      <header className="invitation-head">
        <p className="sw-label">Invitation</p>
        <h1 className="sw-h1">{thread.company} invited you to apply</h1>
        <p className="sw-muted">
          {thread.jobOpen ? (
            <Link href={`/jobs/${thread.jobId}`}>{thread.title}</Link>
          ) : (
            <span>{thread.title} (closed)</span>
          )}
          {" · "}
          {thread.invitedAt.toLocaleDateString("en-US", {
            month: "long",
            day: "numeric",
            timeZone: "UTC",
          })}
        </p>
      </header>
      {sp.done && DONE[sp.done] ? (
        <p className="notice" role="status">
          {DONE[sp.done]}
        </p>
      ) : null}
      {sp.error ? (
        <p className="sw-field-error" role="alert">
          {sp.error}
        </p>
      ) : null}

      {thread.note ? (
        <blockquote className="thread-note">
          <span className="sw-small sw-muted">Their note to you</span>
          {thread.note}
        </blockquote>
      ) : null}

      {open ? (
        <section aria-labelledby="conv-h" className="invitation-section">
          <h2 id="conv-h" className="sw-h2">
            Conversation
          </h2>
          <Thread messages={thread.messages} mineIsCandidate />
          {thread.jobOpen ? (
            <form action={sendReplyAction} className="thread-form" id="reply">
              {ids}
              <label htmlFor="reply-body" className="sw-field-label">
                Your message
              </label>
              <textarea
                id="reply-body"
                name="body"
                className="sw-input textarea"
                rows={4}
                maxLength={MESSAGE_MAX}
                required
              />
              <div className="thread-form-actions">
                <Button type="submit" variant="primary">
                  Send message
                </Button>
                <Link href={`/jobs/${thread.jobId}`} className="sw-btn sw-btn-secondary sw-btn-md">
                  See the role and apply
                </Link>
              </div>
              <p className="sw-small sw-muted">
                They see your name as it is on your profile and what you write here. Never your
                email address or salary floor. Applying still happens on their site.
              </p>
            </form>
          ) : (
            <p className="sw-muted">This role has closed, so the conversation is closed too.</p>
          )}
          <form action={notInterestedAction} className="invitation-end">
            {ids}
            <Button type="submit" variant="quiet" size="sm">
              End the conversation
            </Button>
            <span className="sw-small sw-muted">
              They’re told you’re not interested any more and can’t write again.
            </span>
          </form>
        </section>
      ) : !thread.jobOpen ? (
        <Card className="invitation-card">
          <p className="sw-body-strong">This role has closed.</p>
          <p className="sw-muted">
            Nothing to do here. <Link href="/jobs">Browse open roles</Link>.
          </p>
        </Card>
      ) : (
        <Card className="invitation-card" aria-labelledby="reply-h">
          <h2 id="reply-h" className="sw-h3">
            {thread.response === "not_interested"
              ? "Changed your mind?"
              : "What would you like to do?"}
          </h2>
          {thread.response === "not_interested" ? (
            <p className="sw-muted">You said you’re not interested. That’s all they were told.</p>
          ) : null}
          <form action={interestedAction} className="thread-form">
            {ids}
            <label htmlFor="first-body" className="sw-field-label">
              A message to go with it (optional)
            </label>
            <textarea
              id="first-body"
              name="body"
              className="sw-input textarea"
              rows={3}
              maxLength={MESSAGE_MAX}
              placeholder="Ask about the team, the pay, how they work…"
            />
            <div className="thread-form-actions">
              <Button type="submit" variant="primary">
                I’m interested
              </Button>
              <Link href={`/jobs/${thread.jobId}`} className="sw-btn sw-btn-secondary sw-btn-md">
                See the role and pay
              </Link>
            </div>
            <p className="sw-small sw-muted">
              Saying you’re interested opens a conversation here. They see your name and messages,
              never your email address or salary floor. You can end it whenever you like.
            </p>
          </form>
          {thread.response === "not_interested" ? null : (
            <form action={notInterestedAction} className="invitation-end">
              {ids}
              <Button type="submit" variant="quiet" size="sm">
                Not interested
              </Button>
              <span className="sw-small sw-muted">They’ll see your reply, nothing else.</span>
            </form>
          )}
        </Card>
      )}
    </div>
  );
}
