import { rateLimits } from "@samepath/db";
import { createTestDb } from "@samepath/db/testing";
import { sql } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import {
  clientIp,
  LIMITS,
  parseDsn,
  pruneRateLimits,
  pseudonymousId,
  rateLimit,
  reportError,
  track,
} from "../src/index.js";

const url = process.env.DATABASE_URL;
if (!url && process.env.CI) throw new Error("DATABASE_URL must be set in CI");
const testDb = url ? await createTestDb("ops") : undefined;
afterAll(() => testDb?.close());

function recorder(status = 200) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetch = (u: string, init: RequestInit) => {
    calls.push({ url: u, init });
    return Promise.resolve(new Response("{}", { status }));
  };
  return { calls, fetch };
}

describe.skipIf(!testDb)("rateLimit", () => {
  const db = testDb!.db;

  it("allows up to the max per window, then blocks until the next window", async () => {
    await db.execute(sql`truncate rate_limits`);
    const t = new Date("2026-11-28T10:15:00Z");
    const results = [];
    for (let i = 0; i < 4; i++) results.push(await rateLimit(db, "test:a", 3, 3600, t));
    expect(results.map((r) => [r.ok, r.count])).toEqual([
      [true, 1],
      [true, 2],
      [true, 3],
      [false, 4],
    ]);
    expect(results[0]?.resetAt).toEqual(new Date("2026-11-28T11:00:00Z"));
    expect((await rateLimit(db, "test:b", 3, 3600, t)).ok).toBe(true); // other keys are separate
    expect((await rateLimit(db, "test:a", 3, 3600, new Date("2026-11-28T11:00:01Z"))).count).toBe(
      1,
    );
  });

  it("prunes old windows", async () => {
    await db.execute(sql`truncate rate_limits`);
    await rateLimit(db, "old", 1, 3600, new Date("2026-11-20T00:00:00Z"));
    await rateLimit(db, "new", 1, 3600, new Date("2026-11-28T00:00:00Z"));
    expect(await pruneRateLimits(db, new Date("2026-11-28T12:00:00Z"))).toBe(1);
    expect((await db.select().from(rateLimits)).map((r) => r.key)).toEqual(["new"]);
  });
});

describe("clientIp and limits", () => {
  it("reads the first forwarded address, then x-real-ip", () => {
    const h = (o: Record<string, string>) => ({ get: (k: string) => o[k] ?? null });
    expect(clientIp(h({ "x-forwarded-for": "203.0.113.5, 10.0.0.1" }))).toBe("203.0.113.5");
    expect(clientIp(h({ "x-real-ip": " 198.51.100.7 " }))).toBe("198.51.100.7");
    expect(clientIp(h({}))).toBe("unknown");
    expect(LIMITS.signInPerEmail.max).toBeGreaterThan(0);
  });
});

describe("track", () => {
  it("does nothing without a key", async () => {
    const { calls, fetch } = recorder();
    expect(await track("job_viewed", { jobId: "j" }, { fetch })).toBe(false);
    expect(calls).toHaveLength(0);
  });

  it("sends a pseudonymous, person-less event to PostHog", async () => {
    const { calls, fetch } = recorder();
    expect(
      await track(
        "job_saved",
        { jobId: "j1", userId: "user-1" },
        { posthogKey: "phc_x", posthogHost: "https://eu.i.posthog.com/", fetch },
      ),
    ).toBe(true);
    expect(calls[0]?.url).toBe("https://eu.i.posthog.com/capture/");
    const body = JSON.parse(calls[0]!.init.body as string) as Record<string, unknown>;
    expect(body).toMatchObject({
      api_key: "phc_x",
      event: "job_saved",
      properties: { jobId: "j1", $process_person_profile: false },
    });
    expect(body.distinct_id).not.toContain("user-1");
    expect(JSON.stringify(body)).not.toContain("user-1");
    await track("job_viewed", {}, { posthogKey: "phc_x", fetch });
    expect(calls[1]?.url).toBe("https://us.i.posthog.com/capture/");
  });

  it("never throws when PostHog is down", async () => {
    const fetch = () => Promise.reject(new Error("offline"));
    expect(await track("job_viewed", {}, { posthogKey: "k", fetch })).toBe(false);
  });

  it("hashes user ids stably", () => {
    expect(pseudonymousId("u", "s")).toBe(pseudonymousId("u", "s"));
    expect(pseudonymousId("u", "s")).not.toBe(pseudonymousId("u", "t"));
    expect(pseudonymousId(null)).toBe("anonymous");
  });
});

