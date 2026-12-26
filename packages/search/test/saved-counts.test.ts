import { companies, jobs, sources } from "@samepath/db";
import { createTestDb } from "@samepath/db/testing";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { parseSearchParams, savedSearchCounts } from "../src/index.js";

const url = process.env.DATABASE_URL;
if (!url && process.env.CI) throw new Error("DATABASE_URL must be set in CI");
const testDb = url ? await createTestDb("search_saved_counts") : undefined;
afterAll(() => testDb?.close());

const NOW = new Date("2026-12-26T12:00:00Z");
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86_400_000);

describe.skipIf(!testDb)("savedSearchCounts", () => {
  const db = testDb!.db;

  beforeAll(async () => {
    await db.execute(sql`truncate companies, sources, jobs cascade`);
    const [co] = await db
      .insert(companies)
      .values({ name: "Fernwood", domain: "fernwood.example" })
      .returning();
    const [src] = await db.insert(sources).values({ kind: "direct", name: "direct" }).returning();
    const rows: [string, number][] = [
      ["Backend Engineer", 2],
      ["Data Engineer", 5],
      ["Platform Engineer", 20],
      ["Product Designer", 1],
    ];
    await db.insert(jobs).values(
      rows.map(([title, age], i) => ({
        companyId: co!.id,
        sourceId: src!.id,
        externalId: String(i),
        title,
        normalizedTitle: title.toLowerCase(),
        descriptionHtml: "",
        descriptionText: "",
        applyUrl: "https://example.com",
        fingerprint: `f${i}`,
        postedAt: daysAgo(age),
        firstSeenAt: daysAgo(age),
      })),
    );
  });

  it("counts every open match and the ones posted this week", async () => {
    expect(await savedSearchCounts(db, parseSearchParams({ q: "engineer" }), NOW)).toEqual({
      total: 3,
      fresh: 2,
    });
    expect(
      await savedSearchCounts(db, parseSearchParams({ q: "engineer", posted: "30" }), NOW),
    ).toEqual({ total: 3, fresh: 2 });
  });

  it("skips the weekly count when the search is already a week or narrower", async () => {
    expect(
      await savedSearchCounts(db, parseSearchParams({ q: "engineer", posted: "7" }), NOW),
    ).toEqual({ total: 2, fresh: null });
    expect(await savedSearchCounts(db, parseSearchParams({ q: "nurse" }), NOW)).toEqual({
      total: 0,
      fresh: 0,
    });
  });
});
