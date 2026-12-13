import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Link from "next/link";
import {
  candidateDetail,
  employerThread,
  listTemplates,
  MESSAGE_MAX,
  pipelineCounts,
  roleSummary,
  STAGE_LABEL,
  STAGES,
} from "@samepath/employers";
import { Button } from "@samepath/ui";
import { db } from "@/lib/db";
import { requireJobAccess } from "@/lib/employer";
import {
  addNoteAction,
  moveCandidateAction,
  removeFromPipelineAction,
  sendMessageAction,
  shortlistAction,
  voteAction,
} from "../../../../actions";
import {
  CandidateFacts,
  CandidateStatus,
  InviteForm,
  ScoreDial,
  SkillMatch,
} from "../../../../_components/CandidateCard";
import { RoleHeader } from "../../../../_components/RoleHeader";
import { Thumb } from "../../../../_components/Thumb";
import { Thread } from "@/app/_components/Thread";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Candidate", robots: { index: false } };

type Props = {
  params: Promise<{ id: string; userId: string }>;
  searchParams: Promise<{ company?: string; done?: string; to?: string; error?: string }>;
};

const DONE: Record<string, string> = {
  shortlisted: "Added to your shortlist.",
  noted: "Note saved. Your team can see it.",
  voted: "Vote saved.",
  sent: "Message sent.",
  invited: "Invite sent. You’ll hear if they reply.",
};

const when = (d: Date) =>
  d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

