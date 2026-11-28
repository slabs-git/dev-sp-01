import { companies, companyMembers, events, jobs, sources, users } from "@samepath/db";
import { createTestDb } from "@samepath/db/testing";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import {
  claimCompany,
  companyListings,
  confirmListing,
  descriptionToHtml,
  domainBelongsTo,
  emailDomain,
  isMember,
  membershipsFor,
  PostInput,
  postJob,
  recordJobEvent,
  removeListing,
  summarize,
} from "../src/index.js";

const url = process.env.DATABASE_URL;
if (!url && process.env.CI) throw new Error("DATABASE_URL must be set in CI");
const testDb = url ? await createTestDb("employers") : undefined;
afterAll(() => testDb?.close());

const NOW = new Date("2026-11-28T12:00:00Z");
const DESCRIPTION = `We’re hiring a product designer to shape how teams plan their week.

- Own research through to shipped UI
- Partner with two engineers and a PM

You’ll join a team of six. We care about clear writing & kind reviews. <script>nope</script>`;

const validPost = {
  title: "Senior Product Designer",
  location: "Boston, MA",
  remoteType: "hybrid" as const,
  employmentType: "full_time" as const,
  salaryMin: "140,000",
  salaryMax: "$175,000",
  salaryPeriod: "year" as const,
  description: DESCRIPTION,
  applyUrl: "https://fernwood.example/careers/designer",
};

