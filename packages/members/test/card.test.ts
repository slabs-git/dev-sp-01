import { describe, expect, it } from "vitest";
import {
  achievements,
  cardSummary,
  nextRarity,
  profileStrength,
  rarityFor,
  skillStats,
  skillType,
  typeMix,
  yearsOfExperience,
  type Profile,
} from "../src/index.js";

const NOW = new Date("2026-11-28T12:00:00Z");

type Block = Profile["blocks"][number];
const block = (b: Partial<Block>): Block => ({
  id: crypto.randomUUID(),
  type: "experience",
  title: "Engineer",
  org: "Acme",
  start: null,
  end: null,
  outcomes: [],
  skills: [],
  ...b,
});

const empty: Profile = {
  headline: "",
  targetTitles: [],
  salaryFloor: null,
  locations: [],
  remotePref: "unknown",
  visibleToRecruiters: false,
  blocks: [],
};

const full: Profile = {
  ...empty,
  headline: "Data engineer who builds pipelines analysts trust",
  targetTitles: ["Data engineer"],
  blocks: [
    block({
      title: "Senior Data Engineer",
      start: "2021-03",
      outcomes: ["Cut warehouse cost 38%", "Built the claims pipeline 60 analysts use"],
      skills: ["Python", "SQL", "dbt", "Airflow", "AWS", "Mentoring"],
    }),
    block({
      title: "Data Engineer",
      start: "2016-01",
      end: "2021-02",
      outcomes: ["Moved batch to streaming, 12 h to 2 min"],
      skills: ["Python", "Spark", "Kafka", "SQL"],
    }),
    block({
      type: "project",
      title: "Open-source dbt package",
      outcomes: [],
      skills: ["Python", "dbt"],
    }),
    block({ type: "education", title: "BS Computer Science", skills: ["Java", "Go"] }),
  ],
};

describe("skills", () => {
  it("types skills, case-insensitively, defaulting to craft", () => {
    expect([
      skillType("Python"),
      skillType("SQL"),
      skillType("k8s"),
      skillType("Figma"),
      skillType("Mentoring"),
      skillType("Zendesk"),
      skillType("Basket weaving"),
    ]).toEqual(["code", "data", "cloud", "design", "people", "ops", "craft"]);
  });

  it("counts uses per skill across blocks, with stars capped at three", () => {
    const stats = skillStats(full.blocks);
    expect(stats[0]).toEqual({ name: "Python", type: "code", uses: 3, stars: 3 });
    expect(stats.find((s) => s.name === "SQL")).toMatchObject({ uses: 2, stars: 2 });
    expect(stats.find((s) => s.name === "Kafka")).toMatchObject({
      uses: 1,
      stars: 1,
      type: "data",
    });
    // Same skill in different case within a block counts once.
    expect(skillStats([block({ skills: ["sql", "SQL"] })])).toEqual([
      { name: "sql", type: "data", uses: 1, stars: 1 },
    ]);
  });

  it("mixes types by share", () => {
    const mix = typeMix(skillStats(full.blocks));
    expect(mix[0]).toEqual({ type: "data", share: 7 / 14 });
    expect(mix.reduce((n, m) => n + m.share, 0)).toBeCloseTo(1);
    expect(typeMix([])).toEqual([]);
  });
});

describe("experience", () => {
  it("adds up experience ranges, counting overlaps once and open ranges to now", () => {
    expect(yearsOfExperience(full.blocks, NOW)).toBeCloseTo(10.9, 1);
    const overlapping = [
      block({ start: "2020-01", end: "2021-12" }),
      block({ start: "2021-01", end: "2022-12" }),
    ];
    expect(yearsOfExperience(overlapping, NOW)).toBe(3);
    expect(
      yearsOfExperience(
        [block({ start: "2020-01", end: "2021-12" }), block({ start: "2020-06", end: "2020-09" })],
        NOW,
      ),
    ).toBe(2);
    expect(yearsOfExperience([block({ start: null })], NOW)).toBe(0);
    expect(yearsOfExperience([block({ type: "project", start: "2010-01" })], NOW)).toBe(0);
  });
});

describe("strength and rarity", () => {
  it("scores an empty profile common and a full one legendary", () => {
    expect(profileStrength(empty)).toBe(0);
    expect(rarityFor(profileStrength(empty))).toBe("common");
    expect(profileStrength(full)).toBe(100);
    expect(rarityFor(100)).toBe("legendary");
    expect([39, 40, 60, 75, 90].map(rarityFor)).toEqual([
      "common",
      "uncommon",
      "rare",
      "epic",
      "legendary",
    ]);
  });

  it("tells the owner the most valuable next steps", () => {
    expect(nextRarity(full)).toBeNull();
    const next = nextRarity(empty);
    expect(next).toMatchObject({ rarity: "uncommon", pointsNeeded: 40 });
    expect(next?.steps.map((s) => s.points)).toEqual([15, 15, 15]);
    expect(next?.steps[0]?.hint).toBe("Add your first experience block");
  });
});

describe("achievements", () => {
  it("unlocks from real signals only", () => {
    const earned = achievements(full, NOW)
      .filter((a) => a.earned)
      .map((a) => a.id);
    expect(earned).toEqual([
      "measured",
      "signature",
      "polyglot",
      "range",
      "long-haul",
      "scholar",
      "veteran",
    ]);
    expect(achievements(empty, NOW).every((a) => !a.earned)).toBe(true);
  });

  it("builds the whole card summary", () => {
    const card = cardSummary(full, NOW);
    expect(card).toMatchObject({
      strength: 100,
      rarity: "legendary",
      outcomes: 3,
      measured: 3,
      signature: { name: "Python" },
    });
    expect(cardSummary(empty, NOW)).toMatchObject({ signature: null, years: 0, rarity: "common" });
  });
});
