import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  blockSkills,
  companies,
  jobs,
  profileBlocks,
  profiles,
  skills,
  sources,
  users,
} from "@samepath/db";
import { createTestDb } from "@samepath/db/testing";
import { CLAY_COLUMNS, clayRows, toCsv, type ClayRow } from "../src/export-clay.js";

const row = (over: Partial<ClayRow>): ClayRow =>
  Object.fromEntries(CLAY_COLUMNS.map((k) => [k, over[k] ?? null])) as ClayRow;

describe("toCsv", () => {
  it("writes a header, quotes commas and quotes, and blanks nulls", () => {
    const csv = toCsv([row({ company: 'Acme, "Inc"', open_roles: 4, top_skills: "Go; SQL" })]);
    const [head, line] = csv.split("\r\n");
    expect(head).toBe(CLAY_COLUMNS.join(","));
    expect(line!.startsWith('"Acme, ""Inc""",,,,,,,4,')).toBe(true);
    expect(csv.endsWith("\r\n")).toBe(true);
  });

  it("defuses cells a spreadsheet would run as a formula", () => {
    const csv = toCsv([row({ company: "=HYPERLINK(1)", domain: "@x.com", open_roles: -1 })]);
    expect(csv).toContain("'=HYPERLINK(1),'@x.com,");
    // Numbers are ours, not scraped text: left as they are.
    expect(csv).toContain(",-1,");
  });
});

const url = process.env.DATABASE_URL;
if (!url && process.env.CI) throw new Error("DATABASE_URL must be set in CI");
const testDb = url ? await createTestDb("worker_clay") : undefined;
afterAll(() => testDb?.close());

describe.skipIf(!testDb)("clayRows", () => {
  const db = testDb!.db;
  const now = new Date("2026-12-21T12:00:00Z");
  const daysAgo = (d: number) => new Date(now.getTime() - d * 86_400_000);

  beforeAll(async () => {
    // This suite has its own database; start it clean on every run.
    await db.execute(sql`truncate companies, sources, jobs, skills, users cascade`);
    const [big, small] = await db
      .insert(companies)
      .values([
        { name: "Fernwood Labs", domain: "fernwood.example", stage: "series_b", lastRoundUsdM: 40 },
        { name: "Tiny Co", domain: "tiny.example" },
      ])
      .returning();
    const [src] = await db.insert(sources).values({ kind: "direct", name: "direct" }).returning();
    const sk = await db
      .insert(skills)
      .values(
        ["Go", "Kafka", "PostgreSQL", "Terraform", "Rust"].map((n) => ({
          canonicalName: n,
          category: "engineering",
        })),
      )
      .returning();
    const id = (n: string) => sk.find((s) => s.canonicalName === n)!.id;

    let n = 0;
    const job = (company: string, title: string, text: string, seen: Date, closed?: Date) => ({
      companyId: company,
      sourceId: src!.id,
      externalId: `j${++n}`,
      title,
      normalizedTitle: title.toLowerCase(),
      descriptionHtml: "",
      descriptionText: text,
      applyUrl: "https://example.com",
      fingerprint: `f${n}`,
      firstSeenAt: seen,
      closedAt: closed ?? null,
    });
    await db.insert(jobs).values([
      job(big!.id, "Backend Engineer", "We use Go and Kafka.", daysAgo(5)),
      job(big!.id, "Platform Engineer", "Go and Terraform.", daysAgo(40)),
      job(big!.id, "Data Engineer", "PostgreSQL, some Go.", daysAgo(100)),
      // Closed 20 days ago with the same title as an open role: a repost.
      job(big!.id, "Backend Engineer", "Go", daysAgo(120), daysAgo(20)),
      job(small!.id, "Designer", "Figma.", daysAgo(3)),
    ]);

    // Two members with Go, Kafka and Terraform; only one lets recruiters see them.
    for (const [email, visible] of [
      ["open@example.com", true],
      ["hidden@example.com", false],
    ] as const) {
      const [u] = await db.insert(users).values({ email }).returning();
      await db.insert(profiles).values({ userId: u!.id, visibleToRecruiters: visible });
      const [b] = await db
        .insert(profileBlocks)
        .values({ profileId: u!.id, type: "experience", title: "Engineer", position: 0 })
        .returning();
      await db
        .insert(blockSkills)
        .values(["Go", "Kafka", "Terraform"].map((s) => ({ blockId: b!.id, skillId: id(s) })));
    }
  });

  it("lists companies with enough open roles and sums up their hiring", async () => {
    const rows = await clayRows(db, { now, siteUrl: "https://samepath.io/" });
    expect(rows.map((r) => r.company)).toEqual(["Fernwood Labs"]);
    const r = rows[0]!;
    expect(r).toMatchObject({
      domain: "fernwood.example",
      stage: "series_b",
      last_round_usd_m: 40,
      open_roles: 3,
      new_roles_30d: 1,
      oldest_open_days: 100,
      reposted_roles: 1,
      member_matches: 1,
      samepath_url: "https://samepath.io/companies/fernwood.example",
    });
    expect(String(r.top_skills).split("; ")[0]).toBe("Go");
    expect(String(r.top_skills).split("; ").sort()).toEqual(
      ["Go", "Kafka", "PostgreSQL", "Terraform"].sort(),
    );
  });

  it("takes a lower bar when asked", async () => {
    const rows = await clayRows(db, { now, minRoles: 1 });
    expect(rows.map((r) => r.company)).toEqual(["Fernwood Labs", "Tiny Co"]);
    expect(rows[1]).toMatchObject({ open_roles: 1, top_skills: "Figma", member_matches: 0 });
  });
});
