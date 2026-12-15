import Link from "next/link";

type Role = "owner" | "recruiter" | "hiring_manager" | "finance" | "planner";

/** Small line icons for the sidebar, drawn on a 20px grid with the current text colour. */
const ICONS = {
  roles: "M3 6.5h14v10H3zM7 6.5V4.5h6v2",
  pipeline: "M3 4h4v12H3zM8.5 4h4v8h-4zM14 4h3v5h-3z",
  candidates:
    "M8.5 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM3 17c0-3 2.5-5 5.5-5s5.5 2 5.5 5M13 8.5l1.5 1.5L17.5 7",
  outreach: "M3 5h14v10H3zM3 5l7 6 7-6",
  needs: "M4 4h12v12H4zM7 8h6M7 11h4",
  forecasts: "M3 16l4-5 3 3 6-8M13 6h3v3",
  budget:
    "M10 3v14M13.5 6.5c0-1.4-1.6-2.5-3.5-2.5S6.5 5.1 6.5 6.5 8 9 10 9.5s3.5 1.1 3.5 2.5-1.6 2.5-3.5 2.5-3.5-1.1-3.5-2.5",
  analytics: "M4 16V9M8 16V5M12 16v-5M16 16V7",
  teams:
    "M6 8a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM14 8a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM2 16c0-2.5 1.8-4 4-4s4 1.5 4 4M10 16c0-2.5 1.8-4 4-4s4 1.5 4 4",
  team: "M10 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM4 17c0-3.3 2.7-5 6-5s6 1.7 6 5",
  company: "M4 17V5l6-2 6 2v12M8 8h1M11 8h1M8 11h1M11 11h1M9 17v-3h2v3",
  billing: "M3 5h14v10H3zM3 8.5h14M6 12.5h3",
} as const;

/** Hire: recruiting, day to day. Plan: working out what staffing each team needs. */
const GROUPS = [
  {
    label: "Hire",
    links: [
      { id: "roles", label: "Roles", path: "/employers/dashboard", roles: null },
      { id: "pipeline", label: "Pipeline", path: "/employers/pipeline", roles: null },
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
    ],
  },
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
    label: "Company",
    links: [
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
  links: readonly {
    id: keyof typeof ICONS;
    label: string;
    path: string;
    roles: readonly Role[] | null;
  }[];
}[];

export type EmployerSection = (typeof GROUPS)[number]["links"][number]["id"];

/**
 * The employer workspace's sections. A sidebar on wide screens, with "Post a job" always one
 * click away; a row that scrolls sideways on phones.
 */
export function EmployerNav({
  companyId,
  current,
  role = "recruiter",
}: {
  companyId: string;
  current: EmployerSection | null;
  /** Shows only the sections this teammate can use. */
  role?: Role | undefined;
}) {
  const canPost = role === "owner" || role === "recruiter";
  return (
    <nav className="tabs emp-nav" aria-label="Employer">
      {canPost ? (
        <Link
          href={`/employers/post?company=${companyId}`}
          className="emp-nav-post sw-btn sw-btn-primary sw-btn-sm"
        >
          <span aria-hidden="true">+</span> Post a job
        </Link>
      ) : null}
      {GROUPS.map((g) => {
        const links = g.links.filter(
          (l) => !l.roles || (l.roles as readonly Role[]).includes(role),
        );
        if (!links.length) return null;
        return (
          <div key={g.label} className="emp-nav-group" role="group" aria-label={g.label}>
            <span className="emp-nav-label" aria-hidden="true">
              {g.label}
            </span>
            {links.map((l) => (
              <Link
                key={l.id}
                href={`${l.path}?company=${companyId}`}
                className={l.id === current ? "tab is-active" : "tab"}
                aria-current={l.id === current ? "page" : undefined}
              >
                <svg
                  className="emp-nav-icon"
                  viewBox="0 0 20 20"
                  width="18"
                  height="18"
                  aria-hidden="true"
                  focusable="false"
                >
                  <path d={ICONS[l.id]} />
                </svg>
                {l.label}
              </Link>
            ))}
          </div>
        );
      })}
    </nav>
  );
}
