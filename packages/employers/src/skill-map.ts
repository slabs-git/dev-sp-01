/**
 * The skills map: everyone in play across a company's open roles, the skills each of them brings,
 * and how well each skill is backed. It feeds the 3D map on the employer home, where roles are hubs,
 * people orbit the roles they're in, and skills are the connections between people.
 *
 * Privacy follows the board: a person shows if they applied, said they're interested, or are open to
 * work. Anyone else who was sourced and has since closed their profile is left out entirely, since
 * the map is about skills and theirs are no longer shared.
 */
import { jobInvites, jobs, pipelineEntries, profiles, users, type Db } from "@samepath/db";
import { getProfile, skillLabel, skillProof, type ProofLevel } from "@samepath/members";
import { and, eq, inArray, isNull, ne } from "drizzle-orm";
import { jobSkillsOf, shownName, statusOf, type Stage } from "./insights.js";
import { STAGE_LABEL } from "./pipeline.js";

/** Most people drawn at once; past this the map turns to noise. Best fits first. */
export const MAP_MAX_PEOPLE = 120;
/** Most skills drawn around one person: the role's must-haves first, then the best backed. */
export const MAP_MAX_SKILLS = 14;

const RANK: Record<ProofLevel, number> = { stated: 0, shown: 1, backed: 2 };

export interface MapRole {
  id: string;
  title: string;
  /** Skill keys the role is measured on. */
  wanted: string[];
  /** People on this role's board (not passed). */
  people: number;
}

export interface MapSkill {
  key: string;
  label: string;
  level: ProofLevel;
  /** One of the must-haves of a role this person is in. */
  wanted: boolean;
}

export interface MapPerson {
  userId: string;
  name: string;
  initials: string;
  headline: string;
  /** Roles they're in and the stage on each, furthest along first. */
  roles: { id: string; stage: Stage; label: string }[];
  /** Furthest stage across their roles. Hired people are on the team now. */
  stage: Stage;
  skills: MapSkill[];
  /** Must-haves of their roles they don't list. */
  gaps: string[];
  /** Share of their roles' must-haves they have, 0–100. */
  fit: number;
}

export interface SkillMapData {
  roles: MapRole[];
  people: MapPerson[];
  /** Every skill on the map with how many people have it, most shared first. */
  skills: { key: string; label: string; count: number; wanted: boolean }[];
  /** How many more people were in play than the map draws. */
  more: number;
}

const ORDER: Stage[] = [
  "hired",
  "offer",
  "interviewing",
  "screening",
  "applied",
  "contacted",
  "shortlisted",
];
const furthest = (a: Stage, b: Stage) => (ORDER.indexOf(a) <= ORDER.indexOf(b) ? a : b);

const initialsOf = (name: string) =>
  name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");

