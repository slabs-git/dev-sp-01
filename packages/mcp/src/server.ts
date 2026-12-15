import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import type { Db } from "@samepath/db";
import {
  companyListings,
  jobInsights,
  matchCandidates,
  membershipsFor,
  type Membership,
} from "@samepath/employers";
import { listSavedJobs, saveJob, understandSearch, unsaveJob } from "@samepath/members";
import {
  companyDirectory,
  formatSalary,
  getCompany,
  getJob,
  parseSearchParams,
  POSTED_OPTIONS,
  REMOTE_OPTIONS,
  salaryStats,
  searchJobs,
  SENIORITY_OPTIONS,
  similarJobs,
  slugify,
  SORT_OPTIONS,
  topCompanies,
  type JobDetail,
  type JobSummary,
} from "@samepath/search";
import { z } from "zod";
import type { ApiCaller } from "./keys.js";
import { canUse, PLANS, type Access } from "./plans.js";
import { meter, usageFor } from "./usage.js";

export interface ServerContext {
  db: Db;
  caller: ApiCaller;
  /** The caller's IP, for anonymous allowances. */
  ip: string;
  /** Public origin for links back to the site, e.g. https://samepath.com. */
  siteUrl: string;
  now?: () => Date;
}

const UUID = z.uuid();
const SERVER_INFO = { name: "samepath", version: "1.0.0" };

const INSTRUCTIONS = [
  "Samepath is a job board that lists roles straight from company career sites, with pay ranges where companies publish them.",
  'Use search_jobs to find roles (a plain sentence such as "senior remote Go jobs over $180k" works as the query), get_job for the full description and apply link, and salary_insights for pay context.',
  "Always give people the job's url so they can read and apply on Samepath.",
].join(" ");

/** Plain text from listing HTML, for models: block tags become line breaks, the rest is dropped. */
export function htmlToText(html: string): string {
  return html
    .replace(/<\s*(br|\/p|\/div|\/li|\/h[1-6]|\/tr)\s*\/?>/gi, "\n")
    .replace(/<\s*li[^>]*>/gi, "- ")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n\s*\n+/g, "\n\n")
    .trim();
}

const ok = (data: unknown): CallToolResult => ({
  content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
  structuredContent: data as Record<string, unknown>,
});

const fail = (message: string): CallToolResult => ({
  isError: true,
  content: [{ type: "text", text: message }],
});

