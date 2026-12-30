import type { Metadata } from "next";
import { Badge, Button, EmptyState, Input } from "@samepath/ui";
import {
  companyDirectory,
  companyPace,
  getCompany,
  parseSearchParams,
  searchJobs,
} from "@samepath/search";
import { companyFacts } from "@samepath/employers";
import { CompanyFactsList } from "./CompanyFacts";
import { CompanyProfileFacts } from "./CompanyProfile";
import { SimilarCompanies } from "./SimilarCompanies";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache, Suspense } from "react";
import { db } from "@/lib/db";
import { fitsFor } from "@/lib/fit";
import { stagesFor } from "@/lib/stages";
import { topSkills } from "@/lib/skill-summary";
import { companyPath } from "@/lib/urls";
import { CompanyMark } from "../../_components/CompanyMark";
import { JobCard } from "../../_components/JobCard";
import { SkillStrip } from "../../_components/SkillStrip";
import { Pagination } from "../../_components/Pagination";
import { SaveSearchForm } from "../../jobs/SaveSearchForm";
import { HideCompany } from "../HideCompany";
import { currentUserId } from "@/lib/session";
import { isCompanyHidden } from "@samepath/members";

export const dynamic = "force-dynamic";

type Props = {
  params: Promise<{ domain: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

const loadCompany = cache((domain: string) => getCompany(db(), decodeURIComponent(domain)));

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const company = await loadCompany((await params).domain);
  if (!company) return { title: "Company not found", robots: { index: false } };
  const sp = await searchParams;
  return {
    title: `${company.name} jobs`,
    description: `${company.openJobs} open roles at ${company.name}, straight from their hiring system, with the skills each one asks for.`,
    alternates: { canonical: companyPath(company.domain) },
    robots: company.openJobs && !sp.q ? undefined : { index: false, follow: true },
  };
}

export default async function CompanyPage({ params, searchParams }: Props) {
  const company = await loadCompany((await params).domain);
  if (!company) notFound();
  const sp = await searchParams;
  // Search within this company's roles (Wellfound and Built In company pages do this).
  const search = parseSearchParams({
    company: company.domain,
    page: sp.page,
    q: sp.q,
    sort: "newest",
  });
  const userId = await currentUserId();
  const [result, facts, directory, pace, hidden] = await Promise.all([
    searchJobs(db(), search),
    company.verified ? companyFacts(db(), company.id) : null,
    companyDirectory(db(), { q: company.domain, limit: 5 }),
    companyPace(db(), company.id),
    userId ? isCompanyHidden(db(), userId, company.id) : false,
  ]);
  const stats = directory.find((c) => c.domain === company.domain);
  const ids = result.jobs.map((j) => j.id);
  const [fits, stages] = await Promise.all([fitsFor(ids), stagesFor(ids)]);
  const skills = topSkills(fits.values(), 10);
  return (
    <div className="sw-container">
      <nav aria-label="Breadcrumb" className="breadcrumb sw-small">
        <Link href="/companies">Companies</Link>
      </nav>
      <header className="company-hero">
        <CompanyMark name={company.name} domain={company.domain} size="lg" />
        <div className="company-hero-text">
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
          {/* A saved search for this company: new roles arrive in the same alert emails. */}
          <SaveSearchForm
            query={`?company=${encodeURIComponent(company.domain)}`}
            label={`Email me new ${company.name} jobs`}
            formLabel={`Get alerts for ${company.name}`}
            className="company-alert"
          />
          {userId ? (
            <HideCompany
              companyId={company.id}
              name={company.name}
              hidden={hidden}
              back={companyPath(company.domain)}
            />
          ) : null}
        </div>
      </header>
      <CompanyProfileFacts company={company} />
      {stats ? (
        <dl className="company-stats" aria-label={`${company.name} at a glance`}>
          <div>
            <dt>open roles</dt>
            <dd>{stats.openJobs.toLocaleString("en-US")}</dd>
          </div>
          <div>
            <dt>remote roles</dt>
            <dd>{stats.remoteJobs.toLocaleString("en-US")}</dd>
          </div>
          <div>
            <dt>new this week</dt>
            <dd>{stats.newThisWeek.toLocaleString("en-US")}</dd>
          </div>
          <div>
            <dt>new in 30 days</dt>
            <dd>{pace.newIn30Days.toLocaleString("en-US")}</dd>
          </div>
          {pace.longestOpenDays !== null ? (
            <div>
              <dt>longest-open role</dt>
              <dd>
                {pace.longestOpenDays.toLocaleString("en-US")}{" "}
                {pace.longestOpenDays === 1 ? "day" : "days"}
              </dd>
            </div>
          ) : null}
          {pace.reopened ? (
            <div>
              <dt>reopened in 90 days</dt>
              <dd>{pace.reopened.toLocaleString("en-US")}</dd>
            </div>
          ) : null}
        </dl>
      ) : null}
      <SkillStrip
        skills={skills}
        label={`Skills ${company.name} asks for most`}
        className="company-skills"
      />
      {facts && (facts.about || facts.replyHours !== null || facts.hiresThroughSamepath) ? (
        <section className="company-about" aria-label={`About ${company.name}`}>
          {facts.about ? <p className="company-about-text">{facts.about}</p> : null}
          <CompanyFactsList facts={facts} />
        </section>
      ) : null}
      <div className="company-roles-head">
        <h2 className="sw-h2">Open roles</h2>
        {company.openJobs > 5 || search.q ? (
          <form
            className="directory-search"
            action={companyPath(company.domain)}
            method="get"
            role="search"
            aria-label={`Search roles at ${company.name}`}
          >
            <Input
              name="q"
              label={`Search roles at ${company.name}`}
              hideLabel
              defaultValue={search.q}
              placeholder={`Search ${company.openJobs.toLocaleString("en-US")} roles`}
              autoComplete="off"
            />
            <Button type="submit" variant="secondary">
              Search
            </Button>
          </form>
        ) : null}
      </div>
      {search.q ? (
        <p className="sw-small sw-muted" role="status">
          {result.total.toLocaleString("en-US")} {result.total === 1 ? "role" : "roles"} matching “
          {search.q}”. <Link href={companyPath(company.domain)}>Show all roles</Link>
        </p>
      ) : null}
      {result.jobs.length ? (
        <>
          <ol className="job-list">
            {result.jobs.map((job) => (
              <li key={job.id}>
                <JobCard
                  job={job}
                  showCompany={false}
                  fit={fits.get(job.id)}
                  applied={stages.get(job.id)}
                />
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
      ) : search.q ? (
        <EmptyState
          title={`No roles at ${company.name} match “${search.q}”`}
          action={<Link href={companyPath(company.domain)}>Show all roles</Link>}
        >
          Try a broader word, like the team or the skill.
        </EmptyState>
      ) : (
        <EmptyState
          title={`No open roles at ${company.name} right now`}
          action={<Link href="/jobs">Browse all jobs</Link>}
        >
          We check their hiring system several times a day, so new roles show up here quickly.
        </EmptyState>
      )}
      {skills.length && !search.q ? (
        <Suspense fallback={null}>
          <SimilarCompanies
            companyId={company.id}
            name={company.name}
            skills={skills.map((s) => s.key)}
            hiddenBy={userId}
          />
        </Suspense>
      ) : null}
    </div>
  );
}
