import { companies, companyMembers, jobs, reports, sources, users } from "@samepath/db";
import { createTestDb } from "@samepath/db/testing";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import {
  approvePost,
  duplicateGroups,
  duplicateRate,
  fileReport,
  isAdmin,
  openReports,
  overview,
  rejectPost,
  removedListings,
  removeJob,
  resolveReport,
  restoreJob,
  reviewQueue,
  setAdmin,
  setSourceEnabled,
  sourceHealth,
} from "../src/index.js";

const url = process.env.DATABASE_URL;
if (!url && process.env.CI) throw new Error("DATABASE_URL must be set in CI");
const testDb = url ? await createTestDb("admin") : undefined;
afterAll(() => testDb?.close());

const NOW = new Date("2026-11-28T12:00:00Z");
const hoursAgo = (h: number) => new Date(NOW.getTime() - h * 3_600_000);

describe.skipIf(!testDb)("admin", () => {
  const db = testDb!.db;
  let admin: string;
  let ats: string;
  let direct: string;
  let open: string;
  let pending: string;

  beforeEach(async () => {
    await db.execute(sql`truncate users, companies, sources, jobs cascade`);
    const [a, e] = await db
      .insert(users)
      .values([{ email: "Admin@samepath.example" }, { email: "jordan@acme.example" }])
      .returning();
    admin = a!.id;
    const [c] = await db
      .insert(companies)
      .values({ name: "Acme", domain: "acme.example" })
      .returning();
    await db.insert(companyMembers).values({ companyId: c!.id, userId: e!.id, role: "owner" });
    const [s1, s2, s3] = await db
      .insert(sources)
      .values([
        {
          kind: "ats",
          name: "greenhouse:acme",
          companyId: c!.id,
          status: "active",
          lastRunAt: hoursAgo(1),
        },
        { kind: "direct", name: "direct:acme.example", companyId: c!.id },
        {
          kind: "ats",
          name: "lever:acme",
          companyId: c!.id,
          status: "failing",
          errorCount: 4,
          lastRunAt: hoursAgo(30),
        },
      ])
      .returning();
    ats = s1!.id;
    direct = s2!.id;
    const job = (n: number, extra: Partial<typeof jobs.$inferInsert> = {}) => ({
      companyId: c!.id,
      sourceId: ats,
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
        job(2, {
          sourceId: direct,
          reviewStatus: "pending",
          firstSeenAt: hoursAgo(5),
          postedAt: null,
        }),
        job(3, { fingerprint: "dup", sourceId: ats }),
        job(4, { fingerprint: "dup", sourceId: s3!.id }),
      ])
      .returning({ id: jobs.id });
    [open, pending] = rows.map((r) => r.id) as [string, string];
  });

  it("grants admin by email, case-insensitively, from the CLI only", async () => {
    expect(await isAdmin(db, admin)).toBe(false);
    expect(await setAdmin(db, " admin@SAMEPATH.example ")).toBe(true);
    expect(await isAdmin(db, admin)).toBe(true);
    expect(await setAdmin(db, "admin@samepath.example", false)).toBe(true);
    expect(await isAdmin(db, admin)).toBe(false);
    expect(await setAdmin(db, "nobody@example.com")).toBe(false);
  });

  it("summarizes the board", async () => {
    await fileReport(db, open, { reason: "scam" });
    expect(await overview(db)).toEqual({
      openJobs: 3,
      pendingReviews: 1,
      openReports: 1,
      failingSources: 1,
      degradedSources: 0,
      users: 2,
      companiesClaimed: 1,
    });
  });

  it("approves pending posts, dating them today, and rejects with a note", async () => {
    expect((await reviewQueue(db)).map((j) => [j.title, j.company])).toEqual([["Job 2", "Acme"]]);
    expect(await approvePost(db, pending, NOW)).toBe(true);
    const [job] = await db.select().from(jobs).where(eq(jobs.id, pending));
    expect(job).toMatchObject({ reviewStatus: "approved", postedAt: NOW });
    expect(await approvePost(db, pending, NOW)).toBe(false); // only pending posts
    expect(await reviewQueue(db)).toHaveLength(0);

    await db.update(jobs).set({ reviewStatus: "pending" }).where(eq(jobs.id, pending));
    await expect(rejectPost(db, pending, "no")).rejects.toThrow("Tell the employer what to fix");
    expect(await rejectPost(db, pending, "The salary doesn’t match your careers page")).toBe(true);
    const [rejected] = await db.select().from(jobs).where(eq(jobs.id, pending));
    expect(rejected).toMatchObject({
      reviewStatus: "rejected",
      reviewNote: "The salary doesn’t match your careers page",
    });
    expect(await approvePost(db, "bad")).toBe(false);
    expect(await rejectPost(db, "bad", "whatever reason")).toBe(false);
  });

  it("ranks sources worst first and pauses them", async () => {
    const health = await sourceHealth(db, NOW);
    expect(health.map((s) => [s.name, s.status, s.stale])).toEqual([
      ["lever:acme", "failing", true],
      ["direct:acme.example", "active", false],
      ["greenhouse:acme", "active", false],
    ]);
    expect(health.find((s) => s.name === "greenhouse:acme")?.openJobs).toBe(2);
    expect(await setSourceEnabled(db, ats, false)).toBe(true);
    expect((await sourceHealth(db, NOW)).at(-1)).toMatchObject({
      name: "greenhouse:acme",
      status: "disabled",
    });
    expect(await setSourceEnabled(db, ats, true)).toBe(true);
    expect(await setSourceEnabled(db, "bad", true)).toBe(false);
  });

  it("files reports; removing resolves every report on the job, dismissing just one", async () => {
    expect(
      await fileReport(db, open, { reason: "scam", details: "  Asks for a deposit  " }, admin),
    ).toBe(true);
    await fileReport(db, open, { reason: "wrong_pay" });
    await fileReport(db, pending, { reason: "other" });
    expect(await fileReport(db, "bad", { reason: "scam" })).toBe(false);
    expect(await fileReport(db, "00000000-0000-4000-8000-000000000000", { reason: "scam" })).toBe(
      false,
    );
    const list = await openReports(db);
    expect(list).toHaveLength(3);
    expect(list[0]).toMatchObject({
      reason: "scam",
      details: "Asks for a deposit",
      reportsOnJob: 2,
      jobHidden: false,
    });

    expect(await resolveReport(db, list[0]!.id, "remove", admin, NOW)).toBe(true);
    const [job] = await db.select().from(jobs).where(eq(jobs.id, open));
    expect(job).toMatchObject({ hiddenAt: NOW, hiddenReason: "admin: reported (scam)" });
    expect((await openReports(db)).map((r) => r.jobId)).toEqual([pending]);

    const other = (await openReports(db))[0]!;
    expect(await resolveReport(db, other.id, "dismiss", admin, NOW)).toBe(true);
    expect(await resolveReport(db, other.id, "dismiss", admin, NOW)).toBe(false);
    expect(await resolveReport(db, "bad", "dismiss", admin)).toBe(false);
    const all = await db.select().from(reports);
    expect(all.map((r) => r.status).sort()).toEqual(["dismissed", "resolved", "resolved"]);
  });

  it("finds duplicates and measures the duplicate rate", async () => {
    expect(await duplicateGroups(db)).toEqual([
      {
        fingerprint: "dup",
        title: "Job 3",
        company: "Acme",
        copies: 2,
        sources: "greenhouse:acme, lever:acme",
      },
    ]);
    expect(await duplicateRate(db)).toBeCloseTo(1 / 3);
    await db.execute(sql`truncate jobs cascade`);
    expect(await duplicateRate(db)).toBe(0);
  });

  it("removes and restores any listing", async () => {
    expect(await removeJob(db, open, "Duplicate of an approved post", NOW)).toBe(true);
    expect((await removedListings(db)).map((r) => [r.title, r.reason])).toEqual([
      ["Job 1", "admin: Duplicate of an approved post"],
    ]);
    expect(await restoreJob(db, open)).toBe(true);
    expect(await removedListings(db)).toHaveLength(0);
    expect(await removeJob(db, "bad", "x")).toBe(false);
    expect(await restoreJob(db, "bad")).toBe(false);
  });
});
