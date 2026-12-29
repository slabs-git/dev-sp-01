import { mkdtemp, readdir, utimes } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { companies, jobs, sources } from "@samepath/db";
import { createTestDb } from "@samepath/db/testing";
import { Http, type FetchLike } from "@samepath/ingest";
import { eq, isNull, sql } from "drizzle-orm";
import { readFileSync } from "node:fs";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { FAILING_AFTER, recategorizeJobs, runAllSources, runSource } from "../src/ingest.js";
import { DiskRawStore, nullRawStore } from "../src/raw-store.js";
import { parseCompanyProfilesCsv } from "@samepath/core";
import {
  DEFAULT_PROFILES,
  DEFAULT_SEEDS,
  loadCompanyProfiles,
  loadSeeds,
  parseSeedCsv,
} from "../src/seed.js";

const url = process.env.DATABASE_URL;
if (!url && process.env.CI) throw new Error("DATABASE_URL must be set in CI");
const testDb = url ? await createTestDb("worker") : undefined;
afterAll(() => testDb?.close());

const fixture = (name: string) =>
  JSON.parse(
    readFileSync(
      new URL(`../../../packages/ingest/test/fixtures/${name}.json`, import.meta.url),
      "utf8",
    ),
  ) as { jobs: { id: string }[] };

/** An Http whose responses we control per call. */
function httpReturning(respond: () => [number, unknown]) {
  const fetchImpl: FetchLike = () => {
    const [status, body] = respond();
    return Promise.resolve(new Response(JSON.stringify(body), { status }));
  };
  return new Http({ fetch: fetchImpl, retries: 0, sleep: () => Promise.resolve() });
}

const SEEDS = parseSeedCsv(
  "name,domain,ats,slug\nRamp,www.Ramp.com,ashby,ramp\nNo Adapter Co,noadapter.com,workable,noadapter\n",
);

