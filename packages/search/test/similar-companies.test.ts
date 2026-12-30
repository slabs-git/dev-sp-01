import { companies, hiddenCompanies, jobs, sources, users } from "@samepath/db";
import { createTestDb } from "@samepath/db/testing";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { similarCompanies } from "../src/index.js";

const url = process.env.DATABASE_URL;
if (!url && process.env.CI) throw new Error("DATABASE_URL must be set in CI");
const testDb = url ? await createTestDb("search_similar_companies") : undefined;
afterAll(() => testDb?.close());

describe.skipIf(!testDb)("similarCompanies", () => {
  const db = testDb!.db;
  const ids: Record<string, string> = {};

  beforeAll(async () => {
    await db.execute(sql`truncate companies, sources, jobs, users cascade`);
    const rows = await db
      .insert(companies)
      .values(
        ["Home", "Close", "Busy", "Thin", "Closed"].map((name) => ({
          name,
          domain: `${name.toLowerCase()}.example`,
        })),
      )
      .returning();
    for (const r of rows) ids[r.name] = r.id;
    const [src] = await db.insert(sources).values({ kind: "direct", name: "direct" }).returning();
    let n = 0;
    const job = (company: string, text: string, extra: Partial<typeof jobs.$inferInsert> = {}) => ({
      companyId: ids[company]!,
      sourceId: src!.id,
      externalId: String(++n),
      title: "Engineer",
      normalizedTitle: "engineer",
      descriptionHtml: "",
      descriptionText: text,
      applyUrl: "https://example.com",
      fingerprint: `f${n}`,
      ...extra,
    });
    await db.insert(jobs).values([
      job("Home", "Python and Postgres and Kubernetes"),
      // Shares all three skills in one role.
      job("Close", "Python, Postgres and Kubernetes"),
      // Shares two skills over three roles.
      job("Busy", "Python"),
      job("Busy", "Postgres"),
      job("Busy", "Python and Postgres"),
      // Only one skill: not similar enough.
      job("Thin", "Python"),
      job("Thin", "Python again"),
      // Its matching role closed.
      job("Closed", "Python and Postgres", { closedAt: new Date() }),
    ]);
  });

  const skills = ["python", "postgres", "kubernetes"];

  it("ranks companies by skills shared, then matching roles, and leaves out this one", async () => {
    expect(await similarCompanies(db, { companyId: ids.Home!, skills })).toEqual([
      { name: "Close", domain: "close.example", matching: 1, shared: skills },
      { name: "Busy", domain: "busy.example", matching: 3, shared: ["python", "postgres"] },
    ]);
  });

  it("leaves out companies the member hid", async () => {
    const [u] = await db.insert(users).values({ email: "hider@example.com" }).returning();
    await db.insert(hiddenCompanies).values({ userId: u!.id, companyId: ids.Close! });
    const out = await similarCompanies(db, { companyId: ids.Home!, skills, hiddenBy: u!.id });
    expect(out.map((c) => c.name)).toEqual(["Busy"]);
  });

  it("is empty without skills", async () => {
    expect(await similarCompanies(db, { companyId: ids.Home!, skills: [] })).toEqual([]);
  });
});
