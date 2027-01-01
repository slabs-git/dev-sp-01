/**
 * Trading-card mechanics for public profiles. Everything is derived from what the person entered
 * (no invented numbers), and the card rewards two things anyone can do whatever their history:
 * filling the profile in, and getting it verified. Years of experience, number of jobs and seniority
 * earn nothing, so a first job, a career change, a career break or a non-linear path can reach the
 * top tier as easily as a long career.
 */
import type { Profile, ProfileBlock } from "./profile.js";

// --- Skill types ("energy") ------------------------------------------------------------------

export const SKILL_TYPES = [
  "code",
  "data",
  "cloud",
  "design",
  "product",
  "people",
  "ops",
  "craft",
] as const;
export type SkillType = (typeof SKILL_TYPES)[number];

export const SKILL_TYPE_LABEL: Record<SkillType, string> = {
  code: "Code",
  data: "Data",
  cloud: "Cloud",
  design: "Design",
  product: "Product",
  people: "People",
  ops: "Ops",
  craft: "Craft",
};

const TYPE_OF: Record<string, SkillType> = {};
const add = (type: SkillType, names: string) => {
  for (const n of names.split(",")) TYPE_OF[n.trim().toLowerCase()] = type;
};
add(
  "code",
  "python,javascript,typescript,go,golang,java,rust,c++,c#,c,ruby,swift,kotlin,scala,php,elixir,haskell,node.js,node,rails,django,spring,graphql,react native,ios,android,swiftui,testing,apis,rest",
);
add(
  "data",
  "sql,spark,airflow,dbt,kafka,tableau,looker,pandas,snowflake,bigquery,redshift,data modeling,statistics,machine learning,pytorch,tensorflow,ml,analytics,excel,r,power bi,etl,experimentation,a/b testing,data engineering,llms,nlp",
);
add(
  "cloud",
  "aws,gcp,azure,kubernetes,k8s,docker,terraform,linux,ci/cd,devops,observability,security,networking,postgresql,postgres,mysql,redis,sre,incident response,cloud security,appsec",
);
add(
  "design",
  "figma,css,html,react,vue,next.js,design systems,accessibility,ux research,ui design,user research,prototyping,interaction design,frontend,illustration,sketch",
);
add(
  "product",
  "roadmaps,product strategy,discovery,product management,pricing,go-to-market,okrs,prioritization,payments systems,b2b saas,growth",
);
add(
  "people",
  "leadership,team leadership,mentoring,hiring,coaching,stakeholder management,management,communication,clear writing,public speaking,cross-functional collaboration",
);
add(
  "ops",
  "zendesk,workforce management,wfm,forecasting,scheduling,customer success,support operations,salesforce,operations,process improvement,project management,six sigma,intercom",
);

/** Every skill name in the dictionary, lower case. */
export const knownSkills = (): string[] => Object.keys(TYPE_OF);

export function skillType(skill: string): SkillType {
  return TYPE_OF[skill.trim().toLowerCase()] ?? "craft";
}

// --- Stats -----------------------------------------------------------------------------------

/** An outcome "has a number" when it states a measurable result: 38%, $1.2M, 3x, 140 models. */
export const isMeasurable = (outcome: string) => /\d/.test(outcome);

export interface SkillStat {
  name: string;
  type: SkillType;
  /** Blocks that used this skill. */
  uses: number;
  /** 1–3 stars: used once, twice, three or more times. */
  stars: 1 | 2 | 3;
}

export function skillStats(blocks: ProfileBlock[]): SkillStat[] {
  const uses = new Map<string, { name: string; uses: number }>();
  for (const b of blocks) {
    for (const s of new Set(b.skills.map((x) => x.toLowerCase()))) {
      const display = b.skills.find((x) => x.toLowerCase() === s) ?? s;
      const cur = uses.get(s);
      uses.set(s, { name: cur?.name ?? display, uses: (cur?.uses ?? 0) + 1 });
    }
  }
  return [...uses.values()]
    .map(({ name, uses: n }) => ({
      name,
      type: skillType(name),
      uses: n,
      stars: (n >= 3 ? 3 : n) as 1 | 2 | 3,
    }))
    .sort((a, b) => b.uses - a.uses || a.name.localeCompare(b.name, "en", { sensitivity: "base" }));
}

