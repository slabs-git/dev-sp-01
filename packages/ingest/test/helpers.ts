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

type Reply = [status: number, body: unknown];

/**
 * An Http whose fetch answers from a map of URL -> [status, body], recording calls. A route can
 * also be a function of the parsed request body, for POST endpoints that page by body (Workday).
 */
export function fakeHttp(routes: Record<string, Reply | ((body: unknown) => Reply)>) {
  const calls: string[] = [];
  const fetchImpl: FetchLike = (url, init) => {
    calls.push(url);
    const route = routes[url];
    const [status, body] =
      typeof route === "function"
        ? route(typeof init?.body === "string" ? JSON.parse(init.body) : undefined)
        : (route ?? [404, { error: "not found" }]);
    return Promise.resolve(new Response(JSON.stringify(body), { status }));
  };
  return { http: new Http({ fetch: fetchImpl, sleep: () => Promise.resolve() }), calls };
}