export default async function CandidatePage({ params, searchParams }: Props) {
  const [{ id, userId: candidateId }, sp] = await Promise.all([params, searchParams]);
  const { userId, membership, access } = await requireJobAccess(
    sp.company,
    id,
    `/employers/jobs/${id}/candidates/${candidateId}`,
  );
  const companyId = membership.companyId;
  const [role, detail, thread, counts, templates] = await Promise.all([
    roleSummary(db(), companyId, id),
    candidateDetail(db(), companyId, id, candidateId, userId),
    employerThread(db(), companyId, id, candidateId),
    pipelineCounts(db(), companyId),
    listTemplates(db(), companyId),
  ]);
  if (!role || !detail) notFound();
  const c = detail.candidate;
  const manages = access === "manage";
  const live = role.status === "live";
  const mine = detail.votes.find((v) => v.mine)?.vote ?? null;
  const ups = detail.votes.filter((v) => v.vote === "up");
  const downs = detail.votes.filter((v) => v.vote === "down");
  const notice =
    sp.done === "moved"
      ? `Moved to ${sp.to && Object.values(STAGE_LABEL).includes(sp.to) ? sp.to : "a new stage"}.`
      : sp.done
        ? DONE[sp.done]
        : undefined;
  const hidden = (
    <>
      <input type="hidden" name="companyId" value={companyId} />
      <input type="hidden" name="jobId" value={id} />
      <input type="hidden" name="userId" value={c.userId} />
      <input type="hidden" name="from" value="candidate" />
    </>
  );

  return (
    <div className="sw-container control">
      <RoleHeader
        role={role}
        company={{ id: companyId, name: membership.name }}
        tab="pipeline"
        access={access}
        pipelineCount={counts.get(id)?.active ?? 0}
        crumb={c.name}
      />
      {notice ? (
        <p className="notice" role="status">
          {notice}
        </p>
      ) : null}
      {sp.error ? (
        <p className="sw-field-error" role="alert">
          {sp.error}
        </p>
      ) : null}

      <div className="control-cols">
        <div className="control-main cand-page">
          <section className="cand cand-profile" aria-labelledby="who-h">
            <div className="cand-head">
              <span className="cand-avatar" aria-hidden="true">
                {c.initials || "?"}
              </span>
              <div className="cand-who">
                <h2 id="who-h" className="cand-name cand-name-lg">
                  {c.name} <CandidateStatus c={c} />
                </h2>
                {c.hidden ? null : (
                  <p className="cand-headline">{c.headline || "No headline yet"}</p>
                )}
              </div>
              {c.hidden ? null : <ScoreDial score={c.score} />}
            </div>
            {c.hidden ? (
              <p className="sw-muted">
                They’ve turned “open to work” off, so their profile is private again. Your team’s
                notes stay here.
              </p>
            ) : (
              <>
                <SkillMatch c={c} />
                <CandidateFacts c={c} />
                {c.recent.length ? (
                  <ul className="cand-recent" aria-label={`Recent milestones for ${c.name}`}>
                    {c.recent.map((b, i) => (
                      <li key={`${b.title}-${String(i)}`}>
                        <strong>{b.title}</strong>
                        {b.org ? ` · ${b.org}` : ""}
                      </li>
                    ))}
                  </ul>
                ) : null}
                <p className="sw-small sw-muted">
                  {c.handle ? (
                    <>
                      <Link href={`/p/${c.handle}`}>See their public card</Link>
                      {" · "}
                    </>
                  ) : null}
                  You see skills, work and proof. Never a photo, email address or pay expectations.
                </p>
              </>
            )}
          </section>

          <section id="conversation" aria-labelledby="conv-h" className="cand-section">
            <h2 id="conv-h" className="sw-h2">
              Conversation
            </h2>
            {thread ? (
              <>
                {thread.contactEmail ? (
                  <p className="contact-shared">
                    <span className="sw-small sw-muted">They shared their email with you: </span>
                    <a href={`mailto:${thread.contactEmail}`}>{thread.contactEmail}</a>
                  </p>
                ) : null}
                <p className="sw-small sw-muted">
                  Invited {when(thread.invitedAt)}
                  {thread.viewedAt && !thread.response ? ` · Opened ${when(thread.viewedAt)}` : ""}
                  {thread.response === "interested"
                    ? " · They said they’re interested"
                    : thread.response === "not_interested"
                      ? " · They said they’re not interested"
                      : " · No reply yet"}
                </p>
                {thread.note ? (
                  <blockquote className="thread-note">
                    <span className="sw-small sw-muted">Your invite note</span>
                    {thread.note}
                  </blockquote>
                ) : null}
                <Thread messages={thread.messages} mineIsCandidate={false} />
                {thread.response === "interested" ? (
                  manages ? (
                    <form action={sendMessageAction} className="thread-form">
                      {hidden}
                      <label htmlFor="msg-body" className="sw-field-label">
                        Write to {c.name.split(" ")[0]}
                      </label>
                      <textarea
                        id="msg-body"
                        name="body"
                        className="sw-input textarea"
                        rows={4}
                        maxLength={MESSAGE_MAX}
                        required
                      />
                      <p className="sw-small sw-muted">
                        They get it on samepath and by email. Their address stays private unless
                        they apply.
                      </p>
                      <div>
                        <Button type="submit" variant="primary" size="sm">
                          Send message
                        </Button>
                      </div>
                    </form>
                  ) : (
                    <p className="sw-small sw-muted">A recruiter on your team replies here.</p>
                  )
                ) : thread.response === "not_interested" ? (
                  <p className="sw-muted">
                    The conversation is closed. They can reopen it if they change their mind.
                  </p>
                ) : (
                  <p className="sw-muted">
                    You can write once they reply that they’re interested. Until then your invite
                    note is the only message, so nobody gets chased.
                  </p>
                )}
              </>
            ) : c.hidden ? (
              <p className="sw-muted">They weren’t invited to this role.</p>
            ) : manages && live ? (
              <>
                <p className="sw-muted">
                  Not invited yet. An invite is one short note. If they reply that they’re
                  interested, the conversation opens here.
                </p>
                <InviteForm
                  c={c}
                  companyId={companyId}
                  jobId={id}
                  from="candidate"
                  templates={templates}
                />
              </>
            ) : (
              <p className="sw-muted">Not invited yet.</p>
            )}
          </section>
        </div>

        <aside className="control-aside" aria-label="Your team’s view">
          <section className="side-panel" aria-labelledby="stage-h">
            <h2 id="stage-h" className="side-title">
              Stage
            </h2>
            {detail.stage ? (
              manages ? (
                <>
                  <form action={moveCandidateAction} className="pipe-move">
                    {hidden}
                    <label className="sw-visually-hidden" htmlFor="stage-select">
                      Move {c.name} to
                    </label>
                    <select
                      id="stage-select"
                      name="stage"
                      className="sw-input pipe-move-select"
                      defaultValue={detail.stage}
                    >
                      {STAGES.map((s) => (
                        <option key={s} value={s}>
                          {STAGE_LABEL[s]}
                        </option>
                      ))}
                    </select>
                    <Button type="submit" variant="secondary" size="sm">
                      Move
                    </Button>
                  </form>
                  <form action={removeFromPipelineAction}>
                    {hidden}
                    <Button type="submit" variant="quiet" size="sm">
                      Remove from pipeline
                    </Button>
                  </form>
                </>
              ) : (
                <p className="stage-now">{STAGE_LABEL[detail.stage]}</p>
              )
            ) : manages && !c.hidden ? (
              <>
                <p className="sw-small sw-muted">Not in your pipeline yet.</p>
                <form action={shortlistAction}>
                  {hidden}
                  <Button type="submit" variant="secondary" size="sm">
                    Shortlist {c.name}
                  </Button>
                </form>
              </>
            ) : (
              <p className="sw-small sw-muted">Not in the pipeline.</p>
            )}
          </section>

          <section id="feedback" className="side-panel" aria-labelledby="fb-h">
            <h2 id="fb-h" className="side-title">
              Team feedback
            </h2>
            {detail.stage ? (
              <>
                <form action={voteAction} className="votes">
                  {hidden}
                  <button
                    type="submit"
                    name="vote"
                    value="up"
                    className="vote"
                    aria-pressed={mine === "up"}
                  >
                    <Thumb dir="up" /> Yes <span className="sw-numeric">{ups.length}</span>
                  </button>
                  <button
                    type="submit"
                    name="vote"
                    value="down"
                    className="vote"
                    aria-pressed={mine === "down"}
                  >
                    <Thumb dir="down" /> No <span className="sw-numeric">{downs.length}</span>
                  </button>
                </form>
                {detail.votes.length ? (
                  <p className="sw-small sw-muted">
                    {ups.length
                      ? `Yes: ${ups.map((v) => (v.mine ? "you" : v.name)).join(", ")}`
                      : ""}
                    {ups.length && downs.length ? " · " : ""}
                    {downs.length
                      ? `No: ${downs.map((v) => (v.mine ? "you" : v.name)).join(", ")}`
                      : ""}
                  </p>
                ) : (
                  <p className="sw-small sw-muted">No votes yet. Would you move them forward?</p>
                )}
                {detail.notes.length ? (
                  <ul className="notes">
                    {detail.notes.map((n) => (
                      <li key={n.id}>
                        <p className="note-meta sw-small">
                          <strong>{n.mine ? "You" : n.author}</strong>{" "}
                          <span className="sw-muted">{when(n.at)}</span>
                        </p>
                        <p className="note-body">{n.body}</p>
                      </li>
                    ))}
                  </ul>
                ) : null}
                <form action={addNoteAction} className="note-form">
                  {hidden}
                  <label htmlFor="note-body" className="sw-field-label">
                    Add a note for your team
                  </label>
                  <textarea
                    id="note-body"
                    name="body"
                    className="sw-input textarea"
                    rows={3}
                    maxLength={2000}
                    required
                  />
                  <div>
                    <Button type="submit" variant="secondary" size="sm">
                      Save note
                    </Button>
                  </div>
                </form>
                <p className="sw-small sw-muted">
                  Private to your team. The candidate never sees it.
                </p>
              </>
            ) : (
              <p className="sw-small sw-muted">Votes and notes open once they’re shortlisted.</p>
            )}
          </section>
        </aside>
      </div>
    </div>
  );
}
