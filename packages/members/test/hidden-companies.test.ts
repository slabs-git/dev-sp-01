import { companies, users } from "@samepath/db";
import { createTestDb } from "@samepath/db/testing";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  hideCompany,
  hideCompanyByDomain,
  isCompanyHidden,
  listHiddenCompanies,
  showCompany,
} from "../src/index.js";

const url = process.env.DATABASE_URL;
if (!url && process.env.CI) throw new Error("DATABASE_URL must be set in CI");
const testDb = url ? await createTestDb("hidden_companies") : undefined;
afterAll(() => testDb?.close());

describe.skipIf(!testDb)("hidden companies", () => {
  const db = testDb!.db;
  let alex = "";
  let fern = "";
  let oak = "";

  beforeAll(async () => {
    await db.execute(sql`truncate users, companies cascade`);
    const [a] = await db.insert(users).values({ email: "alex@example.com" }).returning();
    alex = a!.id;
    const rows = await db
      .insert(companies)
      .values([
        { name: "Oakline", domain: "oakline.example" },
        { name: "Fernwood", domain: "fernwood.example" },
      ])
      .returning();
    oak = rows[0]!.id;
    fern = rows[1]!.id;
  });

  it("hides, lists by name, and shows again", async () => {
    expect(await hideCompany(db, alex, oak)).toBe(true);
    expect(await hideCompany(db, alex, fern)).toBe(true);
    expect(await hideCompany(db, alex, fern)).toBe(true); // twice is fine
    expect((await listHiddenCompanies(db, alex)).map((c) => c.name)).toEqual([
      "Fernwood",
      "Oakline",
    ]);
    expect(await isCompanyHidden(db, alex, oak)).toBe(true);
    await showCompany(db, alex, oak);
    expect(await isCompanyHidden(db, alex, oak)).toBe(false);
    expect((await listHiddenCompanies(db, alex)).map((c) => c.domain)).toEqual([
      "fernwood.example",
    ]);
  });

  it("hides by domain too", async () => {
    expect(await hideCompanyByDomain(db, alex, "Oakline.example")).toBe(true);
    expect(await isCompanyHidden(db, alex, oak)).toBe(true);
    expect(await hideCompanyByDomain(db, alex, "nowhere.example")).toBe(false);
    expect(await hideCompanyByDomain(db, alex, "")).toBe(false);
    await showCompany(db, alex, oak);
  });

  it("refuses ids that aren't companies", async () => {
    expect(await hideCompany(db, alex, "not-a-uuid")).toBe(false);
    expect(await hideCompany(db, alex, "00000000-0000-0000-0000-000000000000")).toBe(false);
    expect(await isCompanyHidden(db, alex, "nope")).toBe(false);
  });
});
