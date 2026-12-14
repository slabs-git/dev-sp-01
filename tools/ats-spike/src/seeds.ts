import { existsSync, readFileSync, writeFileSync } from "node:fs";
import type { AtsType, CompanySeed } from "@samepath/core";

export const SEEDS_PATH = new URL("../../../data/seeds/companies.csv", import.meta.url);

export function readSeeds(): CompanySeed[] {
  if (!existsSync(SEEDS_PATH)) return [];
  const [, ...rows] = readFileSync(SEEDS_PATH, "utf8").trim().split("\n");
  return rows.map((row) => {
    const [name = "", domain = "", ats = "", slug = "", industry = ""] = row.split(",");
    return { name, domain, ats: ats as AtsType, slug, ...(industry ? { industry } : {}) };
  });
}

/** Rewrite the seed file. Candidates carry no industry, so each keeps the one already on file. */
export function writeSeeds(seeds: CompanySeed[]): void {
  const known = new Map(readSeeds().map((s) => [s.domain, s.industry ?? ""]));
  const lines = [
    "name,domain,ats,slug,industry",
    ...seeds.map((s) =>
      [s.name, s.domain, s.ats, s.slug, s.industry ?? known.get(s.domain) ?? ""].join(","),
    ),
  ];
  writeFileSync(SEEDS_PATH, lines.join("\n") + "\n");
}
