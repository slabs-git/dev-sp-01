import type { Metadata } from "next";
import { EmptyState } from "@samepath/ui";
import {
  landingPage,
  LANDING_PAGES,
  MIN_JOBS_TO_INDEX,
  searchJobs,
  toQueryString,
  topCompanies,
} from "@samepath/search";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { db } from "@/lib/db";
import { fitsFor } from "@/lib/fit";
import { stagesFor } from "@/lib/stages";
import { landingCounts } from "@/lib/landing";
import { topSkills } from "@/lib/skill-summary";
import { companyPath } from "@/lib/urls";
import { skillLabel } from "@samepath/members";
import { SkillStrip } from "../../_components/SkillStrip";
import { JobCard } from "../../_components/JobCard";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ slug: string }> };

const load = cache(async (slug: string) => {
  const page = landingPage(slug);
  if (!page) return null;
  const [result, companies] = await Promise.all([
    searchJobs(db(), page.params),
    topCompanies(db(), page.params, 5),
  ]);
  return { page, result, companies };
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const data = await load((await params).slug);
  if (!data) return { title: "Not found", robots: { index: false } };
  const { page, result } = data;
  const skills = topSkills((await fitsFor(result.jobs.map((j) => j.id))).values(), 4);
  const asked = skills.length
    ? ` Skills they ask for most: ${skills.map((s) => skillLabel(s.key)).join(", ")}.`
    : "";
  return {
    title: `${page.heading} (${result.total.toLocaleString("en-US")} open)`,
    description: `${result.total.toLocaleString("en-US")} open ${page.heading.toLowerCase()} straight from employers’ hiring systems, with the skills each one asks for.${asked}`,
    alternates: { canonical: `/browse/${page.slug}` },
    robots: result.total >= MIN_JOBS_TO_INDEX ? undefined : { index: false, follow: true },
  };
}

export default async function LandingPage({ params }: Props) {
  const data = await load((await params).slug);
  if (!data) notFound();
  const { page, result, companies } = data;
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
  const ids = result.jobs.map((j) => j.id);
  const [fits, stages] = await Promise.all([fitsFor(ids), stagesFor(ids)]);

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
        <SkillStrip
          skills={topSkills(fits.values(), 8)}
          label="Skills these roles ask for most"
          className="landing-skills"
        />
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
                <JobCard job={job} fit={fits.get(job.id)} applied={stages.get(job.id)} />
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