/** Share of each skill type across all skills used, largest first (the card's "energy" bar). */
export function typeMix(skills: SkillStat[]): { type: SkillType; share: number }[] {
  const total = skills.reduce((n, s) => n + s.uses, 0);
  if (!total) return [];
  const by = new Map<SkillType, number>();
  for (const s of skills) by.set(s.type, (by.get(s.type) ?? 0) + s.uses);
  return [...by.entries()]
    .map(([type, n]) => ({ type, share: n / total }))
    .sort((a, b) => b.share - a.share || SKILL_TYPES.indexOf(a.type) - SKILL_TYPES.indexOf(b.type));
}

// --- Strength and tiers ----------------------------------------------------------------------

/** Tiers are stages of growth, not scarcity: everyone starts as a seed. */
export const RARITIES = ["seed", "sprout", "bloom", "grove", "evergreen"] as const;
export type Rarity = (typeof RARITIES)[number];
export const RARITY_LABEL: Record<Rarity, string> = {
  seed: "Seed",
  sprout: "Sprout",
  bloom: "Bloom",
  grove: "Grove",
  evergreen: "Evergreen",
};
const RARITY_FLOOR: Record<Rarity, number> = {
  seed: 0,
  sprout: 30,
  bloom: 55,
  grove: 75,
  evergreen: 90,
};

type CardInput = Pick<Profile, "headline" | "targetTitles" | "locations" | "remotePref" | "blocks">;

interface StrengthCheck {
  id: string;
  group: "complete" | "verified";
  points: number;
  met: boolean;
  /** What to do to earn it, shown to the owner only. */
  hint: string;
}

/** Confirmed proofs across the profile: each work-email domain and each person who vouched. */
export const verifiedCount = (blocks: ProfileBlock[]) =>
  blocks.reduce((n, b) => n + b.verified.domains.length + b.verified.vouches.length, 0);

/**
 * Career breaks never need outcomes or proof, and a certification speaks for itself; everything
 * else is a story that can have both.
 */
const storyBlocks = (blocks: ProfileBlock[]) =>
  blocks.filter((b) => b.type !== "break" && b.type !== "certification");

export function strengthChecks(p: CardInput): StrengthCheck[] {
  const stories = storyBlocks(p.blocks);
  const outcomes = p.blocks.flatMap((b) => b.outcomes);
  const skills = skillStats(p.blocks);
  const verified = verifiedCount(p.blocks);
  return [
    {
      id: "headline",
      group: "complete",
      points: 10,
      met: p.headline.trim().length >= 20,
      hint: "Write a headline of at least 20 characters",
    },
    {
      id: "targets",
      group: "complete",
      points: 5,
      met: p.targetTitles.length > 0,
      hint: "Add the roles you’re aiming for",
    },
    {
      id: "where",
      group: "complete",
      points: 5,
      met: p.locations.length > 0 || p.remotePref !== "unknown",
      hint: "Say where you’d like to work, or that remote is fine",
    },
    {
      id: "first-block",
      group: "complete",
      points: 10,
      met: p.blocks.length >= 1,
      hint: "Add a milestone: a job, project, course, volunteering, anything you’re proud of",
    },
    {
      id: "second-block",
      group: "complete",
      points: 5,
      met: p.blocks.length >= 2,
      hint: "Add a second milestone of any kind",
    },
    {
      id: "stories",
      group: "complete",
      points: 15,
      met: stories.length > 0 && stories.every((b) => b.outcomes.length > 0),
      hint: "Add at least one outcome to every milestone",
    },
    {
      id: "measured",
      group: "complete",
      points: 5,
      met: outcomes.some(isMeasurable),
      hint: "Put a number on one outcome (people helped, time saved, %)",
    },
    {
      id: "skills",
      group: "complete",
      points: 10,
      met: skills.length >= 5,
      hint: "Tag at least five skills",
    },
    {
      id: "verified-1",
      group: "verified",
      points: 20,
      met: verified >= 1,
      hint: "Verify a milestone with a work email, or ask someone to vouch for it",
    },
    {
      id: "verified-2",
      group: "verified",
      points: 10,
      met: verified >= 2,
      hint: "Get a second verification: another vouch or work email",
    },
    {
      id: "verified-3",
      group: "verified",
      points: 5,
      met: verified >= 3,
      hint: "Get a third verification",
    },
  ];
}

