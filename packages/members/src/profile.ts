import {
  blockSkills,
  blockVerifications,
  profileBlocks,
  profiles,
  skills,
  type Db,
} from "@samepath/db";
import { and, asc, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { z } from "zod";

/** Comma- or newline-separated text (or newline only) to a trimmed, de-duplicated list. */
const list = (
  max: number,
  itemMax: number,
  separator: RegExp | ((s: string) => string[]) = /[,\n]/,
) =>
  z
    .union([z.string(), z.array(z.string())])
    .transform((v) =>
      Array.isArray(v) ? v : typeof separator === "function" ? separator(v) : v.split(separator),
    )
    .transform((v) => {
      // Case-insensitive de-duplication that keeps the first spelling: "Python, python" -> ["Python"].
      const seen = new Map<string, string>();
      for (const x of v.map((s) => s.trim()).filter(Boolean))
        if (!seen.has(x.toLowerCase())) seen.set(x.toLowerCase(), x);
      return [...seen.values()];
    })
    .pipe(z.array(z.string().max(itemMax)).max(max));

/** US states and common countries that follow a city after a comma ("Denver, Colorado"). */
const REGIONS = new Set(
  (
    "alabama,alaska,arizona,arkansas,california,colorado,connecticut,delaware,florida,georgia,hawaii,idaho,illinois,indiana,iowa,kansas,kentucky,louisiana,maine,maryland,massachusetts,michigan,minnesota,mississippi,missouri,montana,nebraska,nevada,new hampshire,new jersey,new mexico,new york,north carolina,north dakota,ohio,oklahoma,oregon,pennsylvania,rhode island,south carolina,south dakota,tennessee,texas,utah,vermont,virginia,washington,west virginia,wisconsin,wyoming,district of columbia," +
    "usa,united states,canada,mexico,united kingdom,england,scotland,wales,ireland,germany,france,spain,portugal,italy,netherlands,belgium,switzerland,austria,sweden,norway,denmark,finland,poland,india,australia,new zealand,japan,singapore,brazil,argentina,colombia,chile,south africa,nigeria,kenya,philippines"
  ).split(","),
);

/**
 * Places, one per item. Semicolons and new lines always separate. Commas separate too, except
 * before a state or country code or name, which stays with its city: "Denver, CO, Remote" is
 * ["Denver, CO", "Remote"].
 */
export function parseLocations(input: string): string[] {
  if (/[;\n]/.test(input))
    return input
      .split(/[;\n]/)
      .map((s) => s.trim())
      .filter(Boolean);
  const out: string[] = [];
  for (const raw of input.split(",")) {
    const part = raw.trim();
    if (!part) continue;
    const isRegion = /^[A-Z]{2,3}$/.test(part) || REGIONS.has(part.toLowerCase());
    const prev = out[out.length - 1];
    if (isRegion && prev && !prev.includes(",")) out[out.length - 1] = `${prev}, ${part}`;
    else out.push(part);
  }
  return out;
}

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
  locations: list(10, 80, (v) => parseLocations(v)).default([]),
  remotePref: z.enum(["remote", "hybrid", "onsite", "unknown"]).default("unknown"),
  visibleToRecruiters: z.boolean().default(false),
});
export type ProfileInput = z.input<typeof ProfileInput>;

/**
 * Every kind of work counts. "education" covers any learning (degrees, bootcamps, courses, self-taught);
 * "break" lets people name a career break (caregiving, health, travel, study) instead of leaving a gap.
 */
export const BLOCK_TYPES = [
  "experience",
  "project",
  "education",
  "certification",
  "volunteer",
  "break",
] as const;
export type BlockType = (typeof BLOCK_TYPES)[number];
export const BLOCK_TYPE_LABEL: Record<BlockType, string> = {
  experience: "Work",
  project: "Project",
  education: "Learning",
  certification: "Certification",
  volunteer: "Volunteering",
  break: "Career break",
};

export const BlockInput = z
  .object({
    type: z.enum(BLOCK_TYPES).default("experience"),
    title: z.string().trim().min(1, "Give the milestone a title").max(120),
    org: z.string().trim().max(120).optional().default(""),
    start: yearMonth,
    end: yearMonth,
    // One per line: outcomes often contain commas ("1,400 users", "faster, cheaper").
    outcomes: list(5, 240, /\n/).default([]),
    skills: list(20, 40).default([]),
    credentialUrl: z
      .string()
      .trim()
      .max(500, "Keep the link under 500 characters")
      .optional()
      .default(""),
    sampleUrl: z
      .string()
      .trim()
      .max(500, "Keep the link under 500 characters")
      .optional()
      .default(""),
  })
  .refine((b) => !b.start || !b.end || b.end >= b.start, {
    error: "The end date is before the start date",
    path: ["end"],
  })
  .refine((b) => !b.credentialUrl || isCredentialUrl(b.credentialUrl), {
    error: "Use the https link where anyone can check the credential",
    path: ["credentialUrl"],
  })
  .refine((b) => !b.sampleUrl || isCredentialUrl(b.sampleUrl), {
    error: "Use an https link that anyone can open",
    path: ["sampleUrl"],
  })
  // Only certifications carry a credential link; it is dropped from any other kind of block.
  // A career break has no work to link to.
  .transform((b) => ({
    ...b,
    credentialUrl: b.type === "certification" ? b.credentialUrl : "",
    sampleUrl: b.type === "break" ? "" : b.sampleUrl,
  }));
