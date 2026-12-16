import type { Metadata } from "next";
import { redirect } from "next/navigation";
import {
  collaboratorJobIds,
  companyPipeline,
  NEXT_STAGE,
  STAGE_LABEL,
  STAGES,
} from "@samepath/employers";
import { skillLabel } from "@samepath/members";
import { db } from "@/lib/db";
import { requireMembership } from "@/lib/employer";
import { EmployerNav } from "../_components/EmployerNav";
import { ApplicantsView, type ApplicantRow } from "./ApplicantsView";
import "./applicants.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "All applicants", robots: { index: false } };

type Props = {
  searchParams: Promise<Record<string, string | undefined>>;
};

/**
 * Every applicant across every role, on one page. The whole list comes down once and all sorting
 * and filtering happens in the browser, so it answers on the next frame however many people there
 * are; only the rows on screen are drawn.
 */
export default async function ApplicantsPage({ searchParams }: Props) {
  const sp = await searchParams;
  const { userId, membership, manages } = await requireMembership(
    sp.company,
    "/employers/applicants",
  );
  if (membership.role === "finance" || membership.role === "planner")
    redirect(`/employers/needs?company=${membership.companyId}`);
  const companyId = membership.companyId;
  const seats = manages ? null : await collaboratorJobIds(db(), userId, companyId);
  const all = await companyPipeline(db(), companyId, userId, seats ? { jobIds: [...seats] } : {});

  const rows: ApplicantRow[] = all.rows.map((r) => {
    const c = r.candidate;
    return {
      key: `${r.job.id}:${c.userId}`,
      userId: c.userId,
      jobId: r.job.id,
      job: r.job.title,
      name: c.name,
      initials: c.initials,
      headline: c.hidden ? "" : c.headline,
      hidden: c.hidden,
      stage: r.stage,
      next: NEXT_STAGE[r.stage] ?? null,
      source: r.source,
      days: r.daysInStage,
      stale: r.stale,
      reply: r.awaitingReply,
      added: r.addedAt.getTime(),
      score: c.score,
      wanted: c.matched.length + c.missing.length,
      skills: c.matched.map((k) => ({ label: skillLabel(k), level: c.levels[k] ?? "stated" })),
      missing: c.missing.map(skillLabel),
      proven: c.proven.length,
      backed: c.matched.filter((k) => c.levels[k] === "backed").length,
    };
  });
  const notice =
    sp.done === "moved" && sp.to && Object.values(STAGE_LABEL).includes(sp.to)
      ? `Moved to ${sp.to}.`
      : undefined;

  return (
    <div className="sw-container control">
      <EmployerNav companyId={companyId} current="applicants" role={membership.role} />
      <header className="ap-head">
        <h1 className="sw-h1">All applicants</h1>
        <p className="sw-muted">
          Everyone across your roles in one place. Search, filter and sort as you type; pick anyone
          to see their skills and move them on.
        </p>
      </header>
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
      <ApplicantsView
        rows={rows}
        roles={all.roles.map((r) => ({ id: r.id, title: r.title }))}
        stages={STAGES.map((s) => ({ id: s, label: STAGE_LABEL[s] }))}
        companyId={companyId}
        manages={manages}
        query={sp}
      />
    </div>
  );
}
