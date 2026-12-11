import type { Metadata } from "next";
import { Button, EmptyState, Input } from "@samepath/ui";
import { companyDirectory } from "@samepath/search";
import Link from "next/link";
import { db } from "@/lib/db";
import { companyPath } from "@/lib/urls";
import { CompanyMark } from "../_components/CompanyMark";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Companies hiring",
  description:
    "Tech companies with open roles on samepath, listed straight from their own hiring systems.",
  alternates: { canonical: "/companies" },
};

const SORTS = [
  { value: "jobs", label: "Most roles" },
  { value: "new", label: "New this week" },
  { value: "name", label: "A to Z" },
] as const;
type Sort = (typeof SORTS)[number]["value"];

type Props = { searchParams: Promise<{ q?: string | string[]; sort?: string | string[] }> };

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
const href = (q: string, sort: Sort) => {
  const p = new URLSearchParams();
  if (q) p.set("q", q);
  if (sort !== "jobs") p.set("sort", sort);
  const s = p.toString();
  return `/companies${s ? `?${s}` : ""}`;
};

/**
 * Every company with open roles, as a directory you can search and sort (Wellfound and Built In
 * lead with this): what they're hiring for, how many roles list pay, and what's new.
 */
export default async function CompaniesPage({ searchParams }: Props) {
  const sp = await searchParams;
  const q = one(sp.q).trim().slice(0, 80);
  const sort: Sort = SORTS.find((s) => s.value === one(sp.sort))?.value ?? "jobs";
  const companies = await companyDirectory(db(), { q, sort });
  return (
    <div className="sw-container">
      <header className="page-head">
        <h1 className="sw-h1">Companies hiring</h1>
        <p>
          Every company here lists its roles through its own hiring system, so what you see is
          what’s open today.
        </p>
      </header>
      <div className="directory-tools">
        <form
          className="directory-search"
          action="/companies"
          method="get"
          role="search"
          aria-label="Find a company"
        >
          <Input
            name="q"
            label="Company name"
            defaultValue={q}
            placeholder="e.g. Anthropic"
            autoComplete="off"
          />
          {sort !== "jobs" ? <input type="hidden" name="sort" value={sort} /> : null}
          <Button type="submit" variant="secondary">
            Find
          </Button>
        </form>
        <nav className="sort-links sw-small" aria-label="Sort companies">
          <span className="sw-muted">Sort by</span>
          {SORTS.map((s) => (
            <Link
              key={s.value}
              href={href(q, s.value)}
              aria-current={sort === s.value ? "true" : undefined}
              rel="nofollow"
            >
              {s.label}
            </Link>
          ))}
        </nav>
      </div>
      <p className="sw-small sw-muted" role="status">
        <span className="sw-numeric">{companies.length.toLocaleString("en-US")}</span>{" "}
        {companies.length === 1 ? "company" : "companies"}
        {q ? ` matching “${q}”` : " hiring"}
      </p>
      {companies.length ? (
        <ul className="directory-grid">
          {companies.map((c) => {
            const payShare = c.openJobs ? Math.round((c.withPay / c.openJobs) * 100) : 0;
            return (
              <li key={c.domain}>
                <article className="directory-card">
                  <div className="directory-card-head">
                    <CompanyMark name={c.name} domain={c.domain} />
                    <div>
                      <h2 className="sw-h3">
                        <Link href={companyPath(c.domain)}>{c.name}</Link>
                      </h2>
                      <p className="sw-small sw-muted">
                        {c.domain}
                        {c.verified ? " · Verified employer" : ""}
                      </p>
                    </div>
                  </div>
                  <ul className="directory-stats job-chips" aria-label={`${c.name} at a glance`}>
                    <li data-tone="fern">
                      <span className="sw-numeric">{c.openJobs.toLocaleString("en-US")}</span> open{" "}
                      {c.openJobs === 1 ? "role" : "roles"}
                    </li>
                    <li>
                      <span className="sw-numeric">{payShare}%</span> list pay
                    </li>
                    {c.remoteJobs ? (
                      <li>
                        <span className="sw-numeric">{c.remoteJobs}</span> remote
                      </li>
                    ) : null}
                    {c.newThisWeek ? (
                      <li>
                        <span className="sw-numeric">{c.newThisWeek}</span> new this week
                      </li>
                    ) : null}
                  </ul>
                  {c.titles.length ? (
                    <ul className="directory-roles" aria-label={`Newest roles at ${c.name}`}>
                      {c.titles.map((t, i) => (
                        <li key={`${t}-${String(i)}`}>{t}</li>
                      ))}
                    </ul>
                  ) : null}
                </article>
              </li>
            );
          })}
        </ul>
      ) : (
        <EmptyState
          title="No companies match"
          action={<Link href="/companies">See every company</Link>}
        >
          Try part of the name, or the company’s web address.
        </EmptyState>
      )}
    </div>
  );
}