export function profileStrength(p: CardInput): number {
  return strengthChecks(p).reduce((n, c) => n + (c.met ? c.points : 0), 0);
}

/** Points earned and available per group, for the owner's two meters. */
export function strengthByGroup(p: CardInput) {
  const out = { complete: { earned: 0, max: 0 }, verified: { earned: 0, max: 0 } };
  for (const c of strengthChecks(p)) {
    out[c.group].max += c.points;
    if (c.met) out[c.group].earned += c.points;
  }
  return out;
}

export function rarityFor(strength: number): Rarity {
  return [...RARITIES].reverse().find((r) => strength >= RARITY_FLOOR[r]) ?? "seed";
}

/** The next tier and the unmet steps worth the most points (owner's nudge). */
export function nextRarity(p: CardInput) {
  const strength = profileStrength(p);
  const current = rarityFor(strength);
  const next = RARITIES[RARITIES.indexOf(current) + 1];
  if (!next) return null;
  const steps = strengthChecks(p)
    .filter((c) => !c.met)
    .sort((a, b) => b.points - a.points);
  return {
    rarity: next,
    pointsNeeded: RARITY_FLOOR[next] - strength,
    steps: steps.slice(0, 3).map((c) => ({ id: c.id, hint: c.hint, points: c.points })),
  };
}

// --- Achievements ----------------------------------------------------------------------------

export interface Achievement {
  id: string;
  name: string;
  description: string;
  earned: boolean;
}

/** Every achievement is open to anyone: none depends on years, seniority or how many jobs. */
export function achievements(p: CardInput): Achievement[] {
  const stories = storyBlocks(p.blocks);
  const skills = skillStats(p.blocks);
  const types = new Set(skills.map((s) => s.type));
  const has = (t: ProfileBlock["type"]) => p.blocks.some((b) => b.type === t);
  return [
    {
      id: "first-block",
      name: "First card",
      description: "Added a first milestone",
      earned: p.blocks.length > 0,
    },
    {
      id: "stories",
      name: "Every story told",
      description: "An outcome on every milestone",
      earned: stories.length > 0 && stories.every((b) => b.outcomes.length > 0),
    },
    {
      id: "measured",
      name: "Measured impact",
      description: "An outcome with a number on it",
      earned: p.blocks.some((b) => b.outcomes.some(isMeasurable)),
    },
    {
      id: "signature",
      name: "Signature skill",
      description: "One skill used in two or more milestones",
      earned: skills.some((s) => s.uses >= 2),
    },
    {
      id: "range",
      name: "Wide range",
      description: "Skills across three or more types",
      earned: types.size >= 3,
    },
    { id: "builder", name: "Builder", description: "A project milestone", earned: has("project") },
    {
      id: "learner",
      name: "Always learning",
      description: "A learning milestone: a degree, course, bootcamp or self-taught",
      earned: has("education"),
    },
    {
      id: "certified",
      name: "Certified",
      description: "A certification on the card",
      earned: has("certification"),
    },
    {
      id: "checkable",
      name: "Check it yourself",
      description: "A certification with a link to check it with the issuer",
      earned: p.blocks.some((b) => b.type === "certification" && !!b.credentialUrl),
    },
    {
      id: "giving",
      name: "Giving back",
      description: "A volunteering milestone",
      earned: has("volunteer"),
    },
    {
      id: "whole-story",
      name: "Whole story",
      description: "Named a career break instead of leaving a gap",
      earned: has("break"),
    },
    {
      id: "verified",
      name: "Verified",
      description: "A milestone confirmed with a work email",
      earned: p.blocks.some((b) => b.verified.domains.length > 0),
    },
    {
      id: "vouched",
      name: "Vouched for",
      description: "Someone vouched for your work",
      earned: p.blocks.some((b) => b.verified.vouches.length > 0),
    },
    {
      id: "complete",
      name: "Fully complete",
      description: "Every part of the profile filled in",
      earned: strengthChecks(p).every((c) => c.group !== "complete" || c.met),
    },
  ];
}