describe.skipIf(!testDb)("employers", () => {
  const db = testDb!.db;
  let jordan: { id: string; email: string; emailVerified: Date | null };
  let fernwood: string;
  let imported: string;

  const user = async (email: string, verified = true) => {
    const [u] = await db
      .insert(users)
      .values({ email, emailVerified: verified ? NOW : null })
      .returning();
    return { id: u!.id, email: u!.email, emailVerified: u!.emailVerified };
  };

  beforeEach(async () => {
    await db.execute(sql`truncate users, companies, sources, jobs cascade`);
    jordan = await user("jordan@fernwood.example");
    const [c] = await db
      .insert(companies)
      .values({ name: "Fernwood Labs", domain: "fernwood.example" })
      .returning();
    fernwood = c!.id;
    const [s] = await db
      .insert(sources)
      .values({ kind: "ats", name: "greenhouse:fernwood", companyId: fernwood })
      .returning();
    const [j] = await db
      .insert(jobs)
      .values({
        companyId: fernwood,
        sourceId: s!.id,
        externalId: "1",
        title: "Backend Engineer",
        normalizedTitle: "backend engineer",
        descriptionHtml: "",
        descriptionText: "",
        applyUrl: "https://fernwood.example/1",
        fingerprint: "fp1",
        postedAt: NOW,
      })
      .returning();
    imported = j!.id;
  });

  describe("claims", () => {
    it("lets a verified email on the company domain claim it, first as owner", async () => {
      expect(await claimCompany(db, jordan)).toEqual({
        ok: true,
        companyId: fernwood,
        created: false,
        role: "owner",
      });
      expect(await claimCompany(db, jordan)).toMatchObject({ ok: true, role: "owner" });
      const casey = await user("casey@eng.fernwood.example");
      expect(await claimCompany(db, casey)).toEqual({
        ok: true,
        companyId: fernwood,
        created: false,
        role: "recruiter",
      });
      expect((await membershipsFor(db, casey.id)).map((m) => [m.name, m.role])).toEqual([
        ["Fernwood Labs", "recruiter"],
      ]);
      expect(await isMember(db, jordan.id, fernwood)).toBe(true);
      const [c] = await db.select().from(companies).where(eq(companies.id, fernwood));
      expect(c?.verifiedAt).toBeInstanceOf(Date);
    });

    it("refuses personal and unverified emails, and lookalike domains", async () => {
      expect(await claimCompany(db, await user("jordan@gmail.com"))).toEqual({
        ok: false,
        reason: "personal_email",
      });
      expect(await claimCompany(db, await user("x@fernwood.example.evil.test", true), "")).toEqual({
        ok: false,
        reason: "name_required",
      });
      expect(await claimCompany(db, await user("y@notfernwood.example", false))).toEqual({
        ok: false,
        reason: "unverified",
      });
      expect(await isMember(db, jordan.id, "nope")).toBe(false);
    });

    it("creates a company for a new domain when given a name", async () => {
      const riley = await user("riley@newco.example");
      expect(await claimCompany(db, riley)).toEqual({ ok: false, reason: "name_required" });
      const r = await claimCompany(db, riley, "  NewCo  ");
      expect(r).toMatchObject({ ok: true, created: true, role: "owner" });
      expect((await membershipsFor(db, riley.id))[0]).toMatchObject({
        name: "NewCo",
        domain: "newco.example",
      });
    });

    it("parses domains", () => {
      expect(emailDomain("A@Fernwood.Example")).toBe("fernwood.example");
      expect(emailDomain("nobody")).toBe("");
      expect(domainBelongsTo("eng.fernwood.example", "fernwood.example")).toBe(true);
      expect(domainBelongsTo("notfernwood.example", "fernwood.example")).toBe(false);
    });
  });

  describe("listings", () => {
    it("posts a direct job into review, with safe HTML and USD pay", async () => {
      const id = await postJob(db, fernwood, validPost);
      const [job] = await db.select().from(jobs).where(eq(jobs.id, id));
      expect(job).toMatchObject({
        reviewStatus: "pending",
        salaryMin: 140000,
        salaryMax: 175000,
        salaryCurrency: "USD",
        seniority: "senior",
        postedAt: null,
        remoteType: "hybrid",
      });
      expect(job?.descriptionHtml).toContain("<ul><li>Own research through to shipped UI</li>");
      expect(job?.descriptionHtml).toContain("&lt;script&gt;");
      const listings = await companyListings(db, fernwood, NOW);
      expect(listings.map((l) => [l.title, l.status, l.source])).toEqual([
        ["Senior Product Designer", "in_review", "direct"],
        ["Backend Engineer", "live", "imported"],
      ]);
      // A second direct post reuses the company's direct source.
      await postJob(db, fernwood, { ...validPost, title: "Product Designer" });
      expect(await db.select().from(sources).where(eq(sources.kind, "direct"))).toHaveLength(1);
    });

    it("refuses posts without a sensible salary range or https apply link", () => {
      const issue = (p: object) =>
        PostInput.safeParse({ ...validPost, ...p }).error?.issues[0]?.message;
      expect(issue({ salaryMin: "" })).toBe("Enter the salary range: both ends are required");
      expect(issue({ salaryMax: "100000" })).toBe("The maximum salary can't be below the minimum");
      expect(issue({ salaryMin: "50", salaryMax: "60" })).toBe(
        "That salary looks too low for the period. Check year vs hour.",
      );
      expect(issue({ salaryMax: "900000" })).toBe(
        "Keep the range realistic: the maximum can be at most 3× the minimum",
      );
      expect(issue({ applyUrl: "http://fernwood.example" })).toBe(
        "The apply link must start with https://",
      );
      expect(issue({ applyUrl: "not a url" })).toBe(
        "Enter the full link where people apply, starting with https://",
      );
      expect(issue({ description: "short" })).toBe("Describe the role in at least 200 characters");
      expect(
        PostInput.safeParse({ ...validPost, salaryPeriod: "hour", salaryMin: 45, salaryMax: 60 })
          .success,
      ).toBe(true);
    });

    it("counts views, apply clicks and saves from the last 30 days", async () => {
      await recordJobEvent(db, imported, "view");
      await recordJobEvent(db, imported, "view", jordan.id);
      await recordJobEvent(db, imported, "apply_click");
      await recordJobEvent(db, "nope", "view");
      await db.insert(events).values([
        { jobId: imported, type: "save" },
        { jobId: imported, type: "view", at: new Date(NOW.getTime() - 40 * 86_400_000) },
      ]);
      const listings = await companyListings(db, fernwood, NOW);
      expect(listings[0]).toMatchObject({ views: 2, applyClicks: 1, saves: 1 });
      expect(summarize(listings)).toEqual({ views: 2, applyClicks: 1, saves: 1, liveListings: 1 });
    });

    it("confirms and removes only the company's own listings", async () => {
      const [other] = await db
        .insert(companies)
        .values({ name: "Other", domain: "other.example" })
        .returning();
      expect(await confirmListing(db, other!.id, imported)).toBe(false);
      expect(await removeListing(db, other!.id, imported, "not ours")).toBe(false);
      expect(await confirmListing(db, fernwood, "bad")).toBe(false);
      expect(await removeListing(db, fernwood, "bad", "x")).toBe(false);
      expect(await confirmListing(db, fernwood, imported)).toBe(true);
      expect((await companyListings(db, fernwood, NOW))[0]?.confirmed).toBe(true);
      expect(await removeListing(db, fernwood, imported, "Role filled")).toBe(true);
      const [job] = await db.select().from(jobs).where(eq(jobs.id, imported));
      expect(job?.hiddenReason).toBe("employer: Role filled");
      expect((await companyListings(db, fernwood, NOW))[0]?.status).toBe("removed");
    });

    it("orders statuses and reports closed and rejected", async () => {
      const id = await postJob(db, fernwood, validPost);
      await db
        .update(jobs)
        .set({ reviewStatus: "rejected", reviewNote: "Salary doesn’t match the site" })
        .where(eq(jobs.id, id));
      await db.update(jobs).set({ closedAt: NOW }).where(eq(jobs.id, imported));
      const listings = await companyListings(db, fernwood, NOW);
      expect(listings.map((l) => l.status)).toEqual(["rejected", "closed"]);
      expect(listings[0]?.reviewNote).toBe("Salary doesn’t match the site");
    });

    it("refuses to post for an unknown company", async () => {
      await expect(postJob(db, "00000000-0000-4000-8000-000000000000", validPost)).rejects.toThrow(
        "unknown company",
      );
    });
  });

  it("renders plain text descriptions", () => {
    expect(descriptionToHtml("Line one\nline two\n\n- a\n- b")).toBe(
      "<p>Line one<br>line two</p><ul><li>a</li><li>b</li></ul>",
    );
    expect(companyMembers).toBeDefined();
  });
});
