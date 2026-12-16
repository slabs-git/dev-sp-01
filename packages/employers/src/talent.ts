/**
 * Candidate search: everyone open to work, searched by skills, place, work arrangement and proof,
 * outside any one role. The same privacy rules as matching apply: skills, work and verification
 * only; never a photo, an email address or a salary floor.
 */
import { candidateSearches, jobs, pipelineEntries, profiles, users, type Db } from "@samepath/db";
import {
  cardSummary,
  getProfile,
  proofAtLeast,
  RARITIES,
  skillKey,
  skillProof,
  type ProofLevel,
  type Rarity,
} from "@samepath/members";
import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import { shownName, type Stage } from "./insights.js";

const UUID = /^[0-9a-f-]{36}$/i;
export const SAVED_SEARCH_LIMIT = 10;
const WORK = ["remote", "hybrid", "onsite"] as const;

export interface TalentFilters {
  /** Comparable skill keys. */
  skills: string[];
  /** Part of a place name; "remote" also finds people who want remote work. */
  place: string;
  work: (typeof WORK)[number] | "";
  /** Only people with at least one confirmed proof. */
  verified: boolean;
  /** Lowest card tier to include. */
  tier: Rarity | "";
  /** Every searched skill must have at least this much proof. */
  proof: "shown" | "backed" | "";
}

/** Read filters from a query string (the search page's form, or a saved search). */
export function parseTalentFilters(q: URLSearchParams): TalentFilters {
  const skills = [
    ...new Set(
      (q.get("skills") ?? "")
        .split(/[,;\n]/)
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 8)
        .map(skillKey),
    ),
  ];
  const work = q.get("work") ?? "";
  const tier = q.get("tier") ?? "";
  return {
    skills,
    place: (q.get("place") ?? "").trim().slice(0, 60),
    work: (WORK as readonly string[]).includes(work) ? (work as TalentFilters["work"]) : "",
    verified: q.get("verified") === "1",
    tier: (RARITIES as readonly string[]).includes(tier) ? (tier as Rarity) : "",
    proof:
      q.get("proof") === "shown" || q.get("proof") === "backed"
        ? (q.get("proof") as "shown" | "backed")
        : "",
  };
}

export const hasFilters = (f: TalentFilters) =>
  f.skills.length > 0 || !!f.place || !!f.work || f.verified || !!f.tier || !!f.proof;

export interface TalentResult {
  userId: string;
  name: string;
  initials: string;
  headline: string;
  handle: string | null;
  tier: Rarity;
  strength: number;
  verified: number;
  /** Share of the searched skills they have, 0–100; null when no skills were searched. */
  score: number | null;
  matched: string[];
  /** Proof level for each matched skill. */
  levels: Record<string, ProofLevel>;
  /** Their other skills, most used first. */
  otherSkills: string[];
  workPref: "remote" | "hybrid" | "onsite" | "unknown";
  locations: string[];
  recent: { title: string; org: string | null }[];
  activeAt: Date;
  /** Roles at this company they're already in the pipeline for. */
  inPipeline: { jobId: string; title: string; stage: Stage }[];
}

const initialsOf = (name: string) =>
  name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");

const placeFits = (f: TalentFilters, locations: string[], workPref: string) => {
  if (!f.place) return true;
  const want = f.place.toLowerCase();
  if (want === "remote" && workPref === "remote") return true;
  return locations.some((l) => l.toLowerCase().includes(want));
};

export async function searchTalent(
  db: Db,
  companyId: string,
  filters: TalentFilters,
  { limit = 25, since }: { limit?: number; since?: Date } = {},
): Promise<{ results: TalentResult[]; total: number }> {
  if (!UUID.test(companyId)) return { results: [], total: 0 };
  const people = await db
    .select({
      userId: users.id,
      accountName: users.name,
      displayName: profiles.displayName,
      handle: profiles.handle,
      isPublic: profiles.isPublic,
      activeAt: profiles.updatedAt,
      workPref: profiles.remotePref,
      locations: profiles.locations,
    })
    .from(profiles)
    .innerJoin(users, eq(users.id, profiles.userId))
    .where(and(eq(profiles.visibleToRecruiters, true), isNull(users.deletedAt)))
    .orderBy(desc(profiles.updatedAt));

  const tierFloor = filters.tier ? RARITIES.indexOf(filters.tier) : 0;
  const found: TalentResult[] = [];
  for (const p of people) {
    if (since && p.activeAt <= since) continue;
    if (filters.work && p.workPref !== filters.work && p.workPref !== "unknown") continue;
    if (!placeFits(filters, p.locations, p.workPref)) continue;
    const profile = await getProfile(db, p.userId);
    const counts = new Map<string, number>();
    for (const b of profile.blocks)
      for (const s of b.skills) counts.set(skillKey(s), (counts.get(skillKey(s)) ?? 0) + 1);
    if (!counts.size) continue;
    const proof = skillProof(profile);
    const matched = filters.skills.filter(
      (s) => counts.has(s) && (!filters.proof || proofAtLeast(proof.get(s)?.level, filters.proof)),
    );
    if (filters.skills.length && !matched.length) continue;
    // With no skills searched, a proof filter asks for at least one skill that strong.
    if (
      filters.proof &&
      !filters.skills.length &&
      ![...proof.values()].some((sp) => proofAtLeast(sp.level, filters.proof as ProofLevel))
    )
      continue;
    const summary = cardSummary(profile);
    if (filters.verified && !summary.verified) continue;
    if (RARITIES.indexOf(summary.rarity) < tierFloor) continue;
    const name = shownName(p.displayName, p.isPublic, p.accountName);
    found.push({
      userId: p.userId,
      name,
      initials: initialsOf(name),
      headline: profile.headline,
      handle: p.isPublic ? p.handle : null,
      tier: summary.rarity,
      strength: summary.strength,
      verified: summary.verified,
      score: filters.skills.length
        ? Math.round((matched.length / filters.skills.length) * 100)
        : null,
      matched,
      levels: Object.fromEntries(matched.map((s) => [s, proof.get(s)?.level ?? "stated"])),
      otherSkills: [...counts.entries()]
        .filter(([k]) => !matched.includes(k))
        .sort((a, b) => b[1] - a[1])
        .slice(0, 6)
        .map(([k]) => k),
      workPref: p.workPref,
      locations: p.locations,
      recent: profile.blocks
        .filter((b) => b.type !== "break")
        .slice(0, 2)
        .map((b) => ({ title: b.title, org: b.org })),
      activeAt: p.activeAt,
      inPipeline: [],
    });
  }
  found.sort(
    (a, b) =>
      (b.score ?? 0) - (a.score ?? 0) ||
      b.verified - a.verified ||
      b.strength - a.strength ||
      b.activeAt.getTime() - a.activeAt.getTime(),
  );
  const results = found.slice(0, limit);
  if (results.length) {
    const staged = await db
      .select({
        userId: pipelineEntries.userId,
        jobId: jobs.id,
        title: jobs.title,
        stage: pipelineEntries.stage,
      })
      .from(pipelineEntries)
      .innerJoin(jobs, eq(jobs.id, pipelineEntries.jobId))
      .where(
        and(
          eq(pipelineEntries.companyId, companyId),
          inArray(
            pipelineEntries.userId,
            results.map((r) => r.userId),
          ),
        ),
      );
    for (const r of results)
      r.inPipeline = staged
        .filter((s) => s.userId === r.userId)
        .map((s) => ({ jobId: s.jobId, title: s.title, stage: s.stage as Stage }));
  }
  return { results, total: found.length };
}

