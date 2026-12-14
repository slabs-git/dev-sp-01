import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { apiUsage, companies, companyMembers, jobs, sources, users } from "@samepath/db";
import { createTestDb } from "@samepath/db/testing";
import { sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import {
  ANONYMOUS_HOURLY,
  authenticate,
  createApiKey,
  handleMcpRequest,
  htmlToText,
  listApiKeys,
  MAX_KEYS_PER_USER,
  meter,
  monthOf,
  pruneApiUsage,
  revokeApiKey,
  setKeyPlan,
  usageFor,
} from "../src/index.js";

const url = process.env.DATABASE_URL;
if (!url && process.env.CI) throw new Error("DATABASE_URL must be set in CI");
const testDb = url ? await createTestDb("mcp") : undefined;
afterAll(() => testDb?.close());

const SITE = "https://samepath.example";

describe("htmlToText", () => {
  it("keeps line structure and drops tags and entities", () => {
    expect(htmlToText("<p>Build <b>APIs</b> &amp; tools</p><ul><li>Go</li><li>SQL</li></ul>")).toBe(
      "Build APIs & tools\n- Go\n- SQL",
    );
  });
});

describe.skipIf(!testDb)("samepath mcp", () => {
  const db = testDb!.db;
  let seeker: string;
  let employer: string;
  let jobId: string;

  /** An MCP client talking to handleMcpRequest in-process, as a remote client would over HTTP. */
  async function connect(opts: { key?: string; ip?: string } = {}) {
    const transport = new StreamableHTTPClientTransport(new URL(`${SITE}/api/mcp`), {
      ...(opts.key ? { requestInit: { headers: { authorization: `Bearer ${opts.key}` } } } : {}),
      fetch: (input, init) =>
        handleMcpRequest(new Request(input, init), {
          db,
          ip: opts.ip ?? "203.0.113.9",
          siteUrl: SITE,
        }),
    });
    const client = new Client({ name: "test", version: "1.0.0" });
    await client.connect(transport);
    return client;
  }

  const data = (r: Awaited<ReturnType<Client["callTool"]>>) =>
    JSON.parse((r.content as { type: string; text: string }[])[0]!.text) as Record<string, unknown>;

  beforeEach(async () => {
    await db.execute(sql`truncate users, companies, sources, jobs, api_usage cascade`);
    const [s, e] = await db
      .insert(users)
      .values([{ email: "sam@seeker.example" }, { email: "jo@acme.example" }])
      .returning();
    seeker = s!.id;
    employer = e!.id;
    const [c] = await db
      .insert(companies)
      .values({ name: "Acme", domain: "acme.example" })
      .returning();
    await db.insert(companyMembers).values({ companyId: c!.id, userId: employer, role: "owner" });
    const [src] = await db
      .insert(sources)
      .values({ kind: "ats", name: "greenhouse:acme", companyId: c!.id })
      .returning();
    const [j] = await db
      .insert(jobs)
      .values({
        companyId: c!.id,
        sourceId: src!.id,
        externalId: "1",
        title: "Senior Go Engineer",
        normalizedTitle: "senior go engineer",
        descriptionHtml: "<p>Build payment APIs in <b>Go</b> and Postgres.</p>",
        descriptionText: "Build payment APIs in Go and Postgres.",
        applyUrl: "https://acme.example/apply",
        fingerprint: "fp1",
        remoteType: "remote",
        seniority: "senior",
        salaryMin: 180_000,
        salaryMax: 220_000,
        salaryCurrency: "USD",
        salaryPeriod: "year",
        postedAt: new Date(),
      })
      .returning();
    jobId = j!.id;
  });

  it("serves public tools without a key, and hides member and employer tools", async () => {
    const client = await connect();
    const names = (await client.listTools()).tools.map((t) => t.name);
    expect(names).toEqual(
      expect.arrayContaining(["search_jobs", "get_job", "salary_insights", "get_company"]),
    );
    expect(names).not.toContain("save_job");
    expect(names).not.toContain("employer_listings");

    const found = data(await client.callTool({ name: "search_jobs", arguments: { query: "go" } }));
    expect(found.total).toBe(1);
    const [job] = found.jobs as { id: string; url: string; salary: string }[];
    expect(job!.url).toBe(`${SITE}/jobs/${jobId}/senior-go-engineer-acme`);
    expect(job!.salary).toContain("180");

    const detail = data(await client.callTool({ name: "get_job", arguments: { job_id: jobId } }));
    expect(detail.description).toBe("Build payment APIs in Go and Postgres.");

    const company = data(
      await client.callTool({ name: "get_company", arguments: { domain: "ACME.example" } }),
    );
    expect(company.openJobs).toBe(1);

    const pay = data(
      await client.callTool({ name: "salary_insights", arguments: { query: "go engineer" } }),
    );
    expect(pay.medianUsd).toBe(200_000);

    const missing = await client.callTool({
      name: "get_job",
      arguments: { job_id: "00000000-0000-4000-8000-000000000000" },
    });
    expect(missing.isError).toBe(true);
    await client.close();
  });

  it("covers the other public tools and their misses", async () => {
    const [job] = await db.select().from(jobs);
    const [beta] = await db
      .insert(companies)
      .values({ name: "Beta", domain: "beta.example" })
      .returning();
    const [betaSrc] = await db
      .insert(sources)
      .values({ kind: "ats", name: "lever:beta", companyId: beta!.id })
      .returning();
    await db.insert(jobs).values({
      ...job!,
      id: undefined,
      companyId: beta!.id,
      sourceId: betaSrc!.id,
      externalId: "2",
      title: "Staff Go Engineer",
      normalizedTitle: "staff go engineer",
      fingerprint: "fp2",
      salaryMin: null,
      salaryMax: null,
      salaryCurrency: null,
      salaryPeriod: null,
      postedAt: null,
    } as typeof jobs.$inferInsert);
    const client = await connect();
    const similar = data(
      await client.callTool({ name: "similar_jobs", arguments: { job_id: jobId, limit: 3 } }),
    );
    expect(similar.jobs).toEqual([
      expect.objectContaining({ title: "Staff Go Engineer", salary: null, postedAt: null }),
    ]);
    const gone = await client.callTool({
      name: "similar_jobs",
      arguments: { job_id: "00000000-0000-4000-8000-000000000000" },
    });
    expect(gone.isError).toBe(true);
    const cos = data(
      await client.callTool({
        name: "search_companies",
        arguments: { query: "acme", sort: "name", limit: 5 },
      }),
    );
    expect(cos.companies).toEqual([
      expect.objectContaining({ domain: "acme.example", url: `${SITE}/companies/acme.example` }),
    ]);
    const all = data(await client.callTool({ name: "search_companies", arguments: {} }));
    expect((all.companies as unknown[]).length).toBe(2);
    const nope = await client.callTool({
      name: "get_company",
      arguments: { domain: "nope.example" },
    });
    expect(nope.isError).toBe(true);
    const filtered = data(
      await client.callTool({
        name: "search_jobs",
        arguments: {
          query: "engineer",
          location: "anywhere",
          remote: ["remote"],
          seniority: ["senior"],
          min_salary_usd: 150_000,
          only_with_salary: true,
          posted_within_days: "30",
          visa_sponsorship: false,
          company_domain: "acme.example",
          sort: "salary",
          page: 1,
        },
      }),
    );
    expect(filtered.understood).toEqual([]);
  });

  it("tells anonymous callers over the hourly allowance to get a key", async () => {
    const now = new Date();
    await db.insert(apiUsage).values({
      subject: `ip:7.7.7.7:${now.toISOString().slice(0, 13)}`,
      month: monthOf(now),
      tool: "search_jobs",
      calls: ANONYMOUS_HOURLY,
    });
    const client = await connect({ ip: "7.7.7.7" });
    const r = await client.callTool({ name: "search_jobs", arguments: {} });
    expect(r.isError).toBe(true);
    expect(JSON.stringify(r.content)).toContain(`${SITE}/account#api-keys`);
  });

  it("reads a plain-language query into filters", async () => {
    const client = await connect();
    const r = data(
      await client.callTool({
        name: "search_jobs",
        arguments: { query: "senior remote go jobs over $250k" },
      }),
    );
    expect((r.understood as string[]).length).toBeGreaterThan(0);
    expect(r.total).toBe(0); // the only job tops out at $220K
  });

  it("issues, authenticates, lists and revokes keys", async () => {
    const made = await createApiKey(db, seeker, "  Claude   desktop ");
    if (!made.ok) throw new Error("no key");
    expect(made.token).toMatch(/^sp_[A-Za-z0-9_-]{43}$/);
    const [listed] = await listApiKeys(db, seeker);
    expect(listed).toMatchObject({
      name: "Claude desktop",
      plan: "free",
      prefix: made.token.slice(0, 10),
    });
    expect(JSON.stringify(listed)).not.toContain(made.token);

    const caller = await authenticate(db, made.token);
    expect(caller).toMatchObject({ userId: seeker, plan: "free", monthlyQuota: 1_000 });
    expect(await authenticate(db, "sp_nope")).toBeNull();

    expect(await revokeApiKey(db, employer, made.id)).toBe(false); // not theirs
    expect(await revokeApiKey(db, seeker, made.id)).toBe(true);
    expect(await authenticate(db, made.token)).toBeNull();
    expect(await listApiKeys(db, seeker)).toEqual([]);
  });

  it("caps how many keys one person holds", async () => {
    for (let i = 0; i < MAX_KEYS_PER_USER; i++) await createApiKey(db, seeker, `k${i}`);
    expect(await createApiKey(db, seeker, "one more")).toEqual({ ok: false, error: "too_many" });
  });

  it("rejects a bad key with 401 rather than falling back to anonymous", async () => {
    const res = await handleMcpRequest(
      new Request(`${SITE}/api/mcp?key=sp_${"x".repeat(43)}`, { method: "POST", body: "{}" }),
      { db, ip: "1.1.1.1", siteUrl: SITE },
    );
    expect(res.status).toBe(401);
    const get = await handleMcpRequest(new Request(`${SITE}/api/mcp`), {
      db,
      ip: "1.1.1.1",
      siteUrl: SITE,
    });
    expect(get.status).toBe(405);
  });

  it("gives a key its owner's saved jobs and meters every call", async () => {
    const made = await createApiKey(db, seeker, "mine");
    if (!made.ok) throw new Error("no key");
    const client = await connect({ key: made.token });
    expect((await client.listTools()).tools.map((t) => t.name)).not.toContain("employer_listings");

    expect(data(await client.callTool({ name: "save_job", arguments: { job_id: jobId } }))).toEqual(
      {
        saved: true,
      },
    );
    const saved = data(await client.callTool({ name: "list_saved_jobs", arguments: {} }));
    expect((saved.jobs as { id: string }[]).map((j) => j.id)).toEqual([jobId]);
    await client.callTool({ name: "save_job", arguments: { job_id: jobId, saved: false } });
    const bad = await client.callTool({
      name: "save_job",
      arguments: { job_id: "00000000-0000-4000-8000-000000000000" },
    });
    expect(bad.isError).toBe(true);

    const usage = data(await client.callTool({ name: "account_usage", arguments: {} }));
    expect(usage).toMatchObject({ plan: "Free", monthlyQuota: 1_000, usedThisMonth: 5 });
    expect(usage.byTool).toEqual({ save_job: 3, list_saved_jobs: 1, account_usage: 1 });
  });

  it("stops a key at its monthly quota and tells the caller how to upgrade", async () => {
    const made = await createApiKey(db, seeker, "tiny");
    if (!made.ok) throw new Error("no key");
    await setKeyPlan(db, made.id, "developer", 2);
    const client = await connect({ key: made.token });
    await client.callTool({ name: "search_jobs", arguments: {} });
    await client.callTool({ name: "search_jobs", arguments: {} });
    const third = await client.callTool({ name: "search_jobs", arguments: {} });
    expect(third.isError).toBe(true);
    expect(JSON.stringify(third.content)).toContain("Developer plan");
    expect((await usageFor(db, made.id)).total).toBe(2);
  });

  it("limits anonymous callers per IP and hour, and prunes old hourly buckets", async () => {
    const now = new Date("2026-12-01T10:30:00Z");
    const anon = { keyId: null, userId: null, plan: "anonymous" as const, monthlyQuota: 0 };
    for (let i = 0; i < ANONYMOUS_HOURLY; i++) {
      expect((await meter(db, anon, "9.9.9.9", "search_jobs", now)).ok).toBe(true);
    }
    expect(await meter(db, anon, "9.9.9.9", "search_jobs", now)).toMatchObject({
      ok: false,
      per: "hour",
    });
    expect((await meter(db, anon, "8.8.8.8", "search_jobs", now)).ok).toBe(true);
    const nextHour = new Date("2026-12-01T11:00:00Z");
    expect((await meter(db, anon, "9.9.9.9", "search_jobs", nextHour)).ok).toBe(true);

    expect(await pruneApiUsage(db, new Date("2026-12-02T11:30:00Z"))).toBe(2);
    const left = await db.select().from(apiUsage);
    expect(left.map((r) => r.subject)).toEqual(["ip:9.9.9.9:2026-12-01T11"]);
    expect(left[0]!.month).toBe(monthOf(now));
  });

  it("gives employer keys their own company's listings only", async () => {
    const mine = await createApiKey(db, employer, "seat");
    const theirs = await createApiKey(db, seeker, "fake seat");
    if (!mine.ok || !theirs.ok) throw new Error("no key");
    await setKeyPlan(db, mine.id, "employer");
    await setKeyPlan(db, theirs.id, "employer");

    const client = await connect({ key: mine.token });
    expect((await client.listTools()).tools.map((t) => t.name)).toContain(
      "employer_match_candidates",
    );
    const listings = data(await client.callTool({ name: "employer_listings", arguments: {} }));
    const [acme] = listings.companies as { domain: string; listings: { id: string }[] }[];
    expect(acme!.domain).toBe("acme.example");
    expect(acme!.listings.map((l) => l.id)).toEqual([jobId]);
    const one = data(
      await client.callTool({
        name: "employer_listings",
        arguments: { company_domain: "ACME.example" },
      }),
    );
    expect((one.companies as unknown[]).length).toBe(1);
    const insights = await client.callTool({
      name: "employer_job_insights",
      arguments: { job_id: jobId },
    });
    expect(insights.isError).toBeFalsy();
    const matches = await client.callTool({
      name: "employer_match_candidates",
      arguments: { job_id: jobId },
    });
    expect(matches.isError).toBeFalsy();

    // An employer plan alone isn't enough: the owner must belong to the company.
    const other = await connect({ key: theirs.token });
    expect((await other.callTool({ name: "employer_listings", arguments: {} })).isError).toBe(true);
    const peek = await other.callTool({
      name: "employer_job_insights",
      arguments: { job_id: jobId },
    });
    expect(peek.isError).toBe(true);
  });
});
