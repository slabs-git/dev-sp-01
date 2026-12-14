import { companies, jobs, sources } from "@samepath/db";
import { createTestDb } from "@samepath/db/testing";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  boardStats,
  jobsForSitemap,
  companyDirectory,
  salaryStats,
  searchFacets,
  similarJobs,
  topCompanies,
  countJobs,
  getCompany,
  getJob,
  listCompanies,
  parseSearchParams,
  searchJobs,
  skillDemand,
} from "../src/index.js";

const url = process.env.DATABASE_URL;
if (!url && process.env.CI) throw new Error("DATABASE_URL must be set in CI");
const testDb = url ? await createTestDb("search") : undefined;
afterAll(() => testDb?.close());

const NOW = new Date("2026-11-28T12:00:00Z");
const daysAgo = (d: number) => new Date(NOW.getTime() - d * 86_400_000);
const search = (qs: string) =>
  searchJobs(testDb!.db, parseSearchParams(new URLSearchParams(qs)), NOW);
const titles = async (qs: string) => (await search(qs)).jobs.map((j) => j.title);

describe.skipIf(!testDb)("search", () => {
  const db = testDb!.db;
  const ids: Record<string, string> = {};

  beforeAll(async () => {
    await db.execute(sql`truncate companies, sources, jobs cascade`);
    const [acme, globex] = await db
      .insert(companies)
      .values([
        {
          name: "Acme",
          domain: "acme.example",
          atsType: "greenhouse",
          atsSlug: "acme",
          verifiedAt: NOW,
        },
        {
          name: "Globex",
          domain: "globex.example",
          atsType: "lever",
          atsSlug: "globex",
          industry: "retail",
        },
      ])
      .returning();
    const [s1, s2] = await db
      .insert(sources)
      .values([
        { kind: "ats", name: "greenhouse:acme", companyId: acme!.id },
        { kind: "ats", name: "lever:globex", companyId: globex!.id },
      ])
      .returning();
    let n = 0;
    const job = (
      company: typeof acme,
      source: typeof s1,
      title: string,
      extra: Partial<typeof jobs.$inferInsert> = {},
    ) => ({
      companyId: company!.id,
      sourceId: source!.id,
      externalId: String(++n),
      title,
      normalizedTitle: title
        .toLowerCase()
        .replace(/[^a-z0-9+#]+/g, " ")
        .trim(),
      descriptionHtml: `<p>${title}</p>`,
      descriptionText: `${title}. ${extra.descriptionText ?? ""}`,
      applyUrl: `https://example.com/apply/${n}`,
      fingerprint: `fp-${n}`,
      postedAt: daysAgo(n),
      ...extra,
    });
    const rows = await db
      .insert(jobs)
      .values([
        job(acme, s1, "Senior Backend Engineer", {
          location: "New York, NY",
          remoteType: "hybrid",
          seniority: "senior",
          salaryMin: 180000,
          salaryMax: 220000,
          salaryCurrency: "USD",
          salaryPeriod: "year",
          descriptionText: "Go, Postgres and Kafka.",
          visaSponsorship: "yes",
          category: "software",
        }),
        job(acme, s1, "Frontend Engineer", {
          location: "Remote (US)",
          remoteType: "remote",
          seniority: "mid",
          postedAt: daysAgo(2.5),
          descriptionText: "React and TypeScript.",
          visaSponsorship: "no",
        }),
        job(globex, s2, "Data Analyst", {
          location: "Austin, TX",
          remoteType: "onsite",
          seniority: "entry",
          salaryMin: 40,
          salaryMax: 55,
          salaryCurrency: "USD",
          salaryPeriod: "hour",
          descriptionText: "SQL and Tableau.",
          category: "data",
        }),
        job(globex, s2, "Product Designer", {
          location: "London, UK",
          remoteType: "hybrid",
          salaryMin: 70000,
          salaryMax: 90000,
          salaryCurrency: "GBP",
          salaryPeriod: "year",
        }),
        // Same role listed twice on one board: one fingerprint, shown once.
        job(globex, s2, "Staff Engineer, Platform", {
          location: "Remote",
          remoteType: "remote",
          seniority: "staff",
          fingerprint: "dup",
          postedAt: daysAgo(3),
        }),
        job(globex, s2, "Staff Engineer, Platform", {
          location: "Remote",
          remoteType: "remote",
          seniority: "staff",
          fingerprint: "dup",
          postedAt: daysAgo(2),
        }),
        // Hidden: closed, and stale (> 120 days).
        job(acme, s1, "Closed Engineer Role", { closedAt: daysAgo(1) }),
        job(acme, s1, "Ancient Engineer Role", { postedAt: daysAgo(200) }),
        // No posted date: still listed, sorts last by date.
        job(acme, s1, "Support Specialist 100% wfh", { postedAt: null, location: "Remote_US" }),
      ])
      .returning({ id: jobs.id, title: jobs.title, postedAt: jobs.postedAt });
    for (const r of rows) ids[r.title] = r.id;
  });

  it("lists open, non-stale jobs newest first, once per fingerprint", async () => {
    const r = await search("");
    expect(r.jobs.map((j) => j.title)).toEqual([
      "Senior Backend Engineer",
      "Staff Engineer, Platform",
      "Frontend Engineer",
      "Data Analyst",
      "Product Designer",
      "Support Specialist 100% wfh",
    ]);
    expect(r).toMatchObject({ total: 6, page: 1, pageCount: 1 });
    expect(r.jobs[0]).toMatchObject({
      companyName: "Acme",
      companyDomain: "acme.example",
      salaryMin: 180000,
    });
    expect(r.jobs[0]!.postedAt).toBeInstanceOf(Date);
    expect(typeof r.tookMs).toBe("number");
  });

  it("matches keywords in titles and descriptions, and typos in titles", async () => {
    expect(await titles("q=engineer")).toEqual(
      expect.arrayContaining([
        "Senior Backend Engineer",
        "Frontend Engineer",
        "Staff Engineer, Platform",
      ]),
    );
    expect(await titles("q=engineer")).not.toContain("Closed Engineer Role");
    expect(await titles("q=postgres")).toEqual(["Senior Backend Engineer"]);
    expect(await titles("q=data+analist")).toEqual(["Data Analyst"]);
    expect((await titles("q=backend+engineer"))[0]).toBe("Senior Backend Engineer");
  });

  it("finds jobs by skills alone, and ranks keyword matches by the skills they mention", async () => {
    expect((await titles("skills=react,tableau")).sort()).toEqual([
      "Data Analyst",
      "Frontend Engineer",
    ]);
    const ranked = await titles("q=engineer&skills=go,kafka");
    expect(ranked[0]).toBe("Senior Backend Engineer");
    expect(ranked).toHaveLength(3);
    // Skills don't narrow a keyword search.
    expect((await search("q=engineer&skills=rust")).total).toBe((await search("q=engineer")).total);
  });

  it("counts open roles per skill, and those that also mention a paired term", async () => {
    const d = await skillDemand(db, ["kafka", "sql", "rust"], ["tableau", "llm"], NOW);
    expect(d.get("kafka")).toEqual({ jobs: 1, withPair: 0 });
    expect(d.get("sql")).toEqual({ jobs: 1, withPair: 1 });
    expect(d.get("rust")).toEqual({ jobs: 0, withPair: 0 });
    expect((await skillDemand(db, [], ["llm"], NOW)).size).toBe(0);
  });

  it("filters by location text, escaping LIKE wildcards, and 'remote' as a location", async () => {
    expect(await titles("l=austin")).toEqual(["Data Analyst"]);
    expect(await titles("l=100%25")).toEqual([]);
    expect(await titles("l=Remote_US")).toEqual(["Support Specialist 100% wfh"]);
    expect(await titles("l=remote")).toEqual(["Staff Engineer, Platform", "Frontend Engineer"]);
  });

  it("filters by work arrangement, seniority, company and posted date", async () => {
    expect(await titles("remote=hybrid")).toEqual(["Senior Backend Engineer", "Product Designer"]);
    expect(await titles("remote=hybrid,onsite&seniority=entry")).toEqual(["Data Analyst"]);
    expect(await titles("company=GLOBEX.example&seniority=staff")).toEqual([
      "Staff Engineer, Platform",
    ]);
    expect(await titles("posted=1")).toEqual(["Senior Backend Engineer"]);
  });

  it("filters by listed pay and by an annual USD floor, annualizing hourly pay", async () => {
    expect(await titles("paid=1")).toEqual([
      "Senior Backend Engineer",
      "Data Analyst",
      "Product Designer",
    ]);
    // $55/hour ≈ $114K a year; GBP jobs never match a USD floor.
    expect(await titles("salary=100000")).toEqual(["Senior Backend Engineer", "Data Analyst"]);
    expect(await titles("salary=200000")).toEqual(["Senior Backend Engineer"]);
  });

  it("filters by field, company industry and hourly pay, with counts for each", async () => {
    expect(await titles("category=software")).toEqual(["Senior Backend Engineer"]);
    expect(await titles("category=software,data&sort=newest")).toEqual([
      "Senior Backend Engineer",
      "Data Analyst",
    ]);
    expect(await titles("industry=retail&category=data")).toEqual(["Data Analyst"]);
    expect(await titles("industry=retail&category=software")).toEqual([]);
    expect(await titles("hourly=1")).toEqual(["Data Analyst"]);
    const facets = await searchFacets(db, parseSearchParams({ category: "software" }), NOW);
    // A facet ignores its own filter, so the other fields still show their counts.
    expect(facets.category).toMatchObject({ software: 1, data: 1 });
    expect(facets.hourly).toBe(0);
    const byIndustry = await searchFacets(db, parseSearchParams({ industry: "retail" }), NOW);
    expect(byIndustry.industry.retail).toBeGreaterThanOrEqual(2);
    expect(Object.keys(byIndustry.industry)).not.toContain("null"); // unknown isn't an option
    expect(byIndustry.hourly).toBe(1);
    const job = await getJob(db, ids["Data Analyst"]!);
    expect(job).toMatchObject({ category: "data", companyIndustry: "retail" });
  });

  it("filters to jobs that sponsor visas, and returns what each listing says", async () => {
    expect(await titles("visa=1")).toEqual(["Senior Backend Engineer"]);
    expect(await titles("visa=1&remote=remote")).toEqual([]);
    const byTitle = new Map((await search("")).jobs.map((j) => [j.title, j.visaSponsorship]));
    expect(byTitle.get("Frontend Engineer")).toBe("no");
    expect(byTitle.get("Data Analyst")).toBe("unknown");
    expect((await getJob(db, ids["Senior Backend Engineer"]!))?.visaSponsorship).toBe("yes");
  });

  it("sorts by salary and paginates", async () => {
    expect((await titles("sort=salary")).slice(0, 3)).toEqual([
      "Senior Backend Engineer",
      "Data Analyst",
      "Product Designer",
    ]);
    const past = await search("page=3");
    expect(past).toMatchObject({ jobs: [], total: 6, page: 3 });
    expect(await countJobs(db, parseSearchParams({ q: "engineer" }), NOW)).toBe(3);
  });

  it("gets a job with its company and source, open or closed", async () => {
    const job = await getJob(db, ids["Senior Backend Engineer"]!);
    expect(job).toMatchObject({
      companyName: "Acme",
      companyVerified: true,
      sourceKind: "ats",
      sourceName: "greenhouse:acme",
      closedAt: null,
    });
    expect((await getJob(db, ids["Closed Engineer Role"]!))?.closedAt).toBeInstanceOf(Date);
    expect(await getJob(db, "not-a-uuid")).toBeNull();
    expect(await getJob(db, "00000000-0000-4000-8000-000000000000")).toBeNull();
  });

  it("gets companies and board stats", async () => {
    expect(await getCompany(db, "ACME.example", NOW)).toMatchObject({
      name: "Acme",
      verified: true,
      openJobs: 3,
    });
    expect(await getCompany(db, "nope.example", NOW)).toBeNull();
    expect((await listCompanies(db, 10, NOW)).map((c) => [c.domain, c.openJobs])).toEqual([
      ["acme.example", 3],
      ["globex.example", 3],
    ]);
    expect(await boardStats(db, NOW)).toEqual({ jobs: 6, companies: 2, salaryShare: 0.5 });
  });

  it("matches titles only for landing pages", async () => {
    const p = { ...parseSearchParams({ q: '"engineer"' }), titleOnly: true as const };
    const r = await searchJobs(db, p, NOW);
    expect(r.jobs.map((j) => j.title).sort()).toEqual([
      "Frontend Engineer",
      "Senior Backend Engineer",
      "Staff Engineer, Platform",
    ]);
    // Description-only matches are excluded: "Kafka" appears only in a description.
    expect(
      (await searchJobs(db, { ...parseSearchParams({ q: "kafka" }), titleOnly: true }, NOW)).total,
    ).toBe(0);
    expect(parseSearchParams({ titleOnly: "true" }).titleOnly).toBeUndefined();
  });

  it("summarizes USD pay, annualized, and ranks hiring companies", async () => {
    // USD midpoints: $200K (backend) and $47.50/h × 2080 = $98,800 (analyst); GBP is excluded.
    expect(await salaryStats(db, parseSearchParams({}), NOW)).toEqual({
      count: 2,
      median: 149400,
      p25: 124100,
      p75: 174700,
    });
    expect(await salaryStats(db, parseSearchParams({ q: "designer" }), NOW)).toEqual({
      count: 0,
      median: null,
      p25: null,
      p75: null,
    });
    expect(await topCompanies(db, parseSearchParams({}), 1, NOW)).toEqual([
      { name: "Acme", domain: "acme.example", jobs: 3 },
    ]);
  });

  it("lists open, non-stale jobs for the sitemap, once per fingerprint", async () => {
    const rows = await jobsForSitemap(db, 100, NOW);
    expect(rows).toHaveLength(6);
    expect(rows.map((r) => r.title)).not.toContain("Closed Engineer Role");
    expect(typeof rows[0]?.id).toBe("string");
    expect(typeof rows[0]?.companyName).toBe("string");
  });
  it("counts matches per filter option, leaving each facet's own filter out", async () => {
    const facets = (qs: string) =>
      searchFacets(db, parseSearchParams(new URLSearchParams(qs)), NOW);
    const all = await facets("");
    expect(all.remote).toMatchObject({ hybrid: 2, remote: 2, onsite: 1 });
    expect(all.seniority).toMatchObject({ senior: 1, staff: 1, entry: 1, mid: 1 });
    expect(all.paid).toBe(3);
    expect(all.visa).toBe(1);
    // $55 an hour is $114,400 a year; GBP pay never counts toward a USD floor.
    expect(all.salary).toMatchObject({ "100000": 2, "150000": 1, "250000": 0 });
    expect(all.posted["30"]).toBe(5);
    // Picking hybrid narrows the other facets but not the remote options themselves.
    const hybrid = await facets("remote=hybrid");
    expect(hybrid.remote).toEqual(all.remote);
    expect(hybrid.seniority).toEqual({ senior: 1, unknown: 1 });
    expect(hybrid.paid).toBe(2);
  });

  it("finds similar open roles at other companies", async () => {
    const similar = await similarJobs(
      db,
      { id: "x", title: "Staff Engineer", seniority: "staff", companyDomain: "acme.example" },
      4,
      NOW,
    );
    expect(similar.map((j) => j.title)).toEqual(["Staff Engineer, Platform"]);
    expect(similar[0]!.postedAt).toBeInstanceOf(Date);
    const fromGlobex = await similarJobs(
      db,
      { id: "x", title: "Staff Engineer", seniority: "staff", companyDomain: "globex.example" },
      4,
      NOW,
    );
    expect(fromGlobex.every((j) => j.companyDomain !== "globex.example")).toBe(true);
  });

  it("lists companies with open-role stats, filtered by name", async () => {
    const all = await companyDirectory(db, {}, NOW);
    expect(all.map((c) => [c.name, c.openJobs, c.withPay])).toEqual([
      ["Acme", 3, 1],
      ["Globex", 3, 2],
    ]);
    expect(all[0]).toMatchObject({ verified: true, remoteJobs: 1 });
    expect(all[0]!.titles).toHaveLength(3);
    expect((await companyDirectory(db, { q: "glob" }, NOW)).map((c) => c.name)).toEqual(["Globex"]);
    expect((await companyDirectory(db, { q: "100%" }, NOW)).length).toBe(0);
  });
});

describe.skipIf(!testDb)("since", () => {
  it("keeps only jobs first seen after a moment, and ignores it in URLs", async () => {
    const db = testDb!.db;
    const all = await searchJobs(db, parseSearchParams({}), NOW);
    const future = await searchJobs(
      db,
      { ...parseSearchParams({}), since: new Date(Date.now() + 60_000) },
      NOW,
    );
    expect(all.total).toBeGreaterThan(0);
    expect(future.total).toBe(0);
    expect(parseSearchParams({ since: "2020-01-01" }).since).toBeUndefined();
  });
});

describe.skipIf(!testDb)("listing visibility", () => {
  it("leaves out removed jobs and direct posts that aren't approved", async () => {
    const db = testDb!.db;
    const [any] = await db.select().from(jobs).limit(1);
    const base = {
      ...any!,
      id: undefined,
      title: "Zebra Wrangler",
      normalizedTitle: "zebra wrangler",
      descriptionText: "zebra",
      postedAt: NOW,
      closedAt: null,
    };
    delete (base as { searchVector?: unknown }).searchVector;
    const rows = await db
      .insert(jobs)
      .values([
        { ...base, externalId: "v1", fingerprint: "v1", reviewStatus: "pending" as const },
        { ...base, externalId: "v2", fingerprint: "v2", reviewStatus: "rejected" as const },
        { ...base, externalId: "v3", fingerprint: "v3", hiddenAt: NOW },
        { ...base, externalId: "v4", fingerprint: "v4", reviewStatus: "approved" as const },
      ])
      .returning({ id: jobs.id });
    try {
      const found = await searchJobs(db, parseSearchParams({ q: "zebra" }), NOW);
      expect(found.total).toBe(1);
      expect((await getJob(db, rows[0]!.id))?.reviewStatus).toBe("pending");
      expect((await getJob(db, rows[2]!.id))?.hiddenAt).toEqual(NOW);
    } finally {
      await db.execute(sql`delete from jobs where external_id in ('v1','v2','v3','v4')`);
    }
  });
});
