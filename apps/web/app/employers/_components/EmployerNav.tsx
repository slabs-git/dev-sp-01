import Link from "next/link";

type Role = "owner" | "recruiter" | "hiring_manager" | "finance" | "planner";

/**
 * Every page the employer workspace has. Only the core (Roles, Find people, Settings) is in the bar; the rest is
 * kept but reached from inside those pages, so the bar stays two links and one button while the
 * hiring flow is pared down to post, review, hire.
 */
export type EmployerSection =
  | "roles"
  | "applicants"
  | "pipeline"
  | "candidates"
  | "outreach"
  | "needs"
  | "forecasts"
  | "budget"
  | "analytics"
  | "teams"
  | "team"
  | "company"
  | "billing";

const SETTINGS: readonly EmployerSection[] = ["team", "company", "billing"];

export function EmployerNav({
  companyId,
  current,
  role = "recruiter",
}: {
  companyId: string;
  current: EmployerSection | null;
  /** Shows only what this teammate can use. */
  role?: Role | undefined;
}) {
  const q = `?company=${companyId}`;
  const planning = role === "finance" || role === "planner";
  const canPost = role === "owner" || role === "recruiter";
  const links = [
    planning
      ? { id: "needs", label: "Needs", href: `/employers/needs${q}` }
      : { id: "roles", label: "Roles", href: `/employers/dashboard${q}` },
    // Everyone across every role, searchable and sortable in one list.
    ...(planning
      ? []
      : [{ id: "applicants", label: "Applicants", href: `/employers/applicants${q}` }]),
    // Skill sourcing: people who opted in, found by skill and proof.
    ...(canPost
      ? [{ id: "candidates", label: "Find people", href: `/employers/candidates${q}` }]
      : []),
    ...(canPost ? [{ id: "team", label: "Settings", href: `/employers/team${q}` }] : []),
  ];
  const on = (id: string) =>
    id === current || (id === "team" && current !== null && SETTINGS.includes(current));
  return (
    <nav className="emp-bar" aria-label="Employer">
      {links.map((l) => (
        <Link
          key={l.id}
          href={l.href}
          className={on(l.id) ? "emp-bar-link is-active" : "emp-bar-link"}
          aria-current={on(l.id) ? "page" : undefined}
        >
          {l.label}
        </Link>
      ))}
      {canPost ? (
        <Link href={`/employers/post${q}`} className="emp-bar-post sw-btn sw-btn-primary sw-btn-sm">
          Post a role
        </Link>
      ) : null}
    </nav>
  );
}
