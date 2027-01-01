import { describe, expect, it } from "vitest";
import {
  achievements,
  cardSummary,
  certifications,
  featuredBadges,
  nextRarity,
  profileStrength,
  rarityFor,
  skillStats,
  skillType,
  strengthByGroup,
  typeMix,
  verifiedCount,
  type Profile,
  type ProfileBlock,
} from "../src/index.js";

const block = (b: Partial<ProfileBlock>): ProfileBlock => ({
  id: crypto.randomUUID(),
  type: "experience",
  title: "Engineer",
  org: "Acme",
  start: null,
  end: null,
  outcomes: [],
  skills: [],
  verified: { domains: [], vouches: [] },
  ...b,
});

type Card = Pick<Profile, "headline" | "targetTitles" | "locations" | "remotePref" | "blocks">;
const empty: Card = {
  headline: "",
  targetTitles: [],
  locations: [],
  remotePref: "unknown",
  blocks: [],
};
const basics = {
  headline: "Support specialist moving into data analysis",
  targetTitles: ["Data analyst"],
  locations: [],
  remotePref: "remote" as const,
};

/** First job seeker: a bootcamp and one project, both vouched for. No paid work history at all. */
const newcomer: Card = {
  ...basics,
  blocks: [
    block({
      type: "project",
      title: "Library usage dashboard",
      outcomes: ["Showed 3 branches where weekend hours were unused"],
      skills: ["SQL", "Tableau", "Python"],
      verified: { domains: [], vouches: ["client"] },
    }),
    block({
      type: "education",
      title: "Data analytics bootcamp",
      outcomes: ["Capstone on transit delays"],
      skills: ["Statistics", "Excel"],
      verified: { domains: [], vouches: ["teacher"] },
    }),
  ],
};

/** Twenty years of work, but nothing filled in beyond titles and nothing verified. */
const longCareer: Card = {
  ...empty,
  blocks: [
    block({ title: "Principal Engineer", start: "2015-01", skills: ["Go"] }),
    block({ title: "Senior Engineer", start: "2010-01", end: "2014-12" }),
    block({ title: "Engineer", start: "2005-01", end: "2009-12" }),
  ],
};

describe("skills", () => {
  it("types skills, case-insensitively, defaulting to craft", () => {
    expect(
      ["Python", "SQL", "k8s", "Figma", "Mentoring", "Zendesk", "Basket weaving"].map(skillType),
    ).toEqual(["code", "data", "cloud", "design", "people", "ops", "craft"]);
  });

  it("counts uses per skill across blocks, with stars capped at three", () => {
    const stats = skillStats([
      block({ skills: ["Python", "SQL"] }),
      block({ skills: ["python"] }),
      block({ skills: ["Python"] }),
    ]);
    expect(stats[0]).toEqual({ name: "Python", type: "code", uses: 3, stars: 3 });
    expect(stats[1]).toMatchObject({ name: "SQL", uses: 1, stars: 1 });
    expect(skillStats([block({ skills: ["sql", "SQL"] })])).toEqual([
      { name: "sql", type: "data", uses: 1, stars: 1 },
    ]);
  });

  it("mixes types by share", () => {
    const mix = typeMix(skillStats(newcomer.blocks));
    expect(mix[0]).toEqual({ type: "data", share: 4 / 5 });
    expect(mix.reduce((n, m) => n + m.share, 0)).toBeCloseTo(1);
    expect(typeMix([])).toEqual([]);
  });
});

