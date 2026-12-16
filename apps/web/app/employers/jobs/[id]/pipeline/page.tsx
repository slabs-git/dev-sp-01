import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Link from "next/link";
import {
  CORE_STAGES,
  jobPipeline,
  roleSkillSettings,
  roleSummary,
  STAGE_HINT,
  STAGE_LABEL,
  STALE_DAYS,
} from "@samepath/employers";
import { db } from "@/lib/db";
import { requireJobAccess } from "@/lib/employer";
import { needForRole } from "@samepath/planning";
import { RoleHeader } from "../../../_components/RoleHeader";
import { PipelineDrag } from "../../../_components/PipelineDrag";
import { PipeCard, quietName } from "../../../_components/Ats";
import { RoleSkills } from "../../../_components/RoleSkills";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Applicants", robots: { index: false } };

type Props = {
  params: Promise<{ id: string }>;
  searchParams: Promise<{
    company?: string;
    done?: string;
    to?: string;
    error?: string;
    editSkills?: string;
  }>;
};

export default async function PipelinePage({ params, searchParams }: Props) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const { userId, membership, access } = await requireJobAccess(
    sp.company,
    id,
    `/employers/jobs/${id}/pipeline`,
  );
  const [role, columns, skills] = await Promise.all([
    roleSummary(db(), membership.companyId, id),
    jobPipeline(db(), membership.companyId, id, userId),
    roleSkillSettings(db(), membership.companyId, id),
  ]);
  if (!role || !columns || !skills) notFound();
  const q = `?company=${membership.companyId}`;
  const total = columns.reduce((n, c) => n + c.cards.length, 0);
  const active = columns
    .filter((c) => c.stage !== "hired" && c.stage !== "passed")
    .reduce((n, c) => n + c.cards.length, 0);
  const cards = columns.flatMap((c) => c.cards);
  const stale = cards.filter((c) => c.stale).length;
  const open = cards.filter(
    (c) => c.stage !== "passed" && c.stage !== "hired" && !c.candidate.hidden,
  );
  const everySkill = open.filter(
    (c) => c.candidate.matched.length > 0 && !c.candidate.missing.length,
  ).length;
  const oneAway =
    skills.wanted.length >= 2 ? open.filter((c) => c.candidate.missing.length === 1).length : 0;
  // The five hiring stages always show; sourcing stages only when someone is in them.
  const shown = columns.filter(
    (c) =>
      (CORE_STAGES as readonly string[]).includes(c.stage) ||
      (c.stage !== "passed" && c.cards.length),
  );
  const passed = columns.find((c) => c.stage === "passed")?.cards ?? [];
  const notice =
    sp.done === "moved"
      ? `Moved to ${sp.to && Object.values(STAGE_LABEL).includes(sp.to) ? sp.to : "a new stage"}.`
      : sp.done === "removed"
        ? "Removed from this role."
        : sp.done === "skills"
          ? "Must-have skills saved. Everyone’s fit is counted on them now."
          : sp.done === "skillsfirst"
            ? "Skills-first is on. Names and past employers wait on each candidate’s page."
            : sp.done === "namesfirst"
              ? "Skills-first is off. Cards show names again."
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

      <RoleSkills
        settings={skills}
        jobId={id}
        companyId={membership.companyId}
        manages={access === "manage"}
        open={sp.editSkills === "1"}
        counts={total ? { everySkill, oneAway } : null}
      />

      {total ? (
        <>
          <p className="sw-small sw-muted pipe-summary">
            {active} in play
            {stale
              ? ` · ${String(stale)} waiting more than ${String(STALE_DAYS)} days in one stage`
              : ""}
            {access === "manage" ? ". Drag a card, or use its buttons, to move someone on." : "."}
          </p>
          <PipelineDrag>
            <div className="pipe">
              {shown.map((col) => (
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
                          skillsFirst={skills.skillsFirst}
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
          {passed.length ? (
            <details className="pipe-passed">
              <summary>
                Passed <span className="sw-numeric">{passed.length}</span>
              </summary>
              <ul className="pipe-passed-list">
                {passed.map((card) => (
                  <li key={card.candidate.userId}>
                    <Link href={`/employers/jobs/${id}/candidates/${card.candidate.userId}${q}`}>
                      {skills.skillsFirst && !card.candidate.hidden
                        ? quietName(card.candidate.userId)
                        : card.candidate.name}
                    </Link>
                    {card.candidate.hidden ||
                    skills.skillsFirst ||
                    !card.candidate.headline ? null : (
                      <span className="sw-small sw-muted"> · {card.candidate.headline}</span>
                    )}
                    {card.passReason ? (
                      <span className="sw-small sw-muted"> · {card.passReason}</span>
                    ) : null}
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
          {access === "manage" ? (
            <p className="pipe-export sw-small sw-muted">
              <a href={`/employers/jobs/${id}/pipeline/export${q}`} download>
                Download as CSV
              </a>{" "}
              for your hiring system. Emails are included only for people who chose to share them.
            </p>
          ) : null}
        </>
      ) : (
        <div className="empty-panel">
          <p className="sw-body-strong">No applicants yet.</p>
          <p className="sw-muted">
            {role.status === "live"
              ? "When someone applies with their samepath profile, they show up here under New."
              : role.status === "in_review"
                ? "We review new roles within one business day. Applicants show up here once it’s live."
                : "This role isn’t live, so nobody can apply."}
          </p>
          {role.status === "live" ? (
            <div>
              <Link href={`/jobs/${id}`} className="sw-btn sw-btn-secondary sw-btn-md">
                See the job post
              </Link>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}
