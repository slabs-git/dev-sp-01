import type { Metadata } from "next";
import { EmptyState } from "@samepath/ui";
import {
  landingPage,
  LANDING_PAGES,
  MIN_JOBS_TO_INDEX,
  salaryStats,
  searchJobs,
  toQueryString,
  topCompanies,
} from "@samepath/search";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { db } from "@/lib/db";
import { fitsFor } from "@/lib/fit";
import { landingCounts } from "@/lib/landing";
import { companyPath } from "@/lib/urls";
import { JobCard } from "../../_components/JobCard";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ slug: string }> };

const load = cache(async (slug: string) => {
  const page = landingPage(slug);
  if (!page) return null;
  const [result, salary, companies] = await Promise.all([
    searchJobs(db(), page.params),
    salaryStats(db(), page.params),
    topCompanies(db(), page.params, 5),
  ]);
  return { page, result, salary, companies };
});

const k = (n: number) => `$${Math.round(n / 1000)}K`;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const data = await load((await params).slug);
  if (!data) return { title: "Not found", robots: { index: false } };
  const { page, result, salary } = data;
  const pay = salary.median ? ` Typical pay ${k(salary.median)} a year.` : "";
  return {
    title: `${page.heading} (${result.total.toLocaleString("en-US")} open)`,
    description: `${result.total.toLocaleString("en-US")} open ${page.heading.toLowerCase()} straight from employers’ hiring systems, with salary ranges up front.${pay}`,
    alternates: { canonical: `/browse/${page.slug}` },
    robots: result.total >= MIN_JOBS_TO_INDEX ? undefined : { index: false, follow: true },
  };
}

export default async function LandingPage({ params }: Props) {
  const data = await load((await params).slug);
  if (!data) notFound();
  const { page, result, salary, companies } = data;
  const counts = await landingCounts();
  const linkable = (slug: string) => (counts[slug] ?? 0) >= MIN_JOBS_TO_INDEX;
  const related = LANDING_PAGES.filter(
    (p) => p.family.key === page.family.key && p.slug !== page.slug && linkable(p.slug),
  );
  const otherRoles = LANDING_PAGES.filter(
    (p) =>
      p.family.key !== page.family.key &&
      p.remote === page.remote &&
      p.city === page.city &&
      linkable(p.slug),
  );
  const searchHref = `/jobs${toQueryString({ q: (page.family.query.split(" or ")[0] ?? "").replaceAll('"', ""), l: page.city ?? "", remote: page.remote ? ["remote"] : [] })}`;
  const fits = await fitsFor(result.jobs.map((j) => j.id));

  return (
    <div className="sw-container">
      <nav aria-label="Breadcrumb" className="breadcrumb sw-small">
        <Link href="/browse">Browse jobs</Link>
      </nav>
      <header className="page-head landing-head">
        <h1 className="sw-h1">{page.heading}</h1>
        <p>
          {result.total.toLocaleString("en-US")} open {result.total === 1 ? "role" : "roles"}.{" "}
          {page.blurb}
        </p>
        {salary.median && salary.count >= 5 ? (
          <p className="landing-pay">
            Typical pay is <strong className="sw-numeric">{k(salary.median)}</strong> a year; the
            middle half of listings fall between{" "}
            <span className="sw-numeric">{k(salary.p25 ?? salary.median)}</span> and{" "}
            <span className="sw-numeric">{k(salary.p75 ?? salary.median)}</span>. Based on{" "}
            {salary.count} listings that show US pay.
          </p>
        ) : null}
        {companies.length ? (
          <p className="sw-small sw-muted">
            Hiring most:{" "}
            {companies.map((c, i) => (
              <span key={c.domain}>
                {i ? ", " : ""}
                <Link href={companyPath(c.domain)}>{c.name}</Link>
              </span>
            ))}
          </p>
        ) : null}
      </header>

      <h2 className="sw-visually-hidden">Open roles</h2>
      {result.jobs.length ? (
        <>
          <ol className="job-list">
            {result.jobs.map((job) => (
              <li key={job.id}>
                <JobCard job={job} fit={fits.get(job.id)} />
              </li>
            ))}
          </ol>
          {result.total > result.jobs.length ? (
            <p className="landing-more">
              <Link href={searchHref} className="sw-btn sw-btn-secondary sw-btn-md">
                See all {result.total.toLocaleString("en-US")} and filter
              </Link>
            </p>
          ) : null}
        </>
      ) : (
        <EmptyState
          title="No open roles here right now"
          action={<Link href="/jobs">Search all jobs</Link>}
        >
          We check employers’ hiring systems several times a day, so this page fills up as roles
          open.
        </EmptyState>
      )}

      {related.length || otherRoles.length ? (
        <section className="landing-links" aria-labelledby="related-heading">
          <h2 id="related-heading" className="sw-h2">
            Keep looking
          </h2>
          <ul className="landing-link-list">
            {[...related, ...otherRoles].slice(0, 18).map((p) => (
              <li key={p.slug}>
                <Link href={`/browse/${p.slug}`}>{p.heading}</Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