export function createSamepathServer(ctx: ServerContext): McpServer {
  const { db, caller } = ctx;
  const now = () => ctx.now?.() ?? new Date();
  const site = ctx.siteUrl.replace(/\/$/, "");
  const jobUrl = (j: { id: string; title: string; companyName: string }) =>
    `${site}/jobs/${j.id}/${slugify(`${j.title} ${j.companyName}`)}`;
  const companyUrl = (domain: string) => `${site}/companies/${encodeURIComponent(domain)}`;

  const summary = (j: JobSummary) => ({
    id: j.id,
    title: j.title,
    company: j.companyName,
    companyDomain: j.companyDomain,
    location: j.location,
    remote: j.remoteType,
    seniority: j.seniority,
    employmentType: j.employmentType,
    salary: formatSalary(j.salaryMin, j.salaryMax, j.salaryCurrency, j.salaryPeriod),
    postedAt: j.postedAt ? new Date(j.postedAt).toISOString().slice(0, 10) : null,
    url: jobUrl(j),
  });

  const server = new McpServer(SERVER_INFO, { instructions: INSTRUCTIONS });

  /**
   * Register a tool only if the caller's plan grants its access level, and meter every call.
   * Tools a plan doesn't include are not listed at all, so assistants never offer them.
   */
  const tool = <Shape extends z.ZodRawShape>(
    name: string,
    access: Access,
    config: { title: string; description: string; input: Shape; readOnly?: boolean },
    run: (args: z.infer<z.ZodObject<Shape>>) => Promise<CallToolResult>,
  ) => {
    if (!canUse(caller.plan, access)) return;
    // The SDK's generic types lose the shape's inference; the shape itself still validates args.
    const cb = async (args: z.infer<z.ZodObject<Shape>>): Promise<CallToolResult> => {
      const m = await meter(db, caller, ctx.ip, name, now());
      if (!m.ok) {
        return fail(
          caller.keyId
            ? `This key has used its ${m.limit.toLocaleString("en-US")} calls for the month on the ${PLANS[caller.plan].label} plan. Upgrade the plan at ${site}/account#api-keys.`
            : `Calls without a key are limited to ${m.limit} an hour. Create a free API key at ${site}/account#api-keys for more.`,
        );
      }
      return run(args);
    };
    server.registerTool(
      name,
      {
        title: config.title,
        description: config.description,
        inputSchema: config.input,
        annotations: { readOnlyHint: config.readOnly ?? true, openWorldHint: false },
      },
      cb as never,
    );
  };

  // --- Public: anyone, with or without a key -------------------------------------------------

  tool(
    "search_jobs",
    "public",
    {
      title: "Search jobs",
      description:
        "Search open jobs in any field. The query can be keywords or a plain sentence (e.g. 'senior remote backend Go jobs over $180k posted this week'), which is read into filters. Returns 20 jobs per page with pay, location and a link.",
      input: {
        query: z.string().max(200).optional().describe("Keywords or a plain-language request"),
        location: z.string().max(80).optional().describe("City, region or country"),
        remote: z.array(z.enum(REMOTE_OPTIONS)).optional(),
        seniority: z.array(z.enum(SENIORITY_OPTIONS)).optional(),
        min_salary_usd: z
          .number()
          .int()
          .min(0)
          .max(1_000_000)
          .optional()
          .describe("Annual USD floor: jobs whose range reaches at least this"),
        only_with_salary: z.boolean().optional(),
        posted_within_days: z.enum(POSTED_OPTIONS).optional().describe("1, 7 or 30"),
        visa_sponsorship: z.boolean().optional().describe("Only jobs that say they sponsor visas"),
        company_domain: z.string().max(120).optional().describe("e.g. stripe.com"),
        sort: z.enum(SORT_OPTIONS).optional(),
        page: z.number().int().min(1).max(50).optional(),
      },
    },
    async (a) => {
      const typed = parseSearchParams({
        q: a.query,
        l: a.location,
        remote: a.remote,
        seniority: a.seniority,
        salary: a.min_salary_usd?.toString(),
        paid: a.only_with_salary ? "1" : undefined,
        posted: a.posted_within_days,
        visa: a.visa_sponsorship ? "1" : undefined,
        company: a.company_domain,
        sort: a.sort,
        page: a.page?.toString(),
      });
      const asked = understandSearch(typed);
      const result = await searchJobs(db, asked?.params ?? typed, now());
      return ok({
        understood: asked?.understood ?? [],
        total: result.total,
        page: result.page,
        pageCount: result.pageCount,
        jobs: result.jobs.map(summary),
      });
    },
  );

  const listed = (job: JobDetail | null): job is JobDetail =>
    !!job && !job.hiddenAt && job.reviewStatus !== "pending" && job.reviewStatus !== "rejected";

  tool(
    "get_job",
    "public",
    {
      title: "Get a job",
      description:
        "Full details for one job by id: description as text, pay, company facts and where to apply.",
      input: { job_id: UUID.describe("A job id from search_jobs") },
    },
    async ({ job_id }) => {
      const job = await getJob(db, job_id);
      if (!listed(job)) return fail("No listed job has that id.");
      return ok({
        ...summary(job),
        open: !job.closedAt,
        visaSponsorship: job.visaSponsorship ?? "unknown",
        salaryFromDescription: job.salaryFromText,
        company: {
          name: job.companyName,
          domain: job.companyDomain,
          verified: job.companyVerified,
          size: job.companySize,
          stage: job.companyStage,
          url: companyUrl(job.companyDomain),
        },
        lastSeenAt: job.lastSeenAt.toISOString(),
        description: htmlToText(job.descriptionHtml).slice(0, 20_000),
      });
    },
  );

  tool(
    "similar_jobs",
    "public",
    {
      title: "Similar jobs",
      description: "Open jobs like a given one: similar title and level, at other companies.",
      input: {
        job_id: UUID,
        limit: z.number().int().min(1).max(10).optional(),
      },
    },
    async ({ job_id, limit }) => {
      const job = await getJob(db, job_id);
      if (!listed(job)) return fail("No listed job has that id.");
      const rows = await similarJobs(db, job, limit ?? 5, now());
      return ok({ jobs: rows.map(summary) });
    },
  );

  tool(
    "search_companies",
    "public",
    {
      title: "Search companies",
      description:
        "Companies hiring on Samepath, with open roles, remote roles, new this week and how many list pay.",
      input: {
        query: z.string().max(80).optional().describe("Part of a company name or domain"),
        sort: z.enum(["jobs", "new", "name"]).optional(),
        limit: z.number().int().min(1).max(50).optional(),
      },
    },
    async ({ query, sort, limit }) => {
      const rows = await companyDirectory(
        db,
        { limit: limit ?? 20, ...(query ? { q: query } : {}), ...(sort ? { sort } : {}) },
        now(),
      );
      return ok({ companies: rows.map((c) => ({ ...c, url: companyUrl(c.domain) })) });
    },
  );

  tool(
    "get_company",
    "public",
    {
      title: "Get a company",
      description: "One company by domain: size, funding stage, open roles and its newest jobs.",
      input: { domain: z.string().min(3).max(120).describe("e.g. stripe.com") },
    },
    async ({ domain }) => {
      const company = await getCompany(db, domain, now());
      if (!company) return fail("No company with that domain is on Samepath.");
      const jobs = await searchJobs(
        db,
        parseSearchParams({ company: company.domain, sort: "newest" }),
        now(),
      );
      return ok({
        name: company.name,
        domain: company.domain,
        verified: company.verified,
        size: company.sizeBand,
        stage: company.stage,
        lastRoundUsdM: company.lastRoundUsdM,
        lastRoundOn: company.lastRoundOn,
        openJobs: company.openJobs,
        url: companyUrl(company.domain),
        newestJobs: jobs.jobs.slice(0, 10).map(summary),
      });
    },
  );

  tool(
    "salary_insights",
    "public",
    {
      title: "Salary insights",
      description:
        "Pay context for a kind of role: median and quartiles of annual USD pay among matching open jobs that list it, plus the companies hiring most.",
      input: {
        query: z.string().max(120).describe("Role or keywords, e.g. 'data engineer'"),
        location: z.string().max(80).optional(),
        remote: z.array(z.enum(REMOTE_OPTIONS)).optional(),
        seniority: z.array(z.enum(SENIORITY_OPTIONS)).optional(),
      },
    },
    async (a) => {
      const p = parseSearchParams({
        q: a.query,
        l: a.location,
        remote: a.remote,
        seniority: a.seniority,
        exact: "1",
      });
      const [stats, top] = await Promise.all([
        salaryStats(db, p, now()),
        topCompanies(db, p, 5, now()),
      ]);
      return ok({
        query: a.query,
        jobsWithPay: stats.count,
        medianUsd: stats.median,
        p25Usd: stats.p25,
        p75Usd: stats.p75,
        topHiring: top.map((c) => ({ ...c, url: companyUrl(c.domain) })),
      });
    },
  );

  // --- Member: any key -----------------------------------------------------------------------

  const userId = caller.userId ?? "";

  tool(
    "account_usage",
    "member",
    {
      title: "API usage",
      description: "This key's plan, monthly quota and calls used this month by tool.",
      input: {},
    },
    async () => {
      const usage = await usageFor(db, caller.keyId ?? "", now());
      return ok({
        plan: PLANS[caller.plan].label,
        monthlyQuota: caller.monthlyQuota,
        usedThisMonth: usage.total,
        byTool: usage.byTool,
      });
    },
  );

  tool(
    "list_saved_jobs",
    "member",
    {
      title: "My saved jobs",
      description: "Jobs the key's owner has saved on Samepath.",
      input: {},
    },
    async () => {
      const rows = await listSavedJobs(db, userId, now());
      return ok({ jobs: rows.map((j) => summary({ ...j, postedAt: j.postedAt ?? null })) });
    },
  );

  tool(
    "save_job",
    "member",
    {
      title: "Save a job",
      description: "Save a job to the key owner's Samepath list, or remove it with saved=false.",
      input: { job_id: UUID, saved: z.boolean().optional().describe("false to unsave") },
      readOnly: false,
    },
    async ({ job_id, saved }) => {
      if (saved === false) {
        await unsaveJob(db, userId, job_id);
        return ok({ saved: false });
      }
      const done = await saveJob(db, userId, job_id);
      return done ? ok({ saved: true }) : fail("No listed job has that id.");
    },
  );

  // --- Employer: employer plan, and only for companies the key's owner belongs to ------------

  const companiesOf = async (): Promise<Membership[]> => membershipsFor(db, userId);

  tool(
    "employer_listings",
    "employer",
    {
      title: "My company's listings",
      description:
        "Listings for the companies the key's owner manages, with views, apply clicks and saves over the past 30 days.",
      input: {
        company_domain: z.string().max(120).optional().describe("Limit to one company"),
      },
    },
    async ({ company_domain }) => {
      const mine = (await companiesOf()).filter(
        (m) => !company_domain || m.domain === company_domain.toLowerCase(),
      );
      if (!mine.length) return fail("The key's owner isn't a member of that company on Samepath.");
      const out = await Promise.all(
        mine.map(async (m) => ({
          company: m.name,
          domain: m.domain,
          listings: (await companyListings(db, m.companyId, now())).map((l) => ({
            ...l,
            url: jobUrl({ id: l.id, title: l.title, companyName: m.name }),
          })),
        })),
      );
      return ok({ companies: out });
    },
  );

  /** Run an employer query against each of the owner's companies until one owns the job. */
  const forOwnJob = async <T>(jobId: string, run: (companyId: string) => Promise<T | null>) => {
    for (const m of await companiesOf()) {
      const result = await run(m.companyId);
      if (result) return result;
    }
    return null;
  };

  tool(
    "employer_job_insights",
    "employer",
    {
      title: "Listing insights",
      description:
        "How one of your listings is doing: views and applies over time, pay against the market, and a checklist of fixes.",
      input: { job_id: UUID },
    },
    async ({ job_id }) => {
      const insights = await forOwnJob(job_id, (c) => jobInsights(db, c, job_id, now()));
      return insights ? ok(insights) : fail("That job isn't one of your company's listings.");
    },
  );

  tool(
    "employer_match_candidates",
    "employer",
    {
      title: "Match candidates",
      description:
        "Samepath members whose skills fit one of your listings, best match first, with the skills they have and miss. Only members who marked themselves open to work appear.",
      input: { job_id: UUID, limit: z.number().int().min(1).max(25).optional() },
    },
    async ({ job_id, limit }) => {
      const res = await forOwnJob(job_id, (c) =>
        matchCandidates(db, c, job_id, { limit: limit ?? 10, now: now() }),
      );
      if (!res) return fail("That job isn't one of your company's listings.");
      return ok({
        jobSkills: res.jobSkills,
        candidates: res.candidates.map((c) => ({
          name: c.name,
          headline: c.headline,
          score: c.score,
          matched: c.matched,
          missing: c.missing,
          workPref: c.workPref,
          locations: c.locations,
          recent: c.recent,
          profileUrl: c.handle ? `${site}/p/${c.handle}` : null,
          stage: c.stage,
          invited: c.invited,
        })),
      });
    },
  );

  return server;
}
