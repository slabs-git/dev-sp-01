import { describe, expect, it } from "vitest";
import {
  Http,
  HttpError,
  MAX_RETRY_AFTER_MS,
  MAX_SLOWDOWN,
  retryAfterMs,
  type FetchLike,
} from "../src/http.js";

function sequence(statuses: number[]) {
  const calls: string[] = [];
  const fetchImpl: FetchLike = (url) => {
    calls.push(url);
    const status = statuses.shift() ?? 200;
    return Promise.resolve(new Response(JSON.stringify({ ok: status }), { status }));
  };
  return { fetchImpl, calls };
}

/** A clock that only moves when the code under test sleeps. */
function fakeClock() {
  let t = Date.parse("2026-12-18T12:00:00Z");
  const sleeps: number[] = [];
  return {
    sleeps,
    now: () => t,
    sleep: (ms: number) => {
      sleeps.push(ms);
      t += ms;
      return Promise.resolve();
    },
  };
}

describe("Http", () => {
  it("retries 5xx and 429, then succeeds", async () => {
    const { fetchImpl, calls } = sequence([503, 429, 200]);
    const clock = fakeClock();
    const http = new Http({ fetch: fetchImpl, ...clock });
    expect(await http.getJson("https://example.com/a")).toEqual({ ok: 200 });
    expect(calls).toHaveLength(3);
    // 500 ms after the 503; a full second after the 429, which has no Retry-After.
    expect(clock.sleeps).toEqual([500, 1000]);
  });

  it("waits as long as Retry-After asks, in seconds or as a date, within a cap", () => {
    const now = Date.parse("2026-12-18T12:00:00Z");
    expect(retryAfterMs("3", now)).toBe(3000);
    expect(retryAfterMs("0.5", now)).toBe(500);
    expect(retryAfterMs("Fri, 18 Dec 2026 12:00:07 GMT", now)).toBe(7000);
    expect(retryAfterMs("Fri, 18 Dec 2026 11:00:00 GMT", now)).toBe(0);
    expect(retryAfterMs("86400", now)).toBe(MAX_RETRY_AFTER_MS);
    expect(retryAfterMs("soon", now)).toBeNull();
    expect(retryAfterMs(null, now)).toBeNull();
  });

  it("on a 429, pauses the whole host for Retry-After and then spaces it out more", async () => {
    const clock = fakeClock();
    const statuses = [429, 200, 200, 200];
    const fetchImpl: FetchLike = () => {
      const status = statuses.shift() ?? 200;
      return Promise.resolve(
        new Response("{}", { status, headers: status === 429 ? { "retry-after": "2" } : {} }),
      );
    };
    const http = new Http({ fetch: fetchImpl, ...clock });
    const host = "acme.wd5.myworkdayjobs.com";
    const url = `https://${host}/wday/cxs/acme/External/jobs`;
    await http.getJson(url);
    expect(clock.sleeps[0]).toBe(2000);
    // Doubled by the 429, then eased by a tenth when the retry succeeded.
    expect(http.slowdownFor(host)).toBeCloseTo(1.8);
    // The next requests to that host wait twice the usual 250 ms gap, easing back as they succeed.
    await http.getJson(url);
    await http.getJson(url);
    expect(clock.sleeps.slice(1)).toEqual([500, 450]);
    expect(http.slowdownFor(host)).toBeCloseTo(1.458);
    // Other hosts are untouched.
    expect(http.slowdownFor("other.wd5.myworkdayjobs.com")).toBe(1);
  });

  it("keeps waiting through several 429s without spending the error budget, then gives up", async () => {
    const clock = fakeClock();
    const { fetchImpl, calls } = sequence([429, 429, 429, 200]);
    const http = new Http({ fetch: fetchImpl, retries: 0, ...clock });
    expect(await http.getJson("https://example.com/a")).toEqual({ ok: 200 });
    expect(calls).toHaveLength(4);
    expect(clock.sleeps.slice(0, 3)).toEqual([1000, 2000, 4000]);
    expect(http.slowdownFor("example.com")).toBeLessThanOrEqual(MAX_SLOWDOWN);

    const always = sequence(Array<number>(10).fill(429));
    const stubborn = new Http({ fetch: always.fetchImpl, rateLimitRetries: 2, ...fakeClock() });
    await expect(stubborn.getJson("https://example.com/a")).rejects.toThrow("HTTP 429");
    expect(always.calls).toHaveLength(3);
  });

  it("honours Retry-After on a 503 too", async () => {
    const clock = fakeClock();
    let first = true;
    const fetchImpl: FetchLike = () => {
      const res = first
        ? new Response("{}", { status: 503, headers: { "retry-after": "5" } })
        : new Response("{}", { status: 200 });
      first = false;
      return Promise.resolve(res);
    };
    const http = new Http({ fetch: fetchImpl, ...clock });
    await http.getJson("https://example.com/a");
    expect(clock.sleeps).toEqual([5000]);
  });

  it("gives up after the retry budget", async () => {
    const { fetchImpl } = sequence([500, 500, 500]);
    const http = new Http({ fetch: fetchImpl, retries: 2, sleep: () => Promise.resolve() });
    await expect(http.getJson("https://example.com/a")).rejects.toBeInstanceOf(HttpError);
  });

  it("retries network errors and timeouts, then gives up", async () => {
    let calls = 0;
    const flaky: FetchLike = () => {
      calls++;
      return calls < 2
        ? Promise.reject(new TypeError("fetch failed"))
        : Promise.resolve(new Response("{}", { status: 200 }));
    };
    const http = new Http({ fetch: flaky, sleep: () => Promise.resolve() });
    expect(await http.getJson("https://example.com/a")).toEqual({});
    expect(calls).toBe(2);
    const down: FetchLike = () => Promise.reject(new TypeError("fetch failed"));
    const http2 = new Http({ fetch: down, retries: 1, sleep: () => Promise.resolve() });
    await expect(http2.getJson("https://example.com/a")).rejects.toThrow("fetch failed");
  });

  it("does not retry other 4xx", async () => {
    const { fetchImpl, calls } = sequence([403]);
    const http = new Http({ fetch: fetchImpl, sleep: () => Promise.resolve() });
    await expect(http.getJson("https://example.com/a")).rejects.toThrow("HTTP 403");
    expect(calls).toHaveLength(1);
  });

  it("spaces requests to the same host", async () => {
    const { fetchImpl } = sequence([200, 200, 200]);
    const waits: number[] = [];
    const http = new Http({
      fetch: fetchImpl,
      minIntervalMs: { "api.lever.co": 1000 },
      sleep: (ms) => (waits.push(ms), Promise.resolve()),
    });
    await Promise.all([1, 2, 3].map((i) => http.getJson(`https://api.lever.co/v0/postings/x${i}`)));
    expect(waits).toHaveLength(2);
    expect(waits[1]!).toBeGreaterThan(waits[0]!);
    expect(waits[0]!).toBeGreaterThan(900);
  });

  it("applies a .domain interval to every host under it", async () => {
    const { fetchImpl } = sequence([200, 200]);
    const waits: number[] = [];
    const http = new Http({ fetch: fetchImpl, sleep: (ms) => (waits.push(ms), Promise.resolve()) });
    const url = "https://acme.wd1.myworkdayjobs.com/wday/cxs/acme/External/jobs";
    await Promise.all([http.getJson(url), http.getJson(url)]);
    expect(waits).toHaveLength(1);
    expect(waits[0]!).toBeGreaterThan(150);
  });

  it("posts a JSON body", async () => {
    const seen: RequestInit[] = [];
    const http = new Http({
      fetch: (_url, init) => {
        seen.push(init!);
        return Promise.resolve(new Response('{"total":0}', { status: 200 }));
      },
    });
    expect(await http.postJson("https://example.com/jobs", { offset: 20 })).toEqual({ total: 0 });
    expect(seen[0]).toMatchObject({ method: "POST", body: '{"offset":20}' });
    expect(new Headers(seen[0]!.headers).get("content-type")).toBe("application/json");
  });
});
