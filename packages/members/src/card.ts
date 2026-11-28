/**
 * Trading-card mechanics for public profiles. Everything here is derived from what the person
 * actually entered (no invented numbers), so the card rewards a complete, specific profile:
 * rarity rises with profile strength, achievements unlock from real signals, and the owner sees
 * which steps lead to the next tier.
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

export function skillType(skill: string): SkillType {
  return TYPE_OF[skill.trim().toLowerCase()] ?? "craft";
}

// --- Stats -----------------------------------------------------------------------------------

const monthIndex = (ym: string) => {
  const [y, m] = ym.split("-").map(Number);
  return (y ?? 0) * 12 + ((m ?? 1) - 1);
};

/** Years of experience: the union of experience-block date ranges (overlaps count once). */
export function yearsOfExperience(blocks: ProfileBlock[], now = new Date()): number {
  const current = now.getUTCFullYear() * 12 + now.getUTCMonth();
  const ranges = blocks
    .flatMap((b) =>
      b.type === "experience" && b.start
        ? [[monthIndex(b.start), b.end ? monthIndex(b.end) + 1 : current + 1] as const]
        : [],
    )
    .filter(([s, e]) => e > s)
    .sort((a, b) => a[0] - b[0]);
  let months = 0;
  let reach = -Infinity;
  for (const [s, e] of ranges) {
    const from = Math.max(s, reach);
    if (e > from) months += e - from;
    reach = Math.max(reach, e);
  }
  return Math.round((months / 12) * 10) / 10;
}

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

// --- Strength and rarity ---------------------------------------------------------------------

export const RARITIES = ["common", "uncommon", "rare", "epic", "legendary"] as const;
export type Rarity = (typeof RARITIES)[number];
export const RARITY_LABEL: Record<Rarity, string> = {
  common: "Common",
  uncommon: "Uncommon",
  rare: "Rare",
  epic: "Epic",
  legendary: "Legendary",
};
const RARITY_FLOOR: Record<Rarity, number> = {
  common: 0,
  uncommon: 40,
  rare: 60,
  epic: 75,
  legendary: 90,
};

interface StrengthCheck {
  id: string;
  points: number;
  met: boolean;
  /** What to do to earn it, shown to the owner only. */
  hint: string;
}

export function strengthChecks(
  p: Pick<Profile, "headline" | "targetTitles" | "blocks">,
): StrengthCheck[] {
  const outcomes = p.blocks.flatMap((b) => b.outcomes);
  const skills = skillStats(p.blocks);
  const experience = p.blocks.filter((b) => b.type === "experience");
  return [
    {
      id: "headline",
      points: 10,
      met: p.headline.trim().length >= 20,
      hint: "Write a headline of at least 20 characters",
    },
    {
      id: "targets",
      points: 5,
      met: p.targetTitles.length > 0,
      hint: "Add the roles you’re aiming for",
    },
    {
      id: "first-block",
      points: 15,
      met: p.blocks.length >= 1,
      hint: "Add your first experience block",
    },
    {
      id: "three-blocks",
      points: 10,
      met: p.blocks.length >= 3,
      hint: "Add at least three blocks",
    },
    {
      id: "outcomes",
      points: 15,
      met: outcomes.length >= 3,
      hint: "Describe at least three outcomes",
    },
    {
      id: "measured",
      points: 15,
      met: outcomes.filter(isMeasurable).length >= 2,
      hint: "Put a number on two outcomes (%, $, time saved)",
    },
    { id: "skills", points: 10, met: skills.length >= 5, hint: "Tag at least five skills" },
    {
      id: "skills-deep",
      points: 5,
      met: skills.length >= 10,
      hint: "Tag ten or more skills across your blocks",
    },
    {
      id: "dated",
      points: 10,
      met: experience.length > 0 && experience.every((b) => !!b.start),
      hint: "Add start dates to every experience block",
    },
    {
      id: "range",
      points: 5,
      met: p.blocks.some((b) => b.type !== "experience"),
      hint: "Add a project or education block",
    },
  ];
}

