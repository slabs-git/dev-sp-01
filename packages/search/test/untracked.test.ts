import { applications, companies, jobs, sources, users } from "@samepath/db";
import { createTestDb } from "@samepath/db/testing";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { parseSearchParams, searchFacets, searchJobs, toQueryString } from "../src/index.js";

const url = process.env.DATABASE_URL;
if (!url && process.env.CI) throw new Error("DATABASE_URL must be set in CI");
const testDb = url ? await createTestDb("search_untracked") : undefined;
afterAll(() => testDb?.close());

describe("untracked param", () => {
  it("reads the flag from the URL but never whose jobs to hide", () => {
    const p = parseSearchParams({
      untracked: "1",
      trackedBy: "00000000-0000-0000-0000-000000000000",
    });
    expect(p.untracked).toBe(true);
    expect(p.trackedBy).toBeUndefined();
    expect(toQueryString({ ...p, trackedBy: "00000000-0000-0000-0000-000000000000" })).toBe(
      "?untracked=1",
    );
  });
});

describe.skipIf(!testDb)("hiding jobs the person tracks", () => {
  const db = testDb!.db;
  let alex = "";
  let sam = "";

  beforeAll(async () => {
    await db.execute(sql`truncate users, companies, sources, jobs cascade`);
    const [a, b] = await db
      .insert(users)
      .values([{ email: "alex@example.com" }, { email: "sam@example.com" }])
      .returning();
    alex = a!.id;
    sam = b!.id;
    const [co] = await db
      .insert(companies)
      .values({ name: "Fernwood", domain: "fernwood.example" })
      .returning();
    const [src] = await db.insert(sources).values({ kind: "direct", name: "direct" }).returning();
    const rows = await db
      .insert(jobs)
      .values(
        ["Backend Engineer", "Frontend Engineer", "Data Engineer"].map((title, i) => ({
          companyId: co!.id,
          sourceId: src!.id,
          externalId: String(i),
          title,
          normalizedTitle: title.toLowerCase(),
          descriptionHtml: "",
          descriptionText: "",
          applyUrl: "https://example.com",
          fingerprint: `f${i}`,
          remoteType: "remote" as const,
        })),
      )
      .returning({ id: jobs.id });
    await db.insert(applications).values({ userId: alex, jobId: rows[0]!.id });
  });

  const titles = async (p: ReturnType<typeof parseSearchParams>) =>
    (await searchJobs(db, p)).jobs.map((j) => j.title).sort();

  it("leaves out only the person's own tracked jobs, in results and counts", async () => {
    const all = parseSearchParams({ untracked: "1" });
    expect(await titles(all)).toHaveLength(3); // nobody signed in: nothing to hide
    expect(await titles({ ...all, trackedBy: alex })).toEqual([
      "Data Engineer",
      "Frontend Engineer",
    ]);
    expect(await titles({ ...all, trackedBy: sam })).toHaveLength(3);
    expect(await titles({ ...parseSearchParams({}), trackedBy: alex })).toHaveLength(3); // flag off
    expect((await searchFacets(db, { ...all, trackedBy: alex })).remote).toMatchObject({
      remote: 2,
    });
  });
});
