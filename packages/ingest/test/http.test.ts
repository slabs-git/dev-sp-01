import { describe, expect, it } from "vitest";
import { Http, HttpError, type FetchLike } from "../src/http.js";

function sequence(statuses: number[]) {
  const calls: string[] = [];
  const fetchImpl: FetchLike = (url) => {
    calls.push(url);
    const status = statuses.shift() ?? 200;
    return Promise.resolve(new Response(JSON.stringify({ ok: status }), { status }));
  };
  return { fetchImpl, calls };
}

describe("Http", () => {
  it("retries 5xx and 429, then succeeds", async () => {
    const { fetchImpl, calls } = sequence([503, 429, 200]);
    const sleeps: number[] = [];
    const http = new Http({
      fetch: fetchImpl,
      sleep: (ms) => (sleeps.push(ms), Promise.resolve()),
    });
    expect(await http.getJson("https://example.com/a")).toEqual({ ok: 200 });
    expect(calls).toHaveLength(3);
    expect(sleeps).toEqual([500, 1000]);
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
