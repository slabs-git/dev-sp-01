import { companies, hiddenCompanies, jobs, sources, users } from "@samepath/db";
import { createTestDb } from "@samepath/db/testing";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  countJobs,
  parseSearchParams,
  searchFacets,
  searchJobs,
  toQueryString,
} from "../src/index.js";

const url = process.env.DATABASE_URL;
if (!url && process.env.CI) throw new Error("DATABASE_URL must be set in CI");
const testDb = url ? await createTestDb("search_hidden") : undefined;
afterAll(() => testDb?.close());

describe("hiddenBy param", () => {
  it("is never read from or written to URLs", () => {
    const id = "00000000-0000-0000-0000-000000000000";
    expect(parseSearchParams({ hiddenBy: id }).hiddenBy).toBeUndefined();
    expect(toQueryString({ ...parseSearchParams({ q: "x" }), hiddenBy: id })).toBe("?q=x");
  });
});

describe.skipIf(!testDb)("leaving out companies the person hid", () => {
  const db = testDb!.db;
  let alex = "";
  let sam = "";

  beforeAll(async () => {
    await db.execute(sql`truncate users, companies, sources, jobs cascade`);
    const [a, b] = await db
      .insert(users)
      .values([{ email: "alex@example.com" }, { email: "sam@example.com" }])
      .returning();
    alex = a!.id;
    sam = b!.id;
    const [fern, oak] = await db
      .insert(companies)
      .values([
        { name: "Fernwood", domain: "fernwood.example" },
        { name: "Oakline", domain: "oakline.example" },
      ])
      .returning();
    const [src] = await db.insert(sources).values({ kind: "direct", name: "direct" }).returning();
    await db.insert(jobs).values(
      [
        ["Backend Engineer", fern!.id],
        ["Data Engineer", fern!.id],
        ["Frontend Engineer", oak!.id],
      ].map(([title, companyId], i) => ({
        companyId: companyId!,
        sourceId: src!.id,
        externalId: String(i),
        title: title!,
        normalizedTitle: title!.toLowerCase(),
        descriptionHtml: "",
        descriptionText: "",
        applyUrl: "https://example.com",
        fingerprint: `f${i}`,
        remoteType: "remote" as const,
      })),
    );
    await db.insert(hiddenCompanies).values({ userId: alex, companyId: fern!.id });
  });

  const titles = async (p: ReturnType<typeof parseSearchParams>) =>
    (await searchJobs(db, p)).jobs.map((j) => j.title).sort();

  it("hides only that person's hidden companies, in results, counts and facets", async () => {
    const all = parseSearchParams({});
    expect(await titles({ ...all, hiddenBy: alex })).toEqual(["Frontend Engineer"]);
    expect(await countJobs(db, { ...all, hiddenBy: alex })).toBe(1);
    expect((await searchFacets(db, { ...all, hiddenBy: alex })).remote).toMatchObject({
      remote: 1,
    });
    expect(await titles({ ...all, hiddenBy: sam })).toHaveLength(3);
    expect(await titles(all)).toHaveLength(3);
  });

  it("still shows a hidden company asked for by name", async () => {
    const p = parseSearchParams({ company: "fernwood.example" });
    expect(await titles({ ...p, hiddenBy: alex })).toEqual(["Backend Engineer", "Data Engineer"]);
  });
});
