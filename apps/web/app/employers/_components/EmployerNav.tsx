import Link from "next/link";

const LINKS = [
  { id: "roles", label: "Roles", path: "/employers/dashboard" },
  { id: "candidates", label: "Find candidates", path: "/employers/candidates" },
  { id: "outreach", label: "Outreach", path: "/employers/outreach" },
  { id: "team", label: "Team", path: "/employers/team" },
  { id: "company", label: "Company page", path: "/employers/company" },
] as const;

/** The hiring area's sections, for owners and recruiters. Scrolls sideways on phones. */
export function EmployerNav({
  companyId,
  current,
}: {
  companyId: string;
  current: (typeof LINKS)[number]["id"];
}) {
  return (
    <nav className="tabs emp-nav" aria-label="Hiring">
      {LINKS.map((l) => (
        <Link
          key={l.id}
          href={`${l.path}?company=${companyId}`}
          className={l.id === current ? "tab is-active" : "tab"}
          aria-current={l.id === current ? "page" : undefined}
        >
          {l.label}
        </Link>
      ))}
    </nav>
  );
}
