import { companies, events, jobs, sources, users } from "@samepath/db";
import { createTestDb } from "@samepath/db/testing";
import { sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { recentlyViewed } from "../src/index.js";

const url = process.env.DATABASE_URL;
if (!url && process.env.CI) throw new Error("DATABASE_URL must be set in CI");
const testDb = url ? await createTestDb("recent_views") : undefined;
afterAll(() => testDb?.close());

const NOW = new Date("2026-12-09T12:00:00Z");
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86_400_000);

describe.skipIf(!testDb)("recently viewed jobs", () => {
  const db = testDb!.db;
  let alex: string;
  let sam: string;
  let ids: string[];

  beforeEach(async () => {
    await db.execute(sql`truncate users, companies, sources, jobs, events cascade`);
    const [x, y] = await db
      .insert(users)
      .values([{ email: "alex@example.com" }, { email: "sam@example.com" }])
      .returning();
    alex = x!.id;
    sam = y!.id;
    const [co] = await db
      .insert(companies)
      .values({ name: "Acme", domain: "acme.example" })
      .returning();
    const [src] = await db
      .insert(sources)
      .values({ kind: "ats", name: "greenhouse:acme", companyId: co!.id })
      .returning();
    const job = (n: number, extra: Partial<typeof jobs.$inferInsert> = {}) => ({
      companyId: co!.id,
      sourceId: src!.id,
      externalId: String(n),
      title: `Job ${n}`,
      normalizedTitle: `job ${n}`,
      descriptionHtml: "",
      descriptionText: "",
      applyUrl: "https://acme.example/apply",
      fingerprint: `fp${n}`,
      ...extra,
    });
    const rows = await db
      .insert(jobs)
      .values([
        job(1),
        job(2),
        job(3),
        job(4, { closedAt: daysAgo(1) }),
        job(5, { hiddenAt: daysAgo(1) }),
        job(6, { reviewStatus: "pending" }),
      ])
      .returning({ id: jobs.id });
    ids = rows.map((r) => r.id);
  });

  it("lists open jobs once each, latest view first, only the person's own and only lately", async () => {
    const [j1, j2, j3, closed, hidden, pending] = ids as [
      string,
      string,
      string,
      string,
      string,
      string,
    ];
    await db.insert(events).values([
      { userId: alex, jobId: j1, type: "view", at: daysAgo(5) },
      { userId: alex, jobId: j2, type: "view", at: daysAgo(3) },
      { userId: alex, jobId: j1, type: "view", at: daysAgo(1) },
      { userId: alex, jobId: j3, type: "view", at: daysAgo(40) },
      { userId: alex, jobId: j3, type: "save", at: daysAgo(1) },
      { userId: alex, jobId: closed, type: "view", at: daysAgo(1) },
      { userId: alex, jobId: hidden, type: "view", at: daysAgo(1) },
      { userId: alex, jobId: pending, type: "view", at: daysAgo(1) },
      { userId: sam, jobId: j3, type: "view", at: daysAgo(1) },
      { userId: null, jobId: j3, type: "view", at: daysAgo(1) },
    ]);
    const list = await recentlyViewed(db, alex, { now: NOW });
    expect(list.map((j) => j.title)).toEqual(["Job 1", "Job 2"]);
    expect(list[0]).toMatchObject({ companyName: "Acme", viewedAt: daysAgo(1) });
    expect((await recentlyViewed(db, sam, { now: NOW })).map((j) => j.title)).toEqual(["Job 3"]);
    expect(await recentlyViewed(db, alex, { now: NOW, limit: 1 })).toHaveLength(1);
    expect(await recentlyViewed(db, "nope", { now: NOW })).toEqual([]);
  });
});
