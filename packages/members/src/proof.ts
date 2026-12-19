/**
 * How well a profile backs each skill it names. Three levels, strongest wins:
 *
 * - stated: the skill is named on a milestone that says nothing about what came of it.
 * - shown:  a milestone names the skill and gives at least one outcome.
 * - backed: something outside the person's own words supports the milestone: a certification with a
 *           link anyone can check, a link to the work itself, a confirmed work email, or a vouch.
 *
 * Nothing here says "verified": samepath runs no check of its own on the skill itself.
 */
import type { Profile, ProfileBlock } from "./profile.js";
import { RELATIONSHIP_LABEL, type Relationship } from "./verification.js";
import { skillKey } from "./skill-text.js";

export const PROOF_LEVELS = ["stated", "shown", "backed"] as const;
export type ProofLevel = (typeof PROOF_LEVELS)[number];
export const PROOF_LABEL: Record<ProofLevel, string> = {
  stated: "Stated",
  shown: "Shown",
  backed: "Backed",
};
export const PROOF_HINT: Record<ProofLevel, string> = {
  stated: "Named on their profile, with nothing behind it yet",
  shown: "A milestone uses the skill and says what came of it",
  backed: "A certificate, a work sample, a work email or a vouch stands behind it",
};
const RANK: Record<ProofLevel, number> = { stated: 0, shown: 1, backed: 2 };

export interface ProofEvidence {
  blockId: string;
  level: ProofLevel;
  title: string;
  org: string | null;
  type: ProfileBlock["type"];
  /** The first outcome on the milestone, if it has one. */
  outcome: string | null;
  /** What stands behind it, in words: "Credential link", "Work sample", "Vouched by a manager". */
  backing: string[];
  /** A public link to the credential or the work, when there is one. */
  link: string | null;
}

export interface SkillProof {
  /** Comparable key (see `skillKey`). */
  skill: string;
  level: ProofLevel;
  /** Strongest first. */
  evidence: ProofEvidence[];
}

/** What stands behind one milestone, beyond the person's own words. */
export function blockBacking(block: ProfileBlock): string[] {
  const out: string[] = [];
  if (block.type === "certification" && block.credentialUrl) out.push("Credential link");
  if (block.sampleUrl) out.push("Work sample");
  for (const d of block.verified.domains) out.push(`Work email at ${d}`);
  for (const v of block.verified.vouches) {
    const who =
      v in RELATIONSHIP_LABEL ? RELATIONSHIP_LABEL[v as Relationship] : RELATIONSHIP_LABEL.other;
    out.push(`Vouched for by: ${who.toLowerCase()}`);
  }
  return out;
}

/** The proof level one milestone gives the skills it names. */
export function blockLevel(block: ProfileBlock): ProofLevel {
  if (blockBacking(block).length) return "backed";
  return block.outcomes.length ? "shown" : "stated";
}

/** Every skill on a profile with its strongest proof, keyed by comparable skill key. */
export function skillProof(profile: Pick<Profile, "blocks">): Map<string, SkillProof> {
  const out = new Map<string, SkillProof>();
  for (const block of profile.blocks) {
    if (block.type === "break") continue;
    const level = blockLevel(block);
    const evidence: ProofEvidence = {
      blockId: block.id,
      level,
      title: block.title,
      org: block.org,
      type: block.type,
      outcome: block.outcomes[0] ?? null,
      backing: blockBacking(block),
      link:
        block.sampleUrl ?? (block.type === "certification" ? (block.credentialUrl ?? null) : null),
    };
    for (const name of block.skills) {
      const skill = skillKey(name);
      const entry = out.get(skill) ?? { skill, level, evidence: [] };
      entry.evidence.push(evidence);
      if (RANK[level] > RANK[entry.level]) entry.level = level;
      out.set(skill, entry);
    }
  }
  for (const entry of out.values()) entry.evidence.sort((a, b) => RANK[b.level] - RANK[a.level]);
  return out;
}

/** Whether a level is at least `min`. */
export const proofAtLeast = (level: ProofLevel | undefined, min: ProofLevel) =>
  !!level && RANK[level] >= RANK[min];

export interface RoleFit {
  /** The skills the role needs, in the order the role lists them. */
  wanted: string[];
  matched: string[];
  missing: string[];
  /** Matched skills that are shown or backed. */
  proven: string[];
  /** Level per matched skill. */
  levels: Record<string, ProofLevel>;
}

/** A plain tally of a role's skills against a profile: which are there, and which have proof. */
export function roleFit(wanted: string[], profile: Pick<Profile, "blocks">): RoleFit {
  const proof = skillProof(profile);
  const matched = wanted.filter((s) => proof.has(s));
  const levels: Record<string, ProofLevel> = {};
  for (const s of matched) levels[s] = proof.get(s)?.level ?? "stated";
  return {
    wanted,
    matched,
    missing: wanted.filter((s) => !proof.has(s)),
    proven: matched.filter((s) => proofAtLeast(levels[s], "shown")),
    levels,
  };
}

/** "4 of 5 skills, 3 with proof". */
export function fitLine(fit: Pick<RoleFit, "wanted" | "matched" | "proven">): string {
  const n = fit.wanted.length;
  if (!n) return "No skills listed for this role";
  const head = `${fit.matched.length} of ${n} skill${n === 1 ? "" : "s"}`;
  return fit.matched.length ? `${head}, ${fit.proven.length} with proof` : head;
}

/** The most must-have skills a role can name, and the fewest that make the count useful. */
export const MUST_HAVE_MAX = 5;

/**
 * The skills a role is measured on: the must-haves the employer picked, or, when none were picked,
 * the skills found in its title and description.
 */
export function roleSkills(mustHave: string[] | null | undefined, fromText: string[]): string[] {
  const picked = [...new Set((mustHave ?? []).map(skillKey).filter(Boolean))];
  return picked.length ? picked.slice(0, MUST_HAVE_MAX) : fromText;
}

/** Most prep steps a job page shows at once, so it stays a short to-do and not a lecture. */
export const MAX_PREP_STEPS = 3;

export interface PrepStep {
  skill: string;
  /** "show": on your profile but only stated; "gap": the role names it and you don't list it. */
  kind: "show" | "gap";
}

/**
 * What to do before applying or interviewing: skills you list but haven't shown come first (one
 * outcome or link moves a skill from Stated to Shown), then the gaps worth having an answer for.
 */
export function prepSteps(fit: Pick<RoleFit, "matched" | "missing" | "levels">): PrepStep[] {
  const stated = fit.matched.filter((s) => (fit.levels[s] ?? "stated") === "stated");
  return [
    ...stated.map((skill) => ({ skill, kind: "show" as const })),
    ...fit.missing.map((skill) => ({ skill, kind: "gap" as const })),
  ].slice(0, MAX_PREP_STEPS);
}
