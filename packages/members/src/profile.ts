import { blockSkills, profileBlocks, profiles, skills, type Db } from "@samepath/db";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";

/** Comma- or newline-separated text (or newline only) to a trimmed, de-duplicated list. */
const list = (max: number, itemMax: number, separator: RegExp = /[,\n]/) =>
  z
    .union([z.string(), z.array(z.string())])
    .transform((v) => (Array.isArray(v) ? v : v.split(separator)))
    .transform((v) => {
      // Case-insensitive de-duplication that keeps the first spelling: "Python, python" -> ["Python"].
      const seen = new Map<string, string>();
      for (const x of v.map((s) => s.trim()).filter(Boolean))
        if (!seen.has(x.toLowerCase())) seen.set(x.toLowerCase(), x);
      return [...seen.values()];
    })
    .pipe(z.array(z.string().max(itemMax)).max(max));

const yearMonth = z
  .string()
  .regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Use the format YYYY-MM")
  .optional()
  .or(z.literal("").transform(() => undefined));

export const ProfileInput = z.object({
  headline: z.string().trim().max(140).optional().default(""),
  targetTitles: list(10, 80).default([]),
  salaryFloor: z
    .union([z.number(), z.string()])
    .transform((v) => (typeof v === "number" ? v : Number(v.replace(/[^0-9]/g, "")) || undefined))
    .pipe(z.number().int().min(0).max(2_000_000).optional())
    .optional(),
  locations: list(10, 80).default([]),
  remotePref: z.enum(["remote", "hybrid", "onsite", "unknown"]).default("unknown"),
  visibleToRecruiters: z.boolean().default(false),
});
export type ProfileInput = z.input<typeof ProfileInput>;

export const BlockInput = z
  .object({
    type: z.enum(["experience", "project", "education"]).default("experience"),
    title: z.string().trim().min(1, "Give the block a title").max(120),
    org: z.string().trim().max(120).optional().default(""),
    start: yearMonth,
    end: yearMonth,
    // One per line: outcomes often contain commas ("1,400 users", "faster, cheaper").
    outcomes: list(5, 240, /\n/).default([]),
    skills: list(20, 40).default([]),
  })
  .refine((b) => !b.start || !b.end || b.end >= b.start, {
    error: "The end date is before the start date",
    path: ["end"],
  });
export type BlockInput = z.input<typeof BlockInput>;

export interface ProfileBlock {
  id: string;
  type: "experience" | "project" | "education";
  title: string;
  org: string | null;
  start: string | null;
  end: string | null;
  outcomes: string[];
  skills: string[];
}

export interface Profile {
  headline: string;
  targetTitles: string[];
  salaryFloor: number | null;
  locations: string[];
  remotePref: "remote" | "hybrid" | "onsite" | "unknown";
  visibleToRecruiters: boolean;
  blocks: ProfileBlock[];
}

const EMPTY: Omit<Profile, "blocks"> = {
  headline: "",
  targetTitles: [],
  salaryFloor: null,
  locations: [],
  remotePref: "unknown",
  visibleToRecruiters: false,
};

const toYearMonth = (d: string | null) => (d ? d.slice(0, 7) : null);

export async function getProfile(db: Db, userId: string): Promise<Profile> {
  const [row] = await db.select().from(profiles).where(eq(profiles.userId, userId));
  if (!row) return { ...EMPTY, blocks: [] };
  const blocks = await db
    .select()
    .from(profileBlocks)
    .where(eq(profileBlocks.profileId, userId))
    .orderBy(asc(profileBlocks.position));
  const skillRows = blocks.length
    ? await db
        .select({ blockId: blockSkills.blockId, name: skills.canonicalName })
        .from(blockSkills)
        .innerJoin(skills, eq(skills.id, blockSkills.skillId))
        .where(
          inArray(
            blockSkills.blockId,
            blocks.map((b) => b.id),
          ),
        )
    : [];
  return {
    headline: row.headline ?? "",
    targetTitles: row.targetTitles,
    salaryFloor: row.salaryFloor,
    locations: row.locations,
    remotePref: row.remotePref,
    visibleToRecruiters: row.visibleToRecruiters,
    blocks: blocks.map((b) => ({
      id: b.id,
      type: b.type,
      title: b.title,
      org: b.org,
      start: toYearMonth(b.startDate),
      end: toYearMonth(b.endDate),
      outcomes: b.outcomes,
      // Sorted here, not in SQL, so the order doesn't depend on the database's collation.
      skills: skillRows
        .filter((s) => s.blockId === b.id)
        .map((s) => s.name)
        .sort((x, y) => x.localeCompare(y, "en", { sensitivity: "base" })),
    })),
  };
}