describe.skipIf(!testDb)("ingestion", () => {
  const db = testDb!.db;

  const rampSource = async () => {
    const [row] = await db
      .select({ source: sources, company: companies })
      .from(sources)
      .innerJoin(companies, eq(sources.companyId, companies.id))
      .where(eq(sources.name, "ashby:ramp"));
    return row!;
  };

  beforeEach(async () => {
    await db.execute(sql`truncate companies, sources, jobs cascade`);
    await loadSeeds(db, SEEDS);
  });

  it("loads seeds idempotently, normalizing domains", async () => {
    await loadSeeds(db, SEEDS);
    const rows = await db.select().from(companies);
    expect(rows.map((r) => r.domain).sort()).toEqual(["noadapter.com", "ramp.com"]);
    expect(await db.select().from(sources)).toHaveLength(2);
  });

  it("sets size, stage and funding on companies we have, skipping the rest", async () => {
    const profiles = parseCompanyProfilesCsv(
      [
        "domain,size,stage,last_round_usd_m,last_round_month,source_url,checked_on",
        "RAMP.com,1001-5000,late,750,2026-06,https://example.com/ramp,2026-12-09",
        "unknown.example,1-50,seed,,,,2026-12-09",
      ].join("\n"),
    );
    expect(await loadCompanyProfiles(db, profiles)).toBe(1);
    const [ramp] = await db.select().from(companies).where(eq(companies.domain, "ramp.com"));
    expect(ramp).toMatchObject({
      sizeBand: "1001-5000",
      stage: "late",
      lastRoundUsdM: 750,
      lastRoundOn: "2026-06-01",
      profileSourceUrl: "https://example.com/ramp",
      profileCheckedOn: "2026-12-09",
    });
  });

  it("has a profile row for every seed company, and only for seed companies", () => {
    const seeds = parseSeedCsv(readFileSync(DEFAULT_SEEDS, "utf8")).map((s) => s.domain);
    const profiles = parseCompanyProfilesCsv(readFileSync(DEFAULT_PROFILES, "utf8")).map(
      (p) => p.domain,
    );
    expect(new Set(profiles).size).toBe(profiles.length);
    expect(profiles.filter((d) => !seeds.includes(d))).toEqual([]);
  });

  it("reads each seed company's industry, and loads it", async () => {
    const seeds = parseSeedCsv(
      "name,domain,ats,slug,industry\nCare Co,care.example,workday,care/wd5/External,healthcare\nNew Co,new.example,ashby,newco,\n",
    );
    expect(seeds.map((s) => s.industry)).toEqual(["healthcare", undefined]);
    await loadSeeds(db, seeds);
    const rows = await db.select().from(companies).where(eq(companies.domain, "care.example"));
    expect(rows[0]?.industry).toBe("healthcare");
    // Every company in the shipped seed file has a known industry.
    expect(parseSeedCsv(readFileSync(DEFAULT_SEEDS, "utf8")).every((s) => s.industry)).toBe(true);
  });

  it("sets each job's category from its title, and recategorize fixes old rows", async () => {
    const http = httpReturning(() => [200, fixture("ashby")]);
    const { source, company } = await rampSource();
    await runSource(db, source, company, { http, rawStore: nullRawStore });
    const categories = async () => (await db.select().from(jobs)).map((j) => j.category);
    expect((await categories()).every((c) => c !== "other")).toBe(true);
    await db.update(jobs).set({ category: "other" });
    expect(await recategorizeJobs(db)).toBe(2);
    expect((await categories()).every((c) => c !== "other")).toBe(true);
    expect(await recategorizeJobs(db)).toBe(0);
  });

  it("rejects malformed seed files", () => {
    expect(() => parseSeedCsv("wrong,header\n")).toThrow("unexpected seed header");
    expect(() =>
      parseSeedCsv("name,domain,ats,slug,industry\nA,a.example,ashby,a,spaceships\n"),
    ).toThrow("unknown industry");
    expect(() => parseSeedCsv("name,domain,ats,slug\nOnly Name,,,\n")).toThrow("bad seed row");
  });

  it("upserts jobs, closes ones that disappear for 24 h, and reopens ones that return", async () => {
    const board = fixture("ashby");
    const t0 = new Date("2026-11-01T00:00:00Z");
    let body: unknown = board;
    const http = httpReturning(() => [200, body]);
    const { source, company } = await rampSource();

    const first = await runSource(db, source, company, { http, rawStore: nullRawStore, now: t0 });
    expect(first).toMatchObject({
      status: "ok",
      fetched: 2,
      upserted: 2,
      closed: 0,
      normalizeErrors: 0,
    });
    const inserted = await db.select().from(jobs);
    expect(inserted.find((j) => j.salaryMin === 211400)).toMatchObject({
      salaryMax: 290600,
      salaryCurrency: "USD",
      salaryPeriod: "year",
      salaryFromText: false,
      remoteType: "hybrid",
    });
    expect(inserted[0]!.descriptionText).not.toContain("<");

    // The second job vanishes from the feed. 12 h later it is still open; 25 h later it closes.
    body = { ...board, jobs: board.jobs.slice(0, 1) };
    await runSource(db, (await rampSource()).source, company, {
      http,
      rawStore: nullRawStore,
      now: new Date(t0.getTime() + 12 * 3_600_000),
    });
    expect(await db.select().from(jobs).where(isNull(jobs.closedAt))).toHaveLength(2);
    const later = await runSource(db, (await rampSource()).source, company, {
      http,
      rawStore: nullRawStore,
      now: new Date(t0.getTime() + 25 * 3_600_000),
    });
    expect(later.closed).toBe(1);
    expect(await db.select().from(jobs).where(isNull(jobs.closedAt))).toHaveLength(1);

    // It comes back: open again, same row.
    body = board;
    await runSource(db, (await rampSource()).source, company, {
      http,
      rawStore: nullRawStore,
      now: new Date(t0.getTime() + 30 * 3_600_000),
    });
    const all = await db.select().from(jobs);
    expect(all).toHaveLength(2);
    expect(all.every((j) => j.closedAt === null)).toBe(true);
    expect((await rampSource()).source).toMatchObject({ status: "active", errorCount: 0 });
  });

  it("records what a listing says about visa sponsorship, and updates it when the text changes", async () => {
    const board = fixture("ashby") as { jobs: { id: string; descriptionHtml: string }[] };
    const withText = (text: string) => ({
      ...board,
      jobs: board.jobs.map((j, i) =>
        i === 0 ? { ...j, descriptionHtml: `${j.descriptionHtml}<p>${text}</p>` } : j,
      ),
    });
    let body: unknown = withText("We sponsor H-1B visas for this role.");
    const http = httpReturning(() => [200, body]);
    const { source, company } = await rampSource();
    const t0 = new Date("2026-11-01T00:00:00Z");
    await runSource(db, source, company, { http, rawStore: nullRawStore, now: t0 });
    const visa = async (): Promise<Record<string, string>> =>
      Object.fromEntries(
        (await db.select().from(jobs)).map((j) => [j.externalId, j.visaSponsorship]),
      );
    expect(await visa()).toEqual({
      [board.jobs[0]!.id]: "yes",
      [board.jobs[1]!.id]: "unknown",
    });

    body = withText("We are unable to sponsor visas.");
    await runSource(db, (await rampSource()).source, company, {
      http,
      rawStore: nullRawStore,
      now: new Date(t0.getTime() + 3_600_000),
    });
    expect((await visa())[board.jobs[0]!.id]).toBe("no");
  });

  it("skips duplicate ids within one feed and counts normalize errors", async () => {
    const board = fixture("ashby");
    const broken = { ...board.jobs[0], id: "broken", jobUrl: "not a url", applyUrl: null };
    const http = httpReturning(() => [
      200,
      { ...board, jobs: [board.jobs[0], board.jobs[0], broken] },
    ]);
    const { source, company } = await rampSource();
    const r = await runSource(db, source, company, { http, rawStore: nullRawStore });
    expect(r).toMatchObject({ fetched: 3, upserted: 1, normalizeErrors: 1 });
  });

  it("marks a source degraded, then failing, after repeated errors", async () => {
    const http = httpReturning(() => [500, { error: "boom" }]);
    for (let i = 1; i <= 3; i++) {
      const { source, company } = await rampSource();
      const r = await runSource(db, source, company, { http, rawStore: nullRawStore });
      expect(r.status).toBe("error");
      expect((await rampSource()).source).toMatchObject({
        errorCount: i,
        status: i >= 3 ? "failing" : "degraded",
      });
    }
  });

  it("closes every job once the board has stayed gone", async () => {
    let status = 200;
    const http = httpReturning(() => [status, fixture("ashby")]);
    const { source, company } = await rampSource();
    await runSource(db, source, company, { http, rawStore: nullRawStore });
    status = 404;
    // One 404 can be a blip: the jobs stay open until the board is missing FAILING_AFTER times.
    for (let run = 1; run < FAILING_AFTER; run++) {
      const r = await runSource(db, (await rampSource()).source, company, {
        http,
        rawStore: nullRawStore,
      });
      expect(r).toMatchObject({ status: "not_found", closed: 0 });
      expect((await rampSource()).source.status).toBe("degraded");
    }
    const r = await runSource(db, (await rampSource()).source, company, {
      http,
      rawStore: nullRawStore,
    });
    expect(r).toMatchObject({ status: "not_found", closed: 2 });
    expect((await rampSource()).source.status).toBe("failing");
  });

  it("runs all sources, reporting ones without an adapter", async () => {
    const http = httpReturning(() => [200, fixture("ashby")]);
    const results = await runAllSources(db, { http, rawStore: nullRawStore, concurrency: 2 });
    expect(results.map((r) => [r.source, r.status])).toEqual([
      ["ashby:ramp", "ok"],
      ["workable:noadapter", "error"],
    ]);
    const only = await runAllSources(db, { http, rawStore: nullRawStore, only: ["ashby:ramp"] });
    expect(only).toHaveLength(1);
    // A storage or database error is reported for that source instead of failing the whole run.
    const broken = { ...nullRawStore, put: () => Promise.reject(new Error("disk full")) };
    const failed = await runAllSources(db, { http, rawStore: broken, only: ["ashby:ramp"] });
    expect(failed).toMatchObject([{ source: "ashby:ramp", status: "error", error: "disk full" }]);
  });
});

