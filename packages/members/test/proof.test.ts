import { describe, expect, it } from "vitest";
import {
  blockLevel,
  fitLine,
  MAX_PREP_STEPS,
  prepSteps,
  roleFit,
  roleSkills,
  skillProof,
} from "../src/proof.js";
import type { ProfileBlock } from "../src/profile.js";

const block = (over: Partial<ProfileBlock>): ProfileBlock => ({
  id: over.title ?? "b",
  type: "experience",
  title: "Analyst",
  org: "Acme",
  start: null,
  end: null,
  outcomes: [],
  skills: [],
  verified: { domains: [], vouches: [] },
  ...over,
});

describe("proof levels", () => {
  it("is stated with no outcome, shown with one, backed with something outside their own words", () => {
    expect(blockLevel(block({ skills: ["SQL"] }))).toBe("stated");
    expect(blockLevel(block({ outcomes: ["Cut cost 12%"] }))).toBe("shown");
    expect(blockLevel(block({ sampleUrl: "https://example.com/report" }))).toBe("backed");
    expect(blockLevel(block({ verified: { domains: [], vouches: ["manager"] } }))).toBe("backed");
    expect(
      blockLevel(block({ type: "certification", credentialUrl: "https://credly.example/x" })),
    ).toBe("backed");
    // A credential link only counts on a certification.
    expect(blockLevel(block({ credentialUrl: "https://credly.example/x" }))).toBe("stated");
  });

  it("gives each skill its strongest proof, with aliases folded together", () => {
    const proof = skillProof({
      blocks: [
        block({ title: "A", skills: ["Postgres"] }),
        block({ title: "B", skills: ["PostgreSQL", "Excel"], outcomes: ["Halved load time"] }),
        block({ title: "C", type: "break", skills: ["Sailing"] }),
      ],
    });
    expect(proof.get("postgresql")?.level).toBe("shown");
    expect(proof.get("postgresql")?.evidence.map((e) => e.title)).toEqual(["B", "A"]);
    expect(proof.get("excel")?.evidence[0]?.outcome).toBe("Halved load time");
    expect(proof.has("sailing")).toBe(false);
  });

  it("tallies a role's skills against a profile", () => {
    const fit = roleFit(["sql", "forecasting", "excel"], {
      blocks: [
        block({ title: "A", skills: ["SQL"], outcomes: ["Built the weekly report"] }),
        block({ title: "B", skills: ["Excel"] }),
      ],
    });
    expect(fit.matched).toEqual(["sql", "excel"]);
    expect(fit.missing).toEqual(["forecasting"]);
    expect(fit.proven).toEqual(["sql"]);
    expect(fitLine(fit)).toBe("2 of 3 skills, 1 with proof");
    expect(fitLine(roleFit(["sql"], { blocks: [] }))).toBe("0 of 1 skill");
    expect(fitLine(roleFit([], { blocks: [] }))).toBe("No skills listed for this role");
  });

  it("measures a role on its must-haves, or on its text when none are picked", () => {
    expect(roleSkills(["SQL", "k8s", "sql"], ["python"])).toEqual(["sql", "kubernetes"]);
    expect(roleSkills([], ["python"])).toEqual(["python"]);
    expect(roleSkills(["a", "b", "c", "d", "e", "f"], [])).toHaveLength(5);
  });

  it("lists prep steps: stated skills to show first, then gaps, at most three", () => {
    expect(
      prepSteps({
        matched: ["go", "sql"],
        missing: ["kafka", "rust", "k8s"],
        levels: { go: "stated", sql: "shown" },
      }),
    ).toEqual([
      { skill: "go", kind: "show" },
      { skill: "kafka", kind: "gap" },
      { skill: "rust", kind: "gap" },
    ]);
    expect(prepSteps({ matched: ["sql"], missing: [], levels: { sql: "backed" } })).toEqual([]);
    // A matched skill with no level recorded counts as stated.
    expect(prepSteps({ matched: ["go"], missing: [], levels: {} })).toEqual([
      { skill: "go", kind: "show" },
    ]);
    expect(MAX_PREP_STEPS).toBe(3);
  });
});
