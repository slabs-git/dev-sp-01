import { companies, jobs, sources } from "@samepath/db";
import { and, eq, isNull } from "drizzle-orm";
import { createTestDb } from "@samepath/db/testing";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { companyPace, reopenedAfter } from "../src/index.js";

const url = process.env.DATABASE_URL;
if (!url && process.env.CI) throw new Error("DATABASE_URL must be set in CI");
const testDb = url ? await createTestDb("search_pace") : undefined;
afterAll(() => testDb?.close());

const NOW = new Date("2026-12-22T12:00:00Z");
const daysAgo = (d: number) => new Date(NOW.getTime() - d * 86_400_000);

describe.skipIf(!testDb)("companyPace", () => {
  const db = testDb!.db;
  let fernwood = "";
  let quiet = "";

  beforeAll(async () => {
    await db.execute(sql`truncate companies, sources, jobs cascade`);
    const [a, b] = await db
      .insert(companies)
      .values([
        { name: "Fernwood", domain: "fernwood.example" },
        { name: "Quiet", domain: "quiet.example" },
      ])
      .returning();
    fernwood = a!.id;
    quiet = b!.id;
    const [src] = await db.insert(sources).values({ kind: "direct", name: "direct" }).returning();
    let n = 0;
    const job = (title: string, extra: Partial<typeof jobs.$inferInsert> = {}) => ({
      companyId: fernwood,
      sourceId: src!.id,
      externalId: String(++n),
      title,
      normalizedTitle: title.toLowerCase(),
      descriptionHtml: "",
      descriptionText: "",
      applyUrl: "https://example.com",
      fingerprint: `f${n}`,
      ...extra,
    });
    await db.insert(jobs).values([
      job("Backend Engineer", { firstSeenAt: daysAgo(3), postedAt: daysAgo(3) }),
      job("Designer", { firstSeenAt: daysAgo(40), postedAt: daysAgo(64) }),
      job("Analyst", { firstSeenAt: daysAgo(10) }),
      // Closed 20 days ago, same title as an open role: that role reopened.
      job("Backend Engineer", { firstSeenAt: daysAgo(120), closedAt: daysAgo(20) }),
      // Closed too long ago to count.
      job("Designer", { firstSeenAt: daysAgo(300), closedAt: daysAgo(200) }),
      // Not counted: hidden, stale, or another company's.
      job("Hidden", { firstSeenAt: daysAgo(1), hiddenAt: daysAgo(1) }),
      job("Ancient", { firstSeenAt: daysAgo(400), postedAt: daysAgo(400) }),
    ]);
  });

  it("counts new roles, the longest-open role and roles that reopened", async () => {
    expect(await companyPace(db, fernwood, NOW)).toEqual({
      newIn30Days: 2,
      longestOpenDays: 64,
      reopened: 1,
    });
  });

  it("is empty for a company with no open roles", async () => {
    expect(await companyPace(db, quiet, NOW)).toEqual({
      newIn30Days: 0,
      longestOpenDays: null,
      reopened: 0,
    });
  });
});

describe.skipIf(!testDb)("reopenedAfter", () => {
  const db = testDb!.db;
  const openNamed = async (title: string) =>
    (
      await db
        .select({ id: jobs.id })
        .from(jobs)
        .where(and(eq(jobs.title, title), isNull(jobs.closedAt), isNull(jobs.hiddenAt)))
    )[0]!.id;

  it("dates the last close of the same role in the last 90 days", async () => {
    expect(await reopenedAfter(db, await openNamed("Backend Engineer"), NOW)).toEqual(daysAgo(20));
  });

  it("ignores older closes, new titles, closed roles and bad ids", async () => {
    expect(await reopenedAfter(db, await openNamed("Designer"), NOW)).toBeNull();
    expect(await reopenedAfter(db, await openNamed("Analyst"), NOW)).toBeNull();
    const [closed] = await db.select({ id: jobs.id }).from(jobs).where(eq(jobs.externalId, "4"));
    expect(await reopenedAfter(db, closed!.id, NOW)).toBeNull();
    expect(await reopenedAfter(db, "nope", NOW)).toBeNull();
  });
});
