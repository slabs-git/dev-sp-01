import type { Metadata } from "next";
import { Badge, EmptyState } from "@samepath/ui";
import { getCompany, parseSearchParams, searchJobs } from "@samepath/search";
import { companyFacts } from "@samepath/employers";
import { CompanyFactsList } from "./CompanyFacts";
import { CompanyProfileFacts } from "./CompanyProfile";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { db } from "@/lib/db";
import { companyPath } from "@/lib/urls";
import { JobCard } from "../../_components/JobCard";
import { Pagination } from "../../_components/Pagination";

export const dynamic = "force-dynamic";

type Props = {
  params: Promise<{ domain: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

const loadCompany = cache((domain: string) => getCompany(db(), decodeURIComponent(domain)));

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const company = await loadCompany((await params).domain);
  if (!company) return { title: "Company not found", robots: { index: false } };
  return {
    title: `${company.name} jobs`,
    description: `${company.openJobs} open roles at ${company.name}, straight from their hiring system, with salary ranges where listed.`,
    alternates: { canonical: companyPath(company.domain) },
    robots: company.openJobs ? undefined : { index: false, follow: true },
  };
}

export default async function CompanyPage({ params, searchParams }: Props) {
  const company = await loadCompany((await params).domain);
  if (!company) notFound();
  const sp = await searchParams;
  const search = parseSearchParams({ company: company.domain, page: sp.page, sort: "newest" });
  const [result, facts] = await Promise.all([
    searchJobs(db(), search),
    company.verified ? companyFacts(db(), company.id) : null,
  ]);
  return (
    <div className="sw-container">
      <nav aria-label="Breadcrumb" className="breadcrumb sw-small">
        <Link href="/companies">Companies</Link>
      </nav>
      <header className="search-head">
        <h1 className="sw-h1">{company.name}</h1>
        <p className="sw-muted company-meta">
          <span>
            <span className="sw-numeric">{company.openJobs}</span> open{" "}
            {company.openJobs === 1 ? "role" : "roles"}
          </span>
          <a href={`https://${company.domain}`} rel="nofollow noopener">
            {company.domain}
          </a>
          {company.verified ? <Badge tone="fern">Verified employer</Badge> : null}
        </p>
      </header>
      <CompanyProfileFacts company={company} />
      {facts &&
      (facts.about ||
        facts.payListed !== null ||
        facts.replyHours !== null ||
        facts.hiresThroughSamepath) ? (
        <section className="company-about" aria-label={`About ${company.name}`}>
          {facts.about ? <p className="company-about-text">{facts.about}</p> : null}
          <CompanyFactsList facts={facts} />
        </section>
      ) : null}
      <h2 className="sw-visually-hidden">Open roles</h2>
      {result.jobs.length ? (
        <>
          <ol className="job-list">
            {result.jobs.map((job) => (
              <li key={job.id}>
                <JobCard job={job} showCompany={false} />
              </li>
            ))}
          </ol>
          <Pagination
            params={{ ...search, company: "", sort: undefined }}
            page={result.page}
            pageCount={result.pageCount}
            basePath={companyPath(company.domain)}
          />
        </>
      ) : (
        <EmptyState
          title={`No open roles at ${company.name} right now`}
          action={<Link href="/jobs">Browse all jobs</Link>}
        >
          We check their hiring system several times a day, so new roles show up here quickly.
        </EmptyState>
      )}
    </div>
  );
}
