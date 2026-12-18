import { companies, events, jobs, savedSearches, skills, sources, users } from "@samepath/db";
import { createTestDb } from "@samepath/db/testing";
import { parseSearchParams } from "@samepath/search";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import {
  addBlock,
  BlockInput,
  deleteBlock,
  deleteSavedSearch,
  describeSearch,
  getProfile,
  getProfiles,
  listSavedJobs,
  listSavedSearches,
  MAX_SAVED_SEARCHES,
  ProfileInput,
  savedJobIds,
  saveJob,
  saveSearch,
  setAlertFrequency,
  toQueryJson,
  unsaveJob,
  updateProfile,
} from "../src/index.js";

const url = process.env.DATABASE_URL;
if (!url && process.env.CI) throw new Error("DATABASE_URL must be set in CI");
const testDb = url ? await createTestDb("members") : undefined;
afterAll(() => testDb?.close());

const NOW = new Date("2026-11-28T12:00:00Z");

describe.skipIf(!testDb)("members", () => {
  const db = testDb!.db;
  let alex: string;
  let sam: string;
  let openJob: string;
  let closedRecently: string;
  let closedLongAgo: string;

  beforeEach(async () => {
    await db.execute(sql`truncate users, companies, sources, jobs, skills cascade`);
    const [a, s] = await db
      .insert(users)
      .values([{ email: "alex@example.com" }, { email: "sam@example.com" }])
      .returning();
    alex = a!.id;
    sam = s!.id;
    const [c] = await db
      .insert(companies)
      .values({ name: "Acme", domain: "acme.example" })
      .returning();
    const [src] = await db
      .insert(sources)
      .values({ kind: "ats", name: "greenhouse:acme", companyId: c!.id })
      .returning();
    const job = (n: number, extra: Partial<typeof jobs.$inferInsert> = {}) => ({
      companyId: c!.id,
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
        job(2, { closedAt: new Date(NOW.getTime() - 5 * 86_400_000) }),
        job(3, { closedAt: new Date(NOW.getTime() - 40 * 86_400_000) }),
      ])
      .returning({ id: jobs.id });
    [openJob, closedRecently, closedLongAgo] = rows.map((r) => r.id) as [string, string, string];
  });

  describe("saved jobs", () => {
    it("saves idempotently, records one save event, and unsaves", async () => {
      expect(await saveJob(db, alex, openJob)).toBe(true);
      expect(await saveJob(db, alex, openJob)).toBe(true);
      expect(await db.select().from(events).where(eq(events.type, "save"))).toHaveLength(1);
      expect(await savedJobIds(db, alex, [openJob, closedRecently, "not-a-uuid"])).toEqual(
        new Set([openJob]),
      );
      expect(await savedJobIds(db, sam, [openJob])).toEqual(new Set());
      expect(await savedJobIds(db, alex, [])).toEqual(new Set());
      await unsaveJob(db, alex, openJob);
      await unsaveJob(db, alex, "nope");
      expect(await savedJobIds(db, alex, [openJob])).toEqual(new Set());
    });

    it("rejects unknown jobs", async () => {
      expect(await saveJob(db, alex, "nope")).toBe(false);
      expect(await saveJob(db, alex, "00000000-0000-4000-8000-000000000000")).toBe(false);
    });

    it("lists saves newest first, keeping closed jobs for 30 days", async () => {
      await saveJob(db, alex, openJob);
      await saveJob(db, alex, closedRecently);
      await saveJob(db, alex, closedLongAgo);
      const list = await listSavedJobs(db, alex, NOW);
      expect(list.map((j) => j.id).sort()).toEqual([openJob, closedRecently].sort());
      expect(list.find((j) => j.id === closedRecently)?.closedAt).toBeInstanceOf(Date);
      expect(list[0]).toMatchObject({ companyName: "Acme", companyDomain: "acme.example" });
    });
  });

  describe("saved searches", () => {
    const p = (qs: string) => parseSearchParams(new URLSearchParams(qs));

    it("saves a search without page or sort, and dedupes by updating the frequency", async () => {
      const first = await saveSearch(
        db,
        alex,
        p("q=data+engineer&remote=remote&salary=150000&page=3&sort=newest"),
        "daily",
        NOW,
      );
      expect(first).toMatchObject({
        ok: true,
        created: true,
        search: {
          query: "?q=data+engineer&remote=remote&salary=150000",
          alertFrequency: "daily",
          lastAlertedAt: NOW,
        },
      });
      const again = await saveSearch(
        db,
        alex,
        p("q=data+engineer&remote=remote&salary=150000"),
        "weekly",
        NOW,
      );
      expect(again).toMatchObject({
        ok: true,
        created: false,
        search: { alertFrequency: "weekly" },
      });
      expect(await listSavedSearches(db, alex)).toHaveLength(1);
      expect(await listSavedSearches(db, sam)).toHaveLength(0);
    });

    it("changes frequency and deletes only the owner's searches", async () => {
      const r = await saveSearch(db, alex, p("q=go"), "weekly", NOW);
      if (!r.ok) throw new Error("expected ok");
      await setAlertFrequency(db, sam, r.search.id, "none");
      expect((await listSavedSearches(db, alex))[0]?.alertFrequency).toBe("weekly");
      await setAlertFrequency(db, alex, r.search.id, "none");
      expect((await listSavedSearches(db, alex))[0]?.alertFrequency).toBe("none");
      await deleteSavedSearch(db, sam, r.search.id);
      expect(await listSavedSearches(db, alex)).toHaveLength(1);
      await deleteSavedSearch(db, alex, r.search.id);
      expect(await listSavedSearches(db, alex)).toHaveLength(0);
    });

    it("caps the number of saved searches", async () => {
      await db.insert(savedSearches).values(
        Array.from({ length: MAX_SAVED_SEARCHES }, (_, i) => ({
          userId: alex,
          queryJson: { q: `s${i}` },
        })),
      );
      expect(await saveSearch(db, alex, p("q=one+more"), "daily", NOW)).toEqual({
        ok: false,
        reason: "limit",
      });
    });

    it("describes searches in plain words", () => {
      expect(
        describeSearch(
          p(
            "q=react&l=Austin&remote=remote,hybrid&salary=120000&paid=1&seniority=senior&company=acme.example",
          ),
        ),
      ).toBe("react · Austin · Remote or Hybrid · $120K+ · Pay listed · senior · acme.example");
      expect(describeSearch(p(""))).toBe("All jobs");
      expect(describeSearch(p("category=healthcare&hourly=1"))).toBe(
        "All jobs · Healthcare · Hourly",
      );
      expect(toQueryJson(p("q=go&page=2&sort=salary"))).toEqual({ q: "go" });
    });
  });

  describe("profile", () => {
    it("starts empty, then saves preferences", async () => {
      expect(await getProfile(db, alex)).toEqual({
        headline: "",
        targetTitles: [],
        salaryFloor: null,
        locations: [],
        remotePref: "unknown",
        visibleToRecruiters: false,
        blocks: [],
      });
      await updateProfile(db, alex, {
        headline: "Data engineer",
        targetTitles: "Data engineer, Analytics engineer, data engineer",
        salaryFloor: "$150,000",
        locations: "Chicago\nRemote",
        remotePref: "hybrid",
        visibleToRecruiters: true,
      });
      expect(await getProfile(db, alex)).toMatchObject({
        headline: "Data engineer",
        targetTitles: ["Data engineer", "Analytics engineer"],
        salaryFloor: 150000,
        locations: ["Chicago", "Remote"],
        remotePref: "hybrid",
        visibleToRecruiters: true,
      });
      await updateProfile(db, alex, { salaryFloor: "" });
      expect((await getProfile(db, alex)).salaryFloor).toBeNull();
    });

    it("adds blocks in order with skills resolved against the shared list", async () => {
      await db
        .insert(skills)
        .values({ canonicalName: "Kubernetes", category: "infrastructure", synonyms: ["k8s"] });
      const first = await addBlock(db, alex, {
        title: "Senior Data Engineer",
        org: "Brightline",
        start: "2023-01",
        outcomes: "Cut warehouse cost 38%\nGrew the platform to 1,400 users, on budget",
        skills: "Python, SQL, k8s, python",
      });
      await addBlock(db, alex, {
        type: "project",
        title: "Streaming migration",
        skills: ["Kafka"],
        end: "",
      });
      const profile = await getProfile(db, alex);
      expect(profile.blocks.map((b) => b.title)).toEqual([
        "Senior Data Engineer",
        "Streaming migration",
      ]);
      expect(profile.blocks[0]).toMatchObject({
        id: first,
        org: "Brightline",
        start: "2023-01",
        end: null,
        // Outcomes split on new lines only, so commas inside one survive.
        outcomes: ["Cut warehouse cost 38%", "Grew the platform to 1,400 users, on budget"],
        skills: ["Kubernetes", "Python", "SQL"],
      });
      expect(profile.blocks[1]).toMatchObject({ type: "project", org: null, skills: ["Kafka"] });
      // "python" in Sam's block reuses Alex's "Python" skill rather than adding a second one.
      await addBlock(db, sam, { title: "Analyst", skills: "python" });
      expect(
        await db
          .select()
          .from(skills)
          .where(sql`lower(${skills.canonicalName}) = 'python'`),
      ).toHaveLength(1);
    });

    it("loads many profiles in one batch, matching one-at-a-time reads", async () => {
      await updateProfile(db, alex, { headline: "Data engineer", locations: ["Austin, TX"] });
      await addBlock(db, alex, { title: "Engineer", skills: "Python, SQL" });
      await addBlock(db, alex, { type: "project", title: "Pipeline", skills: "Kafka" });
      await updateProfile(db, sam, { headline: "Analyst" });
      await addBlock(db, sam, { title: "Analyst", skills: "Excel" });
      const nobody = "00000000-0000-4000-8000-000000000000";
      const many = await getProfiles(db, [alex, sam, alex, nobody]);
      expect([...many.keys()].sort()).toEqual([alex, sam, nobody].sort());
      expect(many.get(alex)).toEqual(await getProfile(db, alex));
      expect(many.get(sam)).toEqual(await getProfile(db, sam));
      expect(many.get(nobody)?.blocks).toEqual([]);
      expect((await getProfiles(db, [])).size).toBe(0);
    });

    it("deletes only the owner's blocks", async () => {
      const id = await addBlock(db, alex, { title: "Engineer" });
      await deleteBlock(db, sam, id);
      await deleteBlock(db, alex, "bad");
      expect((await getProfile(db, alex)).blocks).toHaveLength(1);
      await deleteBlock(db, alex, id);
      expect((await getProfile(db, alex)).blocks).toHaveLength(0);
    });

    it("keeps an https credential link on certifications only", () => {
      expect(
        BlockInput.parse({
          type: "certification",
          title: "CKA",
          credentialUrl: "https://www.credly.com/badges/x",
        }).credentialUrl,
      ).toBe("https://www.credly.com/badges/x");
      expect(
        BlockInput.parse({ type: "project", title: "X", credentialUrl: "https://a.io/x" })
          .credentialUrl,
      ).toBe("");
      for (const bad of ["http://a.io/x", "javascript:alert(1)", "https://u:p@a.io/x", "a.io"])
        expect(
          BlockInput.safeParse({ type: "certification", title: "X", credentialUrl: bad }).error
            ?.issues[0]?.path,
        ).toEqual(["credentialUrl"]);
    });

    it("validates input with readable errors", () => {
      expect(BlockInput.safeParse({ title: "" }).error?.issues[0]?.message).toBe(
        "Give the milestone a title",
      );
      expect(BlockInput.safeParse({ title: "X", start: "2024-13" }).error?.issues[0]?.message).toBe(
        "Use the format YYYY-MM",
      );
      expect(
        BlockInput.safeParse({ title: "X", start: "2024-05", end: "2023-01" }).error?.issues[0]
          ?.message,
      ).toBe("The end date is before the start date");
      expect(ProfileInput.safeParse({ salaryFloor: 5_000_000 }).success).toBe(false);
      expect(ProfileInput.parse({ salaryFloor: 120000 }).salaryFloor).toBe(120000);
    });
  });
});
