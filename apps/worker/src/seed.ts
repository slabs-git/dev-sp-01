import { readFileSync } from "node:fs";
import type { AtsType, CompanySeed } from "@samepath/core";
import { companies, sources, type Db } from "@samepath/db";
import { sql } from "drizzle-orm";

export const DEFAULT_SEEDS = new URL("../../../data/seeds/tech-companies.csv", import.meta.url);

export function parseSeedCsv(text: string): CompanySeed[] {
  const [header, ...rows] = text.trim().split(/\r?\n/);
  if (header !== "name,domain,ats,slug") throw new Error(`unexpected seed header: ${header ?? ""}`);
  return rows.filter(Boolean).map((row) => {
    const [name = "", domain = "", ats = "", slug = ""] = row.split(",").map((c) => c.trim());
    if (!name || !domain || !ats || !slug) throw new Error(`bad seed row: ${row}`);
    return { name, domain: domain.toLowerCase().replace(/^www\./, ""), ats: ats as AtsType, slug };
  });
}

/** Upsert each seed company and its ATS source. Idempotent. Returns the number of sources. */
export async function loadSeeds(
  db: Db,
  seeds: CompanySeed[] = parseSeedCsv(readFileSync(DEFAULT_SEEDS, "utf8")),
) {
  for (const seed of seeds) {
    const [company] = await db
      .insert(companies)
      .values({ name: seed.name, domain: seed.domain, atsType: seed.ats, atsSlug: seed.slug })
      .onConflictDoUpdate({
        target: companies.domain,
        set: {
          name: sql`excluded.name`,
          atsType: sql`excluded.ats_type`,
          atsSlug: sql`excluded.ats_slug`,
        },
      })
      .returning({ id: companies.id });
    if (!company) continue;
    await db
      .insert(sources)
      .values({ kind: "ats", name: `${seed.ats}:${seed.slug}`, companyId: company.id })
      .onConflictDoUpdate({ target: sources.name, set: { companyId: company.id } });
  }
  return seeds.length;
}
