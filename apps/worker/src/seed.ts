import { readFileSync } from "node:fs";
import {
  Industry,
  parseCompanyProfilesCsv,
  type AtsType,
  type CompanyProfile,
  type CompanySeed,
} from "@samepath/core";
import { companies, sources, type Db } from "@samepath/db";
import { eq, sql } from "drizzle-orm";

export const DEFAULT_SEEDS = new URL("../../../data/seeds/companies.csv", import.meta.url);
export const DEFAULT_PROFILES = new URL(
  "../../../data/seeds/company-profiles.csv",
  import.meta.url,
);

/** Seed CSV: `name,domain,ats,slug,industry`. The industry column is optional (older files). */
export function parseSeedCsv(text: string): CompanySeed[] {
  const [header, ...rows] = text.trim().split(/\r?\n/);
  if (header !== "name,domain,ats,slug" && header !== "name,domain,ats,slug,industry")
    throw new Error(`unexpected seed header: ${header ?? ""}`);
  return rows.filter(Boolean).map((row) => {
    const [name = "", domain = "", ats = "", slug = "", industry = ""] = row
      .split(",")
      .map((c) => c.trim());
    if (!name || !domain || !ats || !slug) throw new Error(`bad seed row: ${row}`);
    if (industry && !Industry.safeParse(industry).success)
      throw new Error(`unknown industry "${industry}" in seed row: ${row}`);
    return {
      name,
      domain: domain.toLowerCase().replace(/^www\./, ""),
      ats: ats as AtsType,
      slug,
      ...(industry ? { industry } : {}),
    };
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
      .values({
        name: seed.name,
        domain: seed.domain,
        atsType: seed.ats,
        atsSlug: seed.slug,
        industry: seed.industry ? Industry.parse(seed.industry) : null,
      })
      .onConflictDoUpdate({
        target: companies.domain,
        set: {
          name: sql`excluded.name`,
          // A seed without an industry doesn't clear one set elsewhere.
          industry: sql`coalesce(excluded.industry, ${companies.industry})`,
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

/**
 * Set size, stage and latest round on companies we already have, matched by domain. Rows for
 * companies not in the database are skipped. Returns the number of companies updated.
 */
export async function loadCompanyProfiles(
  db: Db,
  profiles: CompanyProfile[] = parseCompanyProfilesCsv(readFileSync(DEFAULT_PROFILES, "utf8")),
) {
  let updated = 0;
  for (const p of profiles) {
    const rows = await db
      .update(companies)
      .set({
        sizeBand: p.sizeBand,
        stage: p.stage,
        lastRoundUsdM: p.lastRoundUsdM,
        lastRoundOn: p.lastRoundOn,
        profileSourceUrl: p.sourceUrl,
        profileCheckedOn: p.checkedOn,
      })
      .where(eq(companies.domain, p.domain))
      .returning({ id: companies.id });
    updated += rows.length;
  }
  return updated;
}