describe("strength rewards completion and verification, not tenure", () => {
  it("lets a first job seeker reach the top tier", () => {
    expect(profileStrength(newcomer)).toBe(95);
    expect(rarityFor(profileStrength(newcomer))).toBe("evergreen");
    expect(strengthByGroup(newcomer)).toEqual({
      complete: { earned: 65, max: 65 },
      verified: { earned: 30, max: 35 },
    });
  });

  it("gives a long career nothing for its length", () => {
    // Two blocks' worth of points, the same as any two blocks would earn.
    expect(profileStrength(longCareer)).toBe(15);
    expect(rarityFor(profileStrength(longCareer))).toBe("seed");
    const short = {
      ...longCareer,
      blocks: longCareer.blocks.map((b) => ({ ...b, start: null, end: null })),
    };
    expect(profileStrength(short)).toBe(profileStrength(longCareer));
  });

  it("doesn't ask career breaks for outcomes or proof", () => {
    const withBreak: Card = {
      ...newcomer,
      blocks: [...newcomer.blocks, block({ type: "break", title: "Caring for family" })],
    };
    expect(profileStrength(withBreak)).toBe(profileStrength(newcomer));
    expect(achievements(withBreak).find((a) => a.id === "whole-story")?.earned).toBe(true);
  });

  it("counts every work-email domain and every person who vouched", () => {
    expect(
      verifiedCount([
        block({ verified: { domains: ["acme.com"], vouches: ["manager", "colleague"] } }),
      ]),
    ).toBe(3);
    const third: Card = {
      ...newcomer,
      blocks: [
        ...newcomer.blocks,
        block({
          outcomes: ["Answered 40 tickets a day"],
          verified: { domains: ["acme.com"], vouches: [] },
        }),
      ],
    };
    expect(profileStrength(third)).toBe(100);
  });

  it("names tiers as growth and starts everyone as a seed", () => {
    expect(profileStrength(empty)).toBe(0);
    expect([0, 29, 30, 55, 75, 90].map(rarityFor)).toEqual([
      "seed",
      "seed",
      "sprout",
      "bloom",
      "grove",
      "evergreen",
    ]);
  });

  it("tells the owner the most valuable next steps", () => {
    expect(
      nextRarity({
        ...newcomer,
        blocks: [
          ...newcomer.blocks,
          block({ outcomes: ["x"], verified: { domains: ["a.com"], vouches: [] } }),
        ],
      }),
    ).toBeNull();
    const next = nextRarity(empty);
    expect(next).toMatchObject({ rarity: "sprout", pointsNeeded: 30 });
    expect(next?.steps.map((s) => s.points)).toEqual([20, 15, 10]);
    expect(next?.steps[0]?.hint).toMatch(/vouch/);
    // Each step names its check, so the profile page can link to the field that fixes it.
    expect(next?.steps.map((s) => s.id)).toEqual(["verified-1", "stories", "headline"]);
  });
});

describe("achievements", () => {
  it("unlocks from real signals, none of them tenure", () => {
    const earned = achievements(newcomer)
      .filter((a) => a.earned)
      .map((a) => a.id);
    expect(earned).toEqual([
      "first-block",
      "stories",
      "measured",
      "builder",
      "learner",
      "vouched",
      "complete",
    ]);
    expect(achievements(empty).every((a) => !a.earned)).toBe(true);
    const ids = achievements(empty).map((a) => a.id);
    expect(ids).not.toContain("veteran");
    expect(ids).not.toContain("long-haul");
  });

  it("builds the whole card summary", () => {
    expect(cardSummary(newcomer)).toMatchObject({
      strength: 95,
      rarity: "evergreen",
      blocks: 2,
      outcomes: 2,
      verified: 2,
      signature: { name: "Excel" },
    });
    expect(cardSummary(empty)).toMatchObject({ signature: null, verified: 0, rarity: "seed" });
    expect(cardSummary(empty)).not.toHaveProperty("years");
  });
});

describe("certifications and badges", () => {
  const certified: Card = {
    ...newcomer,
    blocks: [
      ...newcomer.blocks,
      block({
        type: "certification",
        title: "Google Data Analytics Certificate",
        org: "Google",
        start: "2025-03",
        credentialUrl: "https://www.credly.com/badges/abc",
      }),
      block({
        type: "certification",
        title: "Old cert",
        org: "Issuer",
        start: "2019-01",
        end: "2021-01",
      }),
    ],
  };

  it("doesn't ask certifications for outcomes", () => {
    expect(profileStrength(certified)).toBe(profileStrength(newcomer));
    const earned = achievements(certified).filter((a) => a.earned);
    expect(earned.map((a) => a.id)).toEqual(expect.arrayContaining(["certified", "checkable"]));
  });

  it("lists certifications newest first and marks expired ones", () => {
    expect(certifications(certified.blocks, new Date("2026-12-01T00:00:00Z"))).toEqual([
      {
        title: "Google Data Analytics Certificate",
        issuer: "Google",
        issued: "2025-03",
        expires: null,
        expired: false,
        credentialUrl: "https://www.credly.com/badges/abc",
      },
      {
        title: "Old cert",
        issuer: "Issuer",
        issued: "2019-01",
        expires: "2021-01",
        expired: true,
        credentialUrl: null,
      },
    ]);
  });

  it("features proof and certifications first, at most four", () => {
    const badges = featuredBadges(achievements(certified));
    expect(badges.map((b) => b.id)).toEqual(["vouched", "certified", "complete", "measured"]);
    expect(featuredBadges(achievements(empty))).toEqual([]);
  });
});