async function ensureProfile(db: Db, userId: string) {
  await db.insert(profiles).values({ userId }).onConflictDoNothing();
}

export async function updateProfile(db: Db, userId: string, input: ProfileInput): Promise<void> {
  const p = ProfileInput.parse(input);
  await db
    .insert(profiles)
    .values({ userId, ...p, salaryFloor: p.salaryFloor ?? null })
    .onConflictDoUpdate({
      target: profiles.userId,
      set: { ...p, salaryFloor: p.salaryFloor ?? null, updatedAt: new Date() },
    });
}

/**
 * Resolve skill names to skill ids, matching canonical names and synonyms case-insensitively and
 * adding unknown skills to the shared taxonomy (category "unreviewed" until someone sorts them).
 */
export async function resolveSkills(db: Db, names: string[]): Promise<string[]> {
  const ids: string[] = [];
  for (const name of names) {
    const lower = name.toLowerCase();
    const [found] = await db
      .select({ id: skills.id })
      .from(skills)
      .where(
        sql`lower(${skills.canonicalName}) = ${lower} or exists (select 1 from unnest(${skills.synonyms}) s where lower(s) = ${lower})`,
      )
      .limit(1);
    if (found) {
      ids.push(found.id);
      continue;
    }
    const [created] = await db
      .insert(skills)
      .values({ canonicalName: name, category: "unreviewed" })
      .onConflictDoNothing()
      .returning({ id: skills.id });
    if (created) ids.push(created.id);
    else {
      // Lost a race with another insert of the same name: read it back.
      const [again] = await db
        .select({ id: skills.id })
        .from(skills)
        .where(sql`lower(${skills.canonicalName}) = ${lower}`);
      if (again) ids.push(again.id);
    }
  }
  return [...new Set(ids)];
}

export async function addBlock(db: Db, userId: string, input: BlockInput): Promise<string> {
  const b = BlockInput.parse(input);
  await ensureProfile(db, userId);
  const [{ next } = { next: 0 }] = await db
    .select({ next: sql<number>`coalesce(max(${profileBlocks.position}) + 1, 0)::int` })
    .from(profileBlocks)
    .where(eq(profileBlocks.profileId, userId));
  const [block] = await db
    .insert(profileBlocks)
    .values({
      profileId: userId,
      type: b.type,
      title: b.title,
      org: b.org || null,
      startDate: b.start ? `${b.start}-01` : null,
      endDate: b.end ? `${b.end}-01` : null,
      outcomes: b.outcomes,
      position: next,
    })
    .returning({ id: profileBlocks.id });
  if (!block) throw new Error("block insert returned nothing");
  const skillIds = await resolveSkills(db, b.skills);
  if (skillIds.length)
    await db
      .insert(blockSkills)
      .values(skillIds.map((skillId) => ({ blockId: block.id, skillId })));
  return block.id;
}

export async function deleteBlock(db: Db, userId: string, blockId: string): Promise<void> {
  if (!/^[0-9a-f-]{36}$/i.test(blockId)) return;
  await db
    .delete(profileBlocks)
    .where(and(eq(profileBlocks.id, blockId), eq(profileBlocks.profileId, userId)));
}
