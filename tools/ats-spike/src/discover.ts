/** Keep only candidate boards that exist and list at least one job; write the seed CSV. */
import type { CompanySeed } from "@samepath/core";
import { adapters, Http } from "@samepath/ingest";
import { CANDIDATES, SPIKE_ATS } from "./candidates.js";
import { writeSeeds } from "./seeds.js";

const http = new Http();
const kept: CompanySeed[] = [];

for (const ats of SPIKE_ATS) {
  const adapter = adapters[ats];
  if (!adapter) continue;
  const list = CANDIDATES[ats as keyof typeof CANDIDATES];
  const results = await Promise.all(
    list.map(async ([name, slug, domain]) => {
      const seed: CompanySeed = { name, domain, ats, slug };
      try {
        const count = adapter.count
          ? await adapter.count(seed, http)
          : (await adapter.fetch(seed, http))?.length;
        return { seed, count: count ?? 0 };
      } catch (err) {
        return { seed, count: 0, error: String(err) };
      }
    }),
  );
  for (const r of results) {
    console.log(
      `${ats.padEnd(15)} ${r.seed.slug.padEnd(14)} ${r.count > 0 ? `${r.count} jobs` : (r.error ?? "no board / empty")}`,
    );
    if (r.count > 0) kept.push(r.seed);
  }
}

writeSeeds(kept);
console.log(`\nwrote ${kept.length} seeds`);
