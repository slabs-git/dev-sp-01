import { companies, events, hiddenCompanies, jobs, sources, users } from "@samepath/db";
import { createTestDb } from "@samepath/db/testing";
import { sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import {
  companyMoments,
  jobSummariesByIds,
  recentJobsWithText,
  trendingJobs,
} from "../src/index.js";

const url = process.env.DATABASE_URL;
if (!url && process.env.CI) throw new Error("DATABASE_URL must be set in CI");
const testDb = url ? await createTestDb("search_feed") : undefined;
afterAll(() => testDb?.close());

const NOW = new Date("2026-11-28T12:00:00Z");
const DAY = 86_400_000;

describe.skipIf(!testDb)("feed queries", () => {
  const db = testDb!.db;
  const ids: Record<string, string> = {};

  beforeEach(async () => {
    await db.execute(sql`truncate users, companies, sources, jobs cascade`);
    const [c, d] = await db
      .insert(companies)
      .values([
        { name: "Fernwood Labs", domain: "fernwood.example", verifiedAt: NOW },
        { name: "Ochre", domain: "ochre.example" },
      ])
      .returning();
    const [s] = await db
      .insert(sources)
      .values({ kind: "ats", name: "gh:f", companyId: c!.id })
      .returning();
    const [s2] = await db
      .insert(sources)
      .values({ kind: "ats", name: "gh:o", companyId: d!.id })
      .returning();
    const job = (
      key: string,
      companyId: string,
      sourceId: string,
      daysAgo: number,
      extra: Partial<typeof jobs.$inferInsert> = {},
    ) => ({
      companyId,
      sourceId,
      externalId: key,
      title: `Role ${key}`,
      normalizedTitle: `role ${key}`,
      descriptionHtml: "",
      descriptionText: `About ${key}`,
      fingerprint: key,
      applyUrl: "https://example.com",
      firstSeenAt: new Date(NOW.getTime() - daysAgo * DAY),
      postedAt: new Date(NOW.getTime() - daysAgo * DAY),
      ...extra,
    });
    const rows = await db
      .insert(jobs)
      .values([
        job("a", c!.id, s!.id, 1),
        job("b", c!.id, s!.id, 2),
        job("c", c!.id, s!.id, 3),
        job("old", c!.id, s!.id, 30),
        job("closed", c!.id, s!.id, 1, { closedAt: NOW }),
        job("pending", c!.id, s!.id, 1, { reviewStatus: "pending" }),
        job("x", d!.id, s2!.id, 1),
      ])
      .returning();
    for (const r of rows) ids[r.externalId] = r.id;
  });

  it("lists recent open, listed jobs with their text", async () => {
    const recent = await recentJobsWithText(db, { now: NOW });
    expect(recent.map((r) => r.text.split("\n")[0]).sort()).toEqual([
      "Role a",
      "Role b",
      "Role c",
      "Role x",
    ]);
    expect(recent.find((r) => r.text.startsWith("Role a"))?.text).toContain("About a");
  });

  it("keeps the newest jobs when the limit cuts the list", async () => {
    // Fingerprint order is a, b, c, x; by recency, c (3 days old) is the one to drop.
    const recent = await recentJobsWithText(db, { now: NOW, limit: 3 });
    expect(recent.map((r) => r.text.split("\n")[0]).sort()).toEqual(["Role a", "Role b", "Role x"]);
  });

  it("returns summaries in the order asked, skipping unlisted ones", async () => {
    const s = await jobSummariesByIds(db, [ids.c!, ids.closed!, ids.a!]);
    expect(s.map((j) => j.title)).toEqual(["Role c", "Role a"]);
    expect(s[0]).toMatchObject({ companyName: "Fernwood Labs", companyDomain: "fernwood.example" });
    expect(await jobSummariesByIds(db, [])).toEqual([]);
  });

  it("ranks this week's saves, applies and views", async () => {
    const ev = (key: string, type: "view" | "save" | "apply_click", daysAgo = 1) => ({
      jobId: ids[key]!,
      type,
      at: new Date(NOW.getTime() - daysAgo * DAY),
    });
    await db
      .insert(events)
      .values([
        ev("b", "save"),
        ev("b", "save"),
        ev("a", "view"),
        ev("a", "view"),
        ev("a", "apply_click"),
        ev("c", "save", 10),
        ev("closed", "save"),
      ]);
    const t = await trendingJobs(db, { now: NOW });
    expect(t.map((x) => [x.job.title, x.saves])).toEqual([
      ["Role b", 2],
      ["Role a", 0],
    ]);
  });

  it("finds companies opening several roles this week", async () => {
    expect(await companyMoments(db, { now: NOW })).toEqual([
      {
        name: "Fernwood Labs",
        domain: "fernwood.example",
        count: 3,
        titles: ["Role a", "Role b", "Role c"],
        verified: true,
      },
    ]);
  });

  it("leaves out the companies a member hid", async () => {
    const [u] = await db.insert(users).values({ email: "alex@example.com" }).returning();
    const [fern] = await db
      .select({ id: companies.id })
      .from(companies)
      .where(sql`${companies.domain} = 'fernwood.example'`);
    await db.insert(hiddenCompanies).values({ userId: u!.id, companyId: fern!.id });
    await db.insert(events).values([
      { jobId: ids.b!, type: "save", at: new Date(NOW.getTime() - DAY) },
      { jobId: ids.x!, type: "view", at: new Date(NOW.getTime() - DAY) },
    ]);
    const opts = { now: NOW, hiddenBy: u!.id };
    expect((await recentJobsWithText(db, opts)).map((r) => r.text.split("\n")[0])).toEqual([
      "Role x",
    ]);
    expect((await trendingJobs(db, opts)).map((t) => t.job.title)).toEqual(["Role x"]);
    expect(await companyMoments(db, opts)).toEqual([]);
    // Without a member, everything stays.
    expect((await trendingJobs(db, { now: NOW })).map((t) => t.job.title)).toEqual([
      "Role b",
      "Role x",
    ]);
  });
});
