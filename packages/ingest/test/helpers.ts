import { readFileSync } from "node:fs";
import type { CompanySeed } from "@samepath/core";
import { Http, type FetchLike } from "../src/http.js";

export const fixture = (name: string): unknown =>
  JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), "utf8"));

export const seed = (ats: CompanySeed["ats"], slug: string): CompanySeed => ({
  name: slug,
  domain: `${slug}.com`,
  ats,
  slug,
});

/** An Http whose fetch answers from a map of URL -> [status, body], recording calls. */
export function fakeHttp(routes: Record<string, [number, unknown]>) {
  const calls: string[] = [];
  const fetchImpl: FetchLike = (url) => {
    calls.push(url);
    const [status, body] = routes[url] ?? [404, { error: "not found" }];
    return Promise.resolve(new Response(JSON.stringify(body), { status }));
  };
  return { http: new Http({ fetch: fetchImpl, sleep: () => Promise.resolve() }), calls };
}
