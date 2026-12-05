import { readFileSync, writeFileSync } from "node:fs";
import type { AtsType, CompanySeed } from "@samepath/core";

export const SEEDS_PATH = new URL("../../../data/seeds/tech-companies.csv", import.meta.url);

export function readSeeds(): CompanySeed[] {
  const [, ...rows] = readFileSync(SEEDS_PATH, "utf8").trim().split("\n");
  return rows.map((row) => {
    const [name = "", domain = "", ats = "", slug = ""] = row.split(",");
    return { name, domain, ats: ats as AtsType, slug };
  });
}

export function writeSeeds(seeds: CompanySeed[]): void {
  const lines = [
    "name,domain,ats,slug",
    ...seeds.map((s) => [s.name, s.domain, s.ats, s.slug].join(",")),
  ];
  writeFileSync(SEEDS_PATH, lines.join("\n") + "\n");
}
