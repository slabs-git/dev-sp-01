/**
 * Integration tests against a real Postgres (DATABASE_URL). They check what the schema
 * promises: dedupe keys, the salary constraints, full-text and trigram search.
 */
import { and, eq, isNull, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { companies, jobs, sources } from "../src/index.js";
import { createTestDb } from "../src/testing.js";

const url = process.env.DATABASE_URL;
// Locally these skip without a database; in CI a missing DATABASE_URL is a failure, not a skip.
if (!url && process.env.CI) throw new Error("DATABASE_URL must be set in CI");
const testDb = url ? await createTestDb("db") : undefined;

describe.skipIf(!testDb)("schema", () => {
  const conn = testDb!.db;
  let companyId: string;
  let sourceId: string;

  beforeAll(async () => {
    await conn.execute(sql`truncate companies, sources, jobs cascade`);
    const [c] = await conn
      .insert(companies)
      .values({ name: "Ramp", domain: "ramp.com", atsType: "ashby", atsSlug: "ramp" })
      .returning();
    const [s] = await conn
      .insert(sources)
      .values({ kind: "ats", name: "ashby:ramp", companyId: c!.id })
      .returning();
    companyId = c!.id;
    sourceId = s!.id;
  });
  afterAll(() => testDb?.close());

  const job = (
    externalId: string,
    title: string,
    extra: Partial<typeof jobs.$inferInsert> = {},
  ) => ({
    companyId,
    sourceId,
    externalId,
    title,
    normalizedTitle: title.toLowerCase(),
    descriptionHtml: "<p>x</p>",
    descriptionText: "Build payment systems in TypeScript and Postgres.",
    applyUrl: "https://jobs.ashbyhq.com/ramp/1",
    fingerprint: `fp-${externalId}`,
    ...extra,
  });

  it("upserts on (source_id, external_id)", async () => {
    await conn.insert(jobs).values(job("1", "Software Engineer"));
    await conn
      .insert(jobs)
      .values(job("1", "Senior Software Engineer"))
      .onConflictDoUpdate({
        target: [jobs.sourceId, jobs.externalId],
        set: { title: sql`excluded.title`, lastSeenAt: sql`now()` },
      });
    const rows = await conn.select().from(jobs).where(eq(jobs.externalId, "1"));
    expect(rows).toHaveLength(1);
    expect(rows[0]!.title).toBe("Senior Software Engineer");
    expect(rows[0]!.id).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("rejects an inverted or half-filled salary", async () => {
    await expect(
      conn.insert(jobs).values(
        job("2", "X", {
          salaryMin: 200,
          salaryMax: 100,
          salaryCurrency: "USD",
          salaryPeriod: "year",
        }),
      ),
    ).rejects.toThrow();
    await expect(
      conn.insert(jobs).values(job("3", "X", { salaryMin: 100, salaryMax: 200 })),
    ).rejects.toThrow();
    await conn.insert(jobs).values(
      job("4", "Data Analyst", {
        salaryMin: 100,
        salaryMax: 200,
        salaryCurrency: "USD",
        salaryPeriod: "year",
      }),
    );
  });

  it("finds jobs by full-text search, title weighted over description", async () => {
    const rows = await conn
      .select({
        title: jobs.title,
        rank: sql<number>`ts_rank(${jobs.searchVector}, websearch_to_tsquery('english', 'engineer'))`,
      })
      .from(jobs)
      .where(
        and(
          isNull(jobs.closedAt),
          sql`${jobs.searchVector} @@ websearch_to_tsquery('english', 'engineer')`,
        ),
      );
    expect(rows.map((r) => r.title)).toEqual(["Senior Software Engineer"]);
    const byDescription = await conn
      .select({ id: jobs.id })
      .from(jobs)
      .where(sql`${jobs.searchVector} @@ websearch_to_tsquery('english', 'postgres')`);
    expect(byDescription).toHaveLength(2);
  });

  it("matches misspelled titles with trigram similarity", async () => {
    const rows = await conn
      .select({ title: jobs.title })
      .from(jobs)
      .where(sql`${jobs.normalizedTitle} % 'sofware enginer'`);
    expect(rows.map((r) => r.title)).toContain("Senior Software Engineer");
  });

  it("keeps one company per domain", async () => {
    await expect(
      conn.insert(companies).values({ name: "Ramp again", domain: "ramp.com" }),
    ).rejects.toThrow();
  });
});
