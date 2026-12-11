import { describe, expect, it } from "vitest";
import { allGrowthIdeas, growthPlan, MAX_GROWTH_SKILLS, type ProfileBlock } from "../src/index.js";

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

describe("growthPlan", () => {
  it("gives the most-used skills an AI, certification and learning idea each", () => {
    const plan = growthPlan([
      block({ skills: ["Python", "SQL"] }),
      block({ skills: ["python", "AWS"] }),
    ]);
    expect(plan.map((s) => s.name)).toEqual(["Python", "AWS", "SQL"]);
    expect(plan[0]?.uses).toBe(2);
    for (const s of plan) expect(s.ideas.map((i) => i.kind)).toEqual(["ai", "cert", "learn"]);
    expect(plan[1]?.ideas[1]?.title).toBe("AWS Certified Solutions Architect – Associate");
  });

  it("folds aliases into the catalog key", () => {
    const [k8s] = growthPlan([block({ skills: ["k8s"] })]);
    expect(k8s?.key).toBe("kubernetes");
    expect(k8s?.ideas[1]?.title).toContain("CKA");
  });

  it("falls back to the skill type, without repeating the same idea for two skills", () => {
    const plan = growthPlan([block({ skills: ["Rust", "Elixir"] })]);
    // Both are code skills with no entry of their own: the second has nothing new to show.
    expect(plan).toHaveLength(1);
    expect(plan[0]?.type).toBe("code");
    const crafts = growthPlan([block({ skills: ["Woodworking"] })]);
    expect(crafts[0]?.ideas.map((i) => i.kind)).toEqual(["ai", "learn"]);
  });

  it("marks ideas the profile already shows, by name or short name", () => {
    const plan = growthPlan([
      block({ skills: ["Kubernetes"] }),
      block({ type: "education", title: "CKA", org: "Linux Foundation", skills: [] }),
    ]);
    const cert = plan[0]?.ideas.find((i) => i.kind === "cert");
    expect(cert?.onProfile).toBe(true);
    expect(plan[0]?.ideas.find((i) => i.kind === "learn")?.onProfile).toBe(false);
    // Whole words only: "ACC" inside "Accounting" isn't the coaching credential.
    const coaching = growthPlan([
      block({ skills: ["Coaching"] }),
      block({ title: "Accounting lead", skills: [] }),
    ]);
    expect(coaching[0]?.ideas.find((i) => i.kind === "cert")?.onProfile).toBe(false);
  });

  it("caps the number of skills and returns nothing for a profile without skills", () => {
    const many = "Python,SQL,AWS,Kubernetes,Figma,Excel,Salesforce,Terraform"
      .split(",")
      .map((s) => block({ skills: [s] }));
    expect(growthPlan(many)).toHaveLength(MAX_GROWTH_SKILLS);
    expect(growthPlan([block({})])).toEqual([]);
  });
});

describe("growth catalog", () => {
  it("links every idea over https and explains it", () => {
    const ideas = allGrowthIdeas();
    expect(ideas.length).toBeGreaterThan(50);
    for (const i of ideas) {
      expect(i.url).toMatch(/^https:\/\/[a-z0-9.-]+\.[a-z]{2,}\//);
      expect(i.why.length).toBeGreaterThan(30);
      expect(i.title.length).toBeLessThan(90);
    }
  });
});