export type BlockInput = z.input<typeof BlockInput>;

/** A public https page, not a file or a link with a login in it. */
export function isCredentialUrl(value: string): boolean {
  try {
    const u = new URL(value);
    return u.protocol === "https:" && !u.username && !u.password && u.hostname.includes(".");
  } catch {
    return false;
  }
}

export interface ProfileBlock {
  id: string;
  type: BlockType;
  title: string;
  org: string | null;
  start: string | null;
  end: string | null;
  outcomes: string[];
  skills: string[];
  /** Confirmed proof only: work-email domains, and the relationship of each person who vouched. */
  verified: { domains: string[]; vouches: string[] };
  /** Certifications only: where anyone can check it with the issuer. */
  credentialUrl?: string | null;
  /** A public link to the work itself, if the owner added one. */
  sampleUrl?: string | null;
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
  return (await getProfiles(db, [userId])).get(userId) ?? { ...EMPTY, blocks: [] };
}

/**
 * Many profiles in four queries, however many people there are: lists that show a whole pipeline
 * use this instead of one getProfile per person. Anyone without a profile gets an empty one.
 */
export async function getProfiles(db: Db, userIds: string[]): Promise<Map<string, Profile>> {
  const ids = [...new Set(userIds)];
  const out = new Map<string, Profile>();
  if (!ids.length) return out;
  const rows = await db.select().from(profiles).where(inArray(profiles.userId, ids));
  const blocks = rows.length
    ? await db
        .select()
        .from(profileBlocks)
        .where(
          inArray(
            profileBlocks.profileId,
            rows.map((r) => r.userId),
          ),
        )
        .orderBy(asc(profileBlocks.position))
    : [];
  const blockIds = blocks.map((b) => b.id);
  const [skillRows, proofRows] = blockIds.length
    ? await Promise.all([
        db
          .select({ blockId: blockSkills.blockId, name: skills.canonicalName })
          .from(blockSkills)
          .innerJoin(skills, eq(skills.id, blockSkills.skillId))
          .where(inArray(blockSkills.blockId, blockIds)),
        db
          .select({
            blockId: blockVerifications.blockId,
            kind: blockVerifications.kind,
            domain: blockVerifications.domain,
            relationship: blockVerifications.relationship,
          })
          .from(blockVerifications)
          .where(
            and(
              inArray(blockVerifications.blockId, blockIds),
              isNotNull(blockVerifications.confirmedAt),
            ),
          )
          .orderBy(asc(blockVerifications.confirmedAt)),
      ])
    : [[], []];
  const skillsOf = new Map<string, string[]>();
  for (const s of skillRows) skillsOf.set(s.blockId, [...(skillsOf.get(s.blockId) ?? []), s.name]);
  const proofOf = new Map<string, typeof proofRows>();
  for (const v of proofRows) proofOf.set(v.blockId, [...(proofOf.get(v.blockId) ?? []), v]);
  const blocksOf = new Map<string, typeof blocks>();
  for (const b of blocks) blocksOf.set(b.profileId, [...(blocksOf.get(b.profileId) ?? []), b]);

  for (const row of rows) {
    out.set(row.userId, {
      headline: row.headline ?? "",
      targetTitles: row.targetTitles,
      salaryFloor: row.salaryFloor,
      locations: row.locations,
      remotePref: row.remotePref,
      visibleToRecruiters: row.visibleToRecruiters,
      blocks: (blocksOf.get(row.userId) ?? []).map((b) => {
        const proof = proofOf.get(b.id) ?? [];
        return {
          id: b.id,
          type: b.type,
          title: b.title,
          org: b.org,
          start: toYearMonth(b.startDate),
          end: toYearMonth(b.endDate),
          outcomes: b.outcomes,
          credentialUrl: b.credentialUrl,
          sampleUrl: b.sampleUrl,
          // Sorted here, not in SQL, so the order doesn't depend on the database's collation.
          skills: [...(skillsOf.get(b.id) ?? [])].sort((x, y) =>
            x.localeCompare(y, "en", { sensitivity: "base" }),
          ),
          verified: {
            domains: [
              ...new Set(
                proof.filter((v) => v.kind === "work_email" && v.domain).map((v) => v.domain ?? ""),
              ),
            ],
            vouches: proof.filter((v) => v.kind === "vouch").map((v) => v.relationship ?? "other"),
          },
        };
      }),
    });
  }
  for (const id of ids) if (!out.has(id)) out.set(id, { ...EMPTY, blocks: [] });
  return out;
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
      credentialUrl: b.credentialUrl || null,
      sampleUrl: b.sampleUrl || null,
      position: next,
    })
    .returning({ id: profileBlocks.id });
  if (!block) throw new Error("block insert returned nothing");
  const skillIds = await resolveSkills(db, b.skills);
  if (skillIds.length)
    await db
      .insert(blockSkills)
      .values(skillIds.map((skillId) => ({ blockId: block.id, skillId })));
  // A new block counts as activity (employers see who's active recently).
  await db.update(profiles).set({ updatedAt: new Date() }).where(eq(profiles.userId, userId));
  return block.id;
}

export async function deleteBlock(db: Db, userId: string, blockId: string): Promise<void> {
  if (!/^[0-9a-f-]{36}$/i.test(blockId)) return;
  await db
    .delete(profileBlocks)
    .where(and(eq(profileBlocks.id, blockId), eq(profileBlocks.profileId, userId)));
}
