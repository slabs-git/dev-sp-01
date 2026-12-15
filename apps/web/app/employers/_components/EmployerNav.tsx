import Link from "next/link";

type Role = "owner" | "recruiter" | "hiring_manager" | "finance" | "planner";

/** Plan: working out what staffing each team needs. Hire: recruiting for it. */
const GROUPS = [
  {
    label: "Plan",
    links: [
      { id: "needs", label: "Needs", path: "/employers/needs", roles: null },
      {
        id: "forecasts",
        label: "Forecasts",
        path: "/employers/forecasts",
        roles: ["owner", "planner", "recruiter", "finance"],
      },
      { id: "budget", label: "Budget", path: "/employers/budget", roles: ["owner", "finance"] },
      {
        id: "analytics",
        label: "Analytics",
        path: "/employers/analytics",
        roles: ["owner", "finance", "planner", "recruiter"],
      },
      { id: "teams", label: "Teams", path: "/employers/teams", roles: null },
    ],
  },
  {
    label: "Hire",
    links: [
      { id: "roles", label: "Roles", path: "/employers/dashboard", roles: null },
      {
        id: "candidates",
        label: "Find candidates",
        path: "/employers/candidates",
        roles: ["owner", "recruiter"],
      },
      {
        id: "outreach",
        label: "Outreach",
        path: "/employers/outreach",
        roles: ["owner", "recruiter"],
      },
      { id: "team", label: "Team", path: "/employers/team", roles: ["owner", "recruiter"] },
      {
        id: "company",
        label: "Company page",
        path: "/employers/company",
        roles: ["owner", "recruiter"],
      },
      {
        id: "billing",
        label: "Plan",
        path: "/employers/billing",
        roles: ["owner", "recruiter", "finance"],
      },
    ],
  },
] as const satisfies readonly {
  label: string;
  links: readonly { id: string; label: string; path: string; roles: readonly Role[] | null }[];
}[];

export type EmployerSection = (typeof GROUPS)[number]["links"][number]["id"];

/** The employer area's sections, grouped into Plan and Hire. Scrolls sideways on phones. */
export function EmployerNav({
  companyId,
  current,
  role = "recruiter",
}: {
  companyId: string;
  current: EmployerSection;
  /** Shows only the sections this teammate can use. */
  role?: Role;
}) {
  return (
    <nav className="tabs emp-nav" aria-label="Employer">
      {GROUPS.map((g) => (
        <div key={g.label} className="emp-nav-group" role="group" aria-label={g.label}>
          <span className="emp-nav-label" aria-hidden="true">
            {g.label}
          </span>
          {g.links
            .filter((l) => !l.roles || (l.roles as readonly Role[]).includes(role))
            .map((l) => (
              <Link
                key={l.id}
                href={`${l.path}?company=${companyId}`}
                className={l.id === current ? "tab is-active" : "tab"}
                aria-current={l.id === current ? "page" : undefined}
              >
                {l.label}
              </Link>
            ))}
        </div>
      ))}
    </nav>
  );
}