// --- The whole card --------------------------------------------------------------------------

export const CARD_FINISHES = ["fern", "terracotta", "ochre", "sage", "bark"] as const;
export type CardFinish = (typeof CARD_FINISHES)[number];

export interface CardSummary {
  strength: number;
  rarity: Rarity;
  blocks: number;
  skills: SkillStat[];
  mix: { type: SkillType; share: number }[];
  /** The skill used most (the card's headline "type"). */
  signature: SkillStat | null;
  outcomes: number;
  /** Confirmed proofs: work-email domains plus people who vouched. */
  verified: number;
  achievements: Achievement[];
  /** Certifications, newest first, for the card's credential shelf. */
  certifications: Certification[];
}

export interface Certification {
  title: string;
  issuer: string | null;
  /** YYYY-MM issued, if given. */
  issued: string | null;
  /** YYYY-MM it expires, if given. */
  expires: string | null;
  /** True once the expiry month has passed. Shown, not hidden: it still happened. */
  expired: boolean;
  credentialUrl: string | null;
}

const thisMonth = (now: Date) =>
  `${String(now.getUTCFullYear())}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`;

export function certifications(blocks: ProfileBlock[], now = new Date()): Certification[] {
  const month = thisMonth(now);
  return blocks
    .filter((b) => b.type === "certification")
    .map((b) => ({
      title: b.title,
      issuer: b.org,
      issued: b.start,
      expires: b.end,
      expired: !!b.end && b.end < month,
      credentialUrl: b.credentialUrl ?? null,
    }))
    .sort((a, b) => (b.issued ?? "").localeCompare(a.issued ?? ""));
}

/**
 * The badges shown on the face of the card: up to `max` earned achievements, rarest-feeling first
 * (proof, then certifications, then the rest in list order).
 */
const BADGE_ORDER = ["verified", "vouched", "certified", "complete", "measured", "signature"];
export function featuredBadges(items: Achievement[], max = 4): Achievement[] {
  const rank = (a: Achievement) => {
    const i = BADGE_ORDER.indexOf(a.id);
    return i < 0 ? BADGE_ORDER.length : i;
  };
  return items
    .map((a, i) => ({ a, i }))
    .filter(({ a }) => a.earned)
    .sort((x, y) => rank(x.a) - rank(y.a) || x.i - y.i)
    .slice(0, max)
    .map(({ a }) => a);
}

export function cardSummary(p: CardInput): CardSummary {
  const skills = skillStats(p.blocks);
  const strength = profileStrength(p);
  return {
    strength,
    rarity: rarityFor(strength),
    blocks: p.blocks.length,
    skills,
    mix: typeMix(skills),
    signature: skills[0] ?? null,
    outcomes: p.blocks.reduce((n, b) => n + b.outcomes.length, 0),
    verified: verifiedCount(p.blocks),
    achievements: achievements(p),
    certifications: certifications(p.blocks),
  };
}