export function profileStrength(p: Pick<Profile, "headline" | "targetTitles" | "blocks">): number {
  return strengthChecks(p).reduce((n, c) => n + (c.met ? c.points : 0), 0);
}

export function rarityFor(strength: number): Rarity {
  return [...RARITIES].reverse().find((r) => strength >= RARITY_FLOOR[r]) ?? "common";
}

/** The next tier and the unmet steps worth the most points (owner's nudge). */
export function nextRarity(p: Pick<Profile, "headline" | "targetTitles" | "blocks">) {
  const strength = profileStrength(p);
  const current = rarityFor(strength);
  const next = RARITIES[RARITIES.indexOf(current) + 1];
  if (!next) return null;
  const needed = RARITY_FLOOR[next] - strength;
  const steps = strengthChecks(p)
    .filter((c) => !c.met)
    .sort((a, b) => b.points - a.points);
  return {
    rarity: next,
    pointsNeeded: needed,
    steps: steps.slice(0, 3).map((c) => ({ hint: c.hint, points: c.points })),
  };
}

// --- Achievements ----------------------------------------------------------------------------

export interface Achievement {
  id: string;
  name: string;
  description: string;
  earned: boolean;
}

export function achievements(p: Pick<Profile, "blocks">, now = new Date()): Achievement[] {
  const outcomes = p.blocks.flatMap((b) => b.outcomes);
  const skills = skillStats(p.blocks);
  const languages = skills.filter((s) => s.type === "code").length;
  const types = new Set(skills.map((s) => s.type));
  const longest = Math.max(
    0,
    ...p.blocks
      .filter((b) => b.type === "experience" && b.start)
      .map((b) => yearsOfExperience([{ ...b, type: "experience" }], now)),
  );
  return [
    {
      id: "measured",
      name: "Measured impact",
      description: "Three outcomes with a number on them",
      earned: outcomes.filter(isMeasurable).length >= 3,
    },
    {
      id: "signature",
      name: "Signature skill",
      description: "One skill used in three or more blocks",
      earned: skills.some((s) => s.uses >= 3),
    },
    {
      id: "polyglot",
      name: "Polyglot",
      description: "Three or more programming languages",
      earned: languages >= 3,
    },
    {
      id: "range",
      name: "Wide range",
      description: "Skills across four or more types",
      earned: types.size >= 4,
    },
    {
      id: "long-haul",
      name: "Long haul",
      description: "Four or more years in one role",
      earned: longest >= 4,
    },
    {
      id: "builder",
      name: "Builder",
      description: "Two or more project blocks",
      earned: p.blocks.filter((b) => b.type === "project").length >= 2,
    },
    {
      id: "scholar",
      name: "Scholar",
      description: "An education block",
      earned: p.blocks.some((b) => b.type === "education"),
    },
    {
      id: "veteran",
      name: "Veteran",
      description: "Ten or more years of experience",
      earned: yearsOfExperience(p.blocks, now) >= 10,
    },
  ];
}

// --- The whole card --------------------------------------------------------------------------

export const CARD_FINISHES = ["fern", "terracotta", "ochre", "sage", "bark"] as const;
export type CardFinish = (typeof CARD_FINISHES)[number];

export interface CardSummary {
  strength: number;
  rarity: Rarity;
  years: number;
  skills: SkillStat[];
  mix: { type: SkillType; share: number }[];
  /** The skill used most (the card's headline "type"). */
  signature: SkillStat | null;
  outcomes: number;
  measured: number;
  achievements: Achievement[];
}

export function cardSummary(
  p: Pick<Profile, "headline" | "targetTitles" | "blocks">,
  now = new Date(),
): CardSummary {
  const skills = skillStats(p.blocks);
  const strength = profileStrength(p);
  const outcomes = p.blocks.flatMap((b) => b.outcomes);
  return {
    strength,
    rarity: rarityFor(strength),
    years: yearsOfExperience(p.blocks, now),
    skills,
    mix: typeMix(skills),
    signature: skills[0] ?? null,
    outcomes: outcomes.length,
    measured: outcomes.filter(isMeasurable).length,
    achievements: achievements(p, now),
  };
}
