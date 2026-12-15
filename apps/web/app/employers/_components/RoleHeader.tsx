import type { JobAccess, RoleSummary } from "@samepath/employers";
import { Badge, type BadgeTone } from "@samepath/ui";
import Link from "next/link";
import type { ReactNode } from "react";
import { EmployerNav } from "./EmployerNav";

export const ROLE_STATUS: Record<RoleSummary["status"], { label: string; tone: BadgeTone }> = {
  live: { label: "Live", tone: "fern" },
  in_review: { label: "In review", tone: "ochre" },
  rejected: { label: "Not approved", tone: "berry" },
  closed: { label: "Closed", tone: "neutral" },
  removed: { label: "Removed", tone: "neutral" },
};

/**
 * The top of every page about one role: where you are, what the role is, and the two views of it.
 * "Matches" is who you could reach; "Pipeline" is who you're already working with.
 */
export function RoleHeader({
  role,
  company,
  tab,
  access,
  pipelineCount,
  crumb,
  need,
  memberRole,
  children,
}: {
  /** The viewer's role in the company, for the workspace sidebar. */
  memberRole?: "owner" | "recruiter" | "hiring_manager" | "finance" | "planner";
  role: RoleSummary;
  company: { id: string; name: string };
  tab: "matches" | "pipeline";
  access: JobAccess;
  /** People still in play, shown on the Pipeline tab. */
  pipelineCount: number;
  /** A last breadcrumb, for a page below a tab (a candidate). */
  crumb?: string;
  /** The staffing need this role was opened for. */
  need?: { id: string; title: string } | null;
  children?: ReactNode;
}) {
  const q = `?company=${company.id}`;
  const base = `/employers/jobs/${role.id}`;
  const tabs = [
    { id: "matches", label: "Matches and stats", href: `${base}${q}`, count: null },
    { id: "pipeline", label: "Pipeline", href: `${base}/pipeline${q}`, count: pipelineCount },
  ] as const;
  return (
    <>
      <EmployerNav companyId={company.id} current={null} role={memberRole} />
      <nav aria-label="Breadcrumb" className="crumbs sw-small">
        <Link href={`/employers/dashboard${q}`}>{company.name}</Link>
        <span aria-hidden="true"> / </span>
        {crumb ? (
          <>
            <Link href={`${base}/pipeline${q}`}>{role.title}</Link>
            <span aria-hidden="true"> / </span>
            <span aria-current="page">{crumb}</span>
          </>
        ) : (
          <span aria-current="page">{role.title}</span>
        )}
      </nav>

      <header className="control-head">
        <div>
          <h1 className="sw-h1">{role.title}</h1>
          <p className="sw-muted control-meta">
            <Badge tone={ROLE_STATUS[role.status].tone}>{ROLE_STATUS[role.status].label}</Badge>
            {role.location ? <span>{role.location}</span> : null}
            <span>
              {role.source === "direct" ? "Direct post" : "Imported from your hiring system"}
            </span>
            {role.daysLive !== null ? (
              <span className="sw-numeric">
                {role.daysLive === 0
                  ? "Live since today"
                  : `Live ${String(role.daysLive)} ${role.daysLive === 1 ? "day" : "days"}`}
              </span>
            ) : null}
            {access === "review" ? <span>You’re reviewing this role</span> : null}
            {need ? (
              <span>
                For the need <Link href={`/employers/needs/${need.id}${q}`}>{need.title}</Link>
              </span>
            ) : null}
          </p>
        </div>
        {children}
      </header>

      <nav className="tabs role-tabs" aria-label="Views of this role">
        {tabs.map((t) => (
          <Link
            key={t.id}
            href={t.href}
            className={t.id === tab ? "tab is-active" : "tab"}
            aria-current={t.id === tab && !crumb ? "page" : undefined}
          >
            {t.label}
            {t.count !== null ? <span className="tab-count sw-numeric">{t.count}</span> : null}
          </Link>
        ))}
      </nav>
    </>
  );
}
