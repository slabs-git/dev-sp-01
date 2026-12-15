import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Link from "next/link";
import { jobPipeline, roleSummary, STAGE_HINT, STAGE_LABEL, STALE_DAYS } from "@samepath/employers";
import { db } from "@/lib/db";
import { requireJobAccess } from "@/lib/employer";
import { needForRole } from "@samepath/planning";
import { RoleHeader } from "../../../_components/RoleHeader";
import { PipelineDrag } from "../../../_components/PipelineDrag";
import { Funnel, PipeCard } from "../../../_components/Ats";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Pipeline", robots: { index: false } };

type Props = {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ company?: string; done?: string; to?: string; error?: string }>;
};

export default async function PipelinePage({ params, searchParams }: Props) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const { userId, membership, access } = await requireJobAccess(
    sp.company,
    id,
    `/employers/jobs/${id}/pipeline`,
  );
  const [role, columns] = await Promise.all([
    roleSummary(db(), membership.companyId, id),
    jobPipeline(db(), membership.companyId, id, userId),
  ]);
  if (!role || !columns) notFound();
  const q = `?company=${membership.companyId}`;
  const total = columns.reduce((n, c) => n + c.cards.length, 0);
  const active = columns
    .filter((c) => c.stage !== "hired" && c.stage !== "passed")
    .reduce((n, c) => n + c.cards.length, 0);
  const cards = columns.flatMap((c) => c.cards);
  const waiting = cards.filter((c) => c.awaitingReply).length;
  const stale = cards.filter((c) => c.stale).length;
  const counts = Object.fromEntries(columns.map((c) => [c.stage, c.cards.length])) as Record<
    (typeof columns)[number]["stage"],
    number
  >;
  const notice =
    sp.done === "moved"
      ? `Moved to ${sp.to && Object.values(STAGE_LABEL).includes(sp.to) ? sp.to : "a new stage"}.`
      : sp.done === "removed"
        ? "Removed from the pipeline."
        : undefined;

  return (
    <div className="sw-container control">
      <RoleHeader
        role={role}
        company={{ id: membership.companyId, name: membership.name }}
        tab="pipeline"
        access={access}
        need={await needForRole(db(), membership.companyId, id)}
        pipelineCount={active}
        memberRole={membership.role}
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

      {total ? (
        <>
          {access === "manage" ? (
            <p className="pipe-export sw-small">
              <a href={`/employers/jobs/${id}/pipeline/export${q}`} download>
                Download as CSV
              </a>{" "}
              <span className="sw-muted">
                for your hiring system. Emails are included only for people who chose to share them.
              </span>
            </p>
          ) : null}
          <Funnel counts={counts} />
          <p className="sw-small sw-muted pipe-summary">
            {active} in play
            {waiting
              ? ` · ${String(waiting)} ${waiting === 1 ? "is" : "are"} waiting on a reply from you`
              : ""}
            {stale
              ? ` · ${String(stale)} ${stale === 1 ? "has" : "have"} waited more than ${String(STALE_DAYS)} days in one stage`
              : ""}
            . Only your team sees this page. Candidates never see their stage, notes or votes.
          </p>
          {access === "manage" ? (
            <p className="sw-small sw-muted pipe-hint">
              Drag a card to another column to move it, or use the menu on the card.
            </p>
          ) : null}
          <PipelineDrag>
            <div className="pipe">
              {columns.map((col) => (
                <section
                  key={col.stage}
                  className="pipe-col"
                  data-stage={col.stage}
                  aria-labelledby={`stage-${col.stage}`}
                >
                  <h2 id={`stage-${col.stage}`} className="pipe-col-title">
                    {col.label} <span className="sw-numeric">{col.cards.length}</span>
                  </h2>
                  <p className="pipe-col-hint">{STAGE_HINT[col.stage]}</p>
                  {col.cards.length ? (
                    <ul className="pipe-cards">
                      {col.cards.map((card) => (
                        <PipeCard
                          key={card.candidate.userId}
                          card={card}
                          jobId={id}
                          companyId={membership.companyId}
                          manages={access === "manage"}
                          from="pipeline"
                        />
                      ))}
                    </ul>
                  ) : (
                    <p className="pipe-empty">Nobody here yet</p>
                  )}
                </section>
              ))}
            </div>
          </PipelineDrag>
        </>
      ) : (
        <div className="empty-panel">
          <p className="sw-body-strong">Nobody in the pipeline yet.</p>
          <p className="sw-muted">
            {access === "manage"
              ? "People who apply on samepath land here, and so does anyone you shortlist from the matches or invite. Move them along as your process does, and ask your team what they think."
              : "When a recruiter shortlists someone for this role they’ll show up here for your thumbs up or down."}
          </p>
          <div>
            <Link
              href={`/employers/jobs/${id}${q}#candidates`}
              className="sw-btn sw-btn-secondary sw-btn-md"
            >
              See the matches
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