describe("DiskRawStore", () => {
  it("writes gzipped payloads per source and prunes old ones", async () => {
    const dir = await mkdtemp(join(tmpdir(), "raw-"));
    const store = new DiskRawStore(dir);
    await store.put("ashby:ramp", new Date("2026-01-01T00:00:00Z"), [{ id: 1 }]);
    await store.put("ashby:ramp", new Date("2026-01-02T00:00:00Z"), [{ id: 2 }]);
    const folder = join(dir, "ashby_ramp");
    const files = await readdir(folder);
    expect(files).toHaveLength(2);
    const old = new Date(Date.now() - 40 * 86_400_000);
    await utimes(join(folder, files[0]!), old, old);
    expect(await store.prune(30)).toBe(1);
    expect(await new DiskRawStore(join(dir, "missing")).prune(30)).toBe(0);
    expect(await nullRawStore.prune(30)).toBe(0);
  });
});

describe.skipIf(!testDb)("demo data", () => {
  it("loads idempotently, with one closed job", async () => {
    const { loadDemoData } = await import("../src/demo.js");
    const db = testDb!.db;
    expect(await loadDemoData(db)).toBe(14);
    expect(await loadDemoData(db)).toBe(14);
    const rows = await db
      .select()
      .from(jobs)
      .where(sql`${jobs.externalId} like 'demo-%'`);
    expect(rows).toHaveLength(15);
    expect(rows.filter((r) => r.closedAt)).toHaveLength(1);
  });
});

describe.skipIf(!testDb)("demo cards", () => {
  it("loads idempotently, with tiers that follow completion and verification", async () => {
    const { loadDemoCards } = await import("../src/demo-cards.js");
    const { cardSummary, getPublicProfile } = await import("@samepath/members");
    const db = testDb!.db;
    expect(await loadDemoCards(db)).toBe(3);
    expect(await loadDemoCards(db)).toBe(3);
    const tier = async (handle: string) => {
      const p = await getPublicProfile(db, handle);
      if (!p) throw new Error(`no card ${handle}`);
      return cardSummary(p);
    };
    expect(await tier("demo-mae-lindqvist")).toMatchObject({ rarity: "evergreen", verified: 3 });
    expect(await tier("demo-ren-okafor")).toMatchObject({ rarity: "bloom", verified: 1 });
    expect(await tier("demo-ash-patel")).toMatchObject({ rarity: "seed", verified: 0 });
  });
});

describe.skipIf(!testDb)("daily notifications", () => {
  it("runs the daily nudges without failing on an empty day", async () => {
    const { sendDailyNotifications } = await import("../src/alerts.js");
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const result = await sendDailyNotifications(testDb!.db);
    expect(result).toEqual({
      matches: expect.any(Number) as number,
      closed: 0,
      interviews: 0,
      pruned: 0,
    });
    log.mockRestore();
  });
});