// --- Saved searches ---------------------------------------------------------------------------

export interface SavedTalentSearch {
  id: string;
  name: string;
  query: string;
  /** People matching it who updated their profile since you last opened it. */
  fresh: number;
}

/** Keep only the parameters the search understands, in a stable order. */
export function talentQuery(f: TalentFilters): string {
  const q = new URLSearchParams();
  if (f.skills.length) q.set("skills", f.skills.join(", "));
  if (f.place) q.set("place", f.place);
  if (f.work) q.set("work", f.work);
  if (f.verified) q.set("verified", "1");
  if (f.tier) q.set("tier", f.tier);
  if (f.proof) q.set("proof", f.proof);
  return q.toString();
}

export type SaveSearchResult = { ok: true; id: string } | { ok: false; message: string };

export async function saveTalentSearch(
  db: Db,
  input: { companyId: string; userId: string; name: string; filters: TalentFilters },
  now = new Date(),
): Promise<SaveSearchResult> {
  if (!hasFilters(input.filters)) return { ok: false, message: "Add a filter before saving." };
  const name = input.name.trim().slice(0, 60) || "Untitled search";
  const mine = and(
    eq(candidateSearches.userId, input.userId),
    eq(candidateSearches.companyId, input.companyId),
  );
  const existing = await db
    .select({ id: candidateSearches.id })
    .from(candidateSearches)
    .where(mine);
  if (existing.length >= SAVED_SEARCH_LIMIT)
    return {
      ok: false,
      message: `You can keep up to ${String(SAVED_SEARCH_LIMIT)} saved searches. Delete one first.`,
    };
  const [row] = await db
    .insert(candidateSearches)
    .values({
      companyId: input.companyId,
      userId: input.userId,
      name,
      query: talentQuery(input.filters),
      lastViewedAt: now,
    })
    .returning({ id: candidateSearches.id });
  if (!row) throw new Error("saved search insert returned nothing");
  return { ok: true, id: row.id };
}

export async function listTalentSearches(
  db: Db,
  companyId: string,
  userId: string,
): Promise<SavedTalentSearch[]> {
  if (!UUID.test(companyId)) return [];
  const rows = await db
    .select()
    .from(candidateSearches)
    .where(and(eq(candidateSearches.userId, userId), eq(candidateSearches.companyId, companyId)))
    .orderBy(desc(candidateSearches.createdAt));
  const out: SavedTalentSearch[] = [];
  for (const r of rows) {
    const { total } = await searchTalent(
      db,
      companyId,
      parseTalentFilters(new URLSearchParams(r.query)),
      { limit: 0, since: r.lastViewedAt },
    );
    out.push({ id: r.id, name: r.name, query: r.query, fresh: total });
  }
  return out;
}

/** Opening a saved search resets its "new" count. */
export async function markTalentSearchViewed(
  db: Db,
  userId: string,
  id: string,
  now = new Date(),
): Promise<void> {
  if (!UUID.test(id)) return;
  await db
    .update(candidateSearches)
    .set({ lastViewedAt: now })
    .where(and(eq(candidateSearches.id, id), eq(candidateSearches.userId, userId)));
}

export async function deleteTalentSearch(db: Db, userId: string, id: string): Promise<boolean> {
  if (!UUID.test(id)) return false;
  const rows = await db
    .delete(candidateSearches)
    .where(and(eq(candidateSearches.id, id), eq(candidateSearches.userId, userId)))
    .returning({ id: candidateSearches.id });
  return rows.length > 0;
}