describe("reportError", () => {
  const quiet = <T>(fn: () => Promise<T>) => {
    const original = console.error;
    console.error = () => undefined;
    return fn().finally(() => (console.error = original));
  };

  it("parses DSNs", () => {
    expect(parseDsn("https://abc123@o1.ingest.sentry.io/4507")).toEqual({
      endpoint: "https://o1.ingest.sentry.io/api/4507/envelope/",
      auth: "Sentry sentry_version=7, sentry_client=samepath/1.0, sentry_key=abc123",
    });
    expect(parseDsn("not a url")).toBeNull();
    expect(parseDsn("https://o1.ingest.sentry.io/4507")).toBeNull();
  });

  it("only logs without a DSN", async () => {
    const { calls, fetch } = recorder();
    expect(await quiet(() => reportError(new Error("boom"), {}, { fetch }))).toBe(false);
    expect(calls).toHaveLength(0);
  });

  it("sends an envelope with the exception, tags and stack frames", async () => {
    const { calls, fetch } = recorder();
    const ok = await quiet(() =>
      reportError(
        new TypeError("bad thing"),
        { path: "/jobs", method: undefined },
        { sentryDsn: "https://k@sentry.example/9", environment: "test", release: "abc", fetch },
      ),
    );
    expect(ok).toBe(true);
    expect(calls[0]?.url).toBe("https://sentry.example/api/9/envelope/");
    const [header, item, event] = (calls[0]!.init.body as string)
      .split("\n")
      .map((l) => JSON.parse(l) as Record<string, unknown>);
    expect(header?.event_id).toBe(event?.event_id);
    expect(item).toEqual({ type: "event" });
    expect(event).toMatchObject({
      level: "error",
      environment: "test",
      release: "abc",
      tags: { path: "/jobs" },
    });
    const values = (
      event?.exception as {
        values: { type: string; value: string; stacktrace: { frames: unknown[] } }[];
      }
    ).values;
    expect(values[0]).toMatchObject({ type: "TypeError", value: "bad thing" });
    expect(values[0]?.stacktrace.frames.length).toBeGreaterThan(0);
    expect(
      await quiet(() =>
        reportError(
          "a string",
          {},
          {
            sentryDsn: "https://k@sentry.example/9",
            fetch: () => Promise.reject(new Error("down")),
          },
        ),
      ),
    ).toBe(false);
  });
});

describe("configuration from the environment", () => {
  it("reads POSTHOG_* and SENTRY_* and uses the global fetch", async () => {
    const saved = { ...process.env };
    const calls: string[] = [];
    const original = globalThis.fetch;
    const originalError = console.error;
    globalThis.fetch = ((u: string) => (
      calls.push(u),
      Promise.resolve(new Response("{}"))
    )) as typeof fetch;
    console.error = () => undefined;
    try {
      process.env.POSTHOG_KEY = "phc_env";
      delete process.env.POSTHOG_HOST;
      process.env.SENTRY_DSN = "https://k@sentry.example/3";
      process.env.RELEASE = "r1";
      expect(await track("signed_up", {})).toBe(true);
      expect(await reportError(new Error("x"))).toBe(true);
      expect(calls).toEqual([
        "https://us.i.posthog.com/capture/",
        "https://sentry.example/api/3/envelope/",
      ]);
    } finally {
      globalThis.fetch = original;
      console.error = originalError;
      process.env = saved;
    }
  });
});
