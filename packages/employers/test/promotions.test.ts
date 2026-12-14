import { companies, jobs, promotions, sources, users } from "@samepath/db";
import { createTestDb } from "@samepath/db/testing";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import {
  cancelUnpaidPromotion,
  companyPromotions,
  createPromotion,
  livePromotions,
  pendingPromotions,
  recordPromotionClick,
  recordPromotionImpressions,
  reviewPromotion,
  setPromotionPaused,
} from "../src/index.js";

const url = process.env.DATABASE_URL;
if (!url && process.env.CI) throw new Error("DATABASE_URL must be set in CI");
const testDb = url ? await createTestDb("promotions") : undefined;
afterAll(() => testDb?.close());

const NOW = new Date("2026-11-28T12:00:00Z");
const DAY = 86_400_000;
const good = {
  headline: "Build the platform 60 analysts rely on",
  pitch: "Small senior team, real ownership, and pay listed: $150k–$190k.",
  days: 14,
};

describe.skipIf(!testDb)("promotions", () => {
  const db = testDb!.db;
  let company: string;
  let other: string;
  let job: string;
  let closedJob: string;
  let user: string;

  beforeEach(async () => {
    await db.execute(sql`truncate users, companies, sources, jobs cascade`);
    const [c, o] = await db
      .insert(companies)
      .values([
        { name: "Fernwood Labs", domain: "fernwood.example", verifiedAt: NOW },
        { name: "Other", domain: "other.example" },
      ])
      .returning();
    company = c!.id;
    other = o!.id;
    const [s] = await db
      .insert(sources)
      .values({ kind: "ats", name: "gh:f", companyId: company })
      .returning();
    const base = {
      companyId: company,
      sourceId: s!.id,
      normalizedTitle: "data engineer",
      descriptionHtml: "",
      descriptionText: "",
      applyUrl: "https://fernwood.example",
    };
    const [j, k] = await db
      .insert(jobs)
      .values([
        {
          ...base,
          externalId: "1",
          title: "Data Engineer",
          fingerprint: "1",
          salaryMin: 150_000,
          salaryMax: 190_000,
          salaryCurrency: "USD",
          salaryPeriod: "year",
        },
        { ...base, externalId: "2", title: "Old Role", fingerprint: "2", closedAt: NOW },
      ])
      .returning();
    job = j!.id;
    closedJob = k!.id;
    const [u] = await db.insert(users).values({ email: "jordan@fernwood.example" }).returning();
    user = u!.id;
  });

  it("validates the pitch and only promotes the company's live roles", async () => {
    expect(
      await createPromotion(db, company, user, { ...good, jobId: job, headline: "Hi" }, NOW),
    ).toMatchObject({ ok: false, field: "headline" });
    expect(
      await createPromotion(
        db,
        company,
        user,
        { ...good, jobId: job, pitch: "x".repeat(141) },
        NOW,
      ),
    ).toMatchObject({ ok: false, field: "pitch" });
    expect(
      await createPromotion(db, company, user, { ...good, jobId: job, days: 3 }, NOW),
    ).toMatchObject({ ok: false, field: "days" });
    expect(
      await createPromotion(db, company, user, { ...good, jobId: closedJob }, NOW),
    ).toMatchObject({ ok: false, field: "jobId" });
    expect(await createPromotion(db, other, user, { ...good, jobId: job }, NOW)).toMatchObject({
      ok: false,
      field: "jobId",
    });
    expect(await createPromotion(db, company, user, { ...good, jobId: "nope" }, NOW)).toMatchObject(
      { ok: false, field: "jobId" },
    );
    for (let i = 0; i < 3; i++)
      expect(await createPromotion(db, company, user, { ...good, jobId: job }, NOW)).toMatchObject({
        ok: true,
      });
    expect(await createPromotion(db, company, user, { ...good, jobId: job }, NOW)).toMatchObject({
      ok: false,
      message: expect.stringContaining("3 promotions") as string,
    });
  });

  it("runs only after review, rotates, counts impressions and clicks, and can be paused", async () => {
    const made = await createPromotion(db, company, user, { ...good, jobId: job }, NOW);
    if (!made.ok) throw new Error("expected ok");
    expect(await livePromotions(db, { now: NOW })).toEqual([]);
    expect((await pendingPromotions(db)).map((p) => [p.company, p.jobTitle])).toEqual([
      ["Fernwood Labs", "Data Engineer"],
    ]);
    expect((await companyPromotions(db, company, NOW))[0]?.state).toBe("in_review");

    const later = new Date(NOW.getTime() + DAY);
    expect(await reviewPromotion(db, made.id, "approve", "", later)).toBe(true);
    expect(await reviewPromotion(db, made.id, "approve", "", later)).toBe(false);
    const live = await livePromotions(db, { now: later });
    expect(live).toHaveLength(1);
    expect(live[0]).toMatchObject({
      headline: good.headline,
      company: "Fernwood Labs",
      verified: true,
      job: { title: "Data Engineer", salaryMin: 150_000 },
    });
    // Runs its full 14 days from approval.
    expect(await livePromotions(db, { now: new Date(later.getTime() + 13 * DAY) })).toHaveLength(1);
    expect(await livePromotions(db, { now: new Date(later.getTime() + 15 * DAY) })).toHaveLength(0);

    await recordPromotionImpressions(db, [made.id, made.id, "nope"]);
    await recordPromotionImpressions(db, []);
    expect(await recordPromotionClick(db, made.id)).toBe(job);
    expect(await recordPromotionClick(db, made.id, { count: false })).toBe(job);
    expect(await recordPromotionClick(db, "nope")).toBeNull();
    expect((await companyPromotions(db, company, later))[0]).toMatchObject({
      state: "running",
      impressions: 1,
      clicks: 1,
      ctr: 1,
    });

    expect(await setPromotionPaused(db, company, made.id, true)).toBe(true);
    expect(await livePromotions(db, { now: later })).toEqual([]);
    expect((await companyPromotions(db, company, later))[0]?.state).toBe("paused");
    expect(await setPromotionPaused(db, other, made.id, false)).toBe(false);
    expect(await setPromotionPaused(db, company, made.id, false)).toBe(true);
    expect(await setPromotionPaused(db, company, "nope", false)).toBe(false);

    // A closed role drops out of the carousel.
    await db.update(jobs).set({ closedAt: later }).where(eq(jobs.id, job));
    expect(await livePromotions(db, { now: later })).toEqual([]);
    expect(
      (await companyPromotions(db, company, new Date(later.getTime() + 20 * DAY)))[0]?.state,
    ).toBe("ended");
  });

  it("tells the employer why a promotion wasn't approved", async () => {
    const made = await createPromotion(db, company, user, { ...good, jobId: job }, NOW);
    if (!made.ok) throw new Error("expected ok");
    expect(
      await reviewPromotion(db, made.id, "reject", "Headline makes a claim we can't check", NOW),
    ).toBe(true);
    expect((await companyPromotions(db, company, NOW))[0]).toMatchObject({
      state: "not_approved",
      reviewNote: "Headline makes a claim we can't check",
    });
    expect(await reviewPromotion(db, "nope", "reject")).toBe(false);
    const [p] = await db.select().from(promotions);
    expect(p?.status).toBe("rejected");
    expect(await companyPromotions(db, "nope")).toEqual([]);
  });

  it("keeps an unpaid promotion out of review until it's paid, and lets the employer drop it", async () => {
    const r = await createPromotion(db, company, user, { ...good, jobId: job }, NOW, "unpaid");
    if (!r.ok) throw new Error(r.message);
    expect(await pendingPromotions(db)).toHaveLength(0);
    expect((await companyPromotions(db, company, NOW))[0]?.state).toBe("awaiting_payment");
    expect(await cancelUnpaidPromotion(db, other, r.id)).toBe(false);
    expect(await cancelUnpaidPromotion(db, company, "nope")).toBe(false);
    expect(await cancelUnpaidPromotion(db, company, r.id)).toBe(true);
    expect(await companyPromotions(db, company, NOW)).toHaveLength(0);
  });
});