/** The whole map for a company, or just the roles in `jobIds` for a hiring manager. */
export async function skillMap(
  db: Db,
  companyId: string,
  { jobIds }: { jobIds?: string[] } = {},
): Promise<SkillMapData> {
  const empty: SkillMapData = { roles: [], people: [], skills: [], more: 0 };
  if (jobIds && !jobIds.length) return empty;
  const rows = await db
    .select({
      id: jobs.id,
      title: jobs.title,
      descriptionText: jobs.descriptionText,
      mustHaveSkills: jobs.mustHaveSkills,
      hiddenAt: jobs.hiddenAt,
      reviewStatus: jobs.reviewStatus,
      closedAt: jobs.closedAt,
    })
    .from(jobs)
    .where(and(eq(jobs.companyId, companyId), jobIds ? inArray(jobs.id, jobIds) : undefined));
  const open = rows.filter((j) => {
    const s = statusOf(j);
    return s !== "closed" && s !== "removed";
  });
  if (!open.length) return empty;
  const wantedOf = new Map(open.map((j) => [j.id, jobSkillsOf(j)]));
  const openIds = open.map((j) => j.id);

  const [entries, invites] = await Promise.all([
    db
      .select({
        jobId: pipelineEntries.jobId,
        userId: pipelineEntries.userId,
        stage: pipelineEntries.stage,
        source: pipelineEntries.source,
      })
      .from(pipelineEntries)
      .where(
        and(
          eq(pipelineEntries.companyId, companyId),
          inArray(pipelineEntries.jobId, openIds),
          ne(pipelineEntries.stage, "passed"),
        ),
      ),
    db
      .select({ userId: jobInvites.userId, jobId: jobInvites.jobId })
      .from(jobInvites)
      .where(and(inArray(jobInvites.jobId, openIds), eq(jobInvites.response, "interested"))),
  ]);
  const roles: MapRole[] = open.map((j) => ({
    id: j.id,
    title: j.title,
    wanted: wantedOf.get(j.id) ?? [],
    people: entries.filter((e) => e.jobId === j.id).length,
  }));
  if (!entries.length) return { ...empty, roles };

  const ids = [...new Set(entries.map((e) => e.userId))];
  const people = await db
    .select({
      userId: users.id,
      accountName: users.name,
      displayName: profiles.displayName,
      isPublic: profiles.isPublic,
      open: profiles.visibleToRecruiters,
      headline: profiles.headline,
    })
    .from(users)
    .innerJoin(profiles, eq(profiles.userId, users.id))
    .where(and(inArray(users.id, ids), isNull(users.deletedAt)));
  const applied = new Set(entries.filter((e) => e.source === "applied").map((e) => e.userId));
  const interested = new Set(invites.map((i) => i.userId));
  const visible = people.filter((p) => p.open || applied.has(p.userId) || interested.has(p.userId));

  const out: MapPerson[] = [];
  for (const p of visible) {
    const mine = entries.filter((e) => e.userId === p.userId && ORDER.includes(e.stage as Stage));
    if (!mine.length) continue;
    const roleLinks = mine
      .map((e) => ({
        id: e.jobId,
        stage: e.stage as Stage,
        label: STAGE_LABEL[e.stage as Stage],
      }))
      .sort((a, b) => ORDER.indexOf(a.stage) - ORDER.indexOf(b.stage));
    const wanted = new Set(roleLinks.flatMap((r) => wantedOf.get(r.id) ?? []));
    const proof = skillProof(await getProfile(db, p.userId));
    const skills: MapSkill[] = [...proof.values()]
      .map((s) => ({
        key: s.skill,
        label: skillLabel(s.skill),
        level: s.level,
        wanted: wanted.has(s.skill),
      }))
      .sort(
        (a, b) =>
          Number(b.wanted) - Number(a.wanted) ||
          RANK[b.level] - RANK[a.level] ||
          a.label.localeCompare(b.label),
      )
      .slice(0, MAP_MAX_SKILLS);
    const have = new Set(proof.keys());
    const gaps = [...wanted].filter((s) => !have.has(s));
    const name = shownName(p.displayName, p.isPublic, p.accountName);
    out.push({
      userId: p.userId,
      name,
      initials: initialsOf(name),
      headline: p.headline ?? "",
      roles: roleLinks,
      stage: roleLinks.reduce<Stage>((s, r) => furthest(s, r.stage), "shortlisted"),
      skills,
      gaps: gaps.map(skillLabel),
      fit: wanted.size ? Math.round(((wanted.size - gaps.length) / wanted.size) * 100) : 0,
    });
  }
  out.sort(
    (a, b) =>
      ORDER.indexOf(a.stage) - ORDER.indexOf(b.stage) ||
      b.fit - a.fit ||
      a.name.localeCompare(b.name),
  );
  const shown = out.slice(0, MAP_MAX_PEOPLE);

  const tally = new Map<string, { key: string; label: string; count: number; wanted: boolean }>();
  for (const person of shown)
    for (const s of person.skills) {
      const t = tally.get(s.key) ?? { key: s.key, label: s.label, count: 0, wanted: false };
      t.count += 1;
      t.wanted ||= s.wanted;
      tally.set(s.key, t);
    }
  return {
    roles,
    people: shown,
    skills: [...tally.values()].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label)),
    more: out.length - shown.length,
  };
}
