import { parseSearchParams } from "@samepath/search";
import { describe, expect, it } from "vitest";
import { looksPlain, skillMatches, understandSearch } from "../src/index.js";

const read = (q: string, extra = "") =>
  understandSearch(parseSearchParams(new URLSearchParams(`q=${encodeURIComponent(q)}${extra}`)));
const filters = (q: string, extra = "") => {
  const p = read(q, extra)?.params;
  return (
    p && {
      q: p.q,
      l: p.l,
      remote: p.remote,
      seniority: p.seniority,
      salary: p.salary,
      posted: p.posted,
      sort: p.sort,
      paid: p.paid,
      skills: p.skills,
    }
  );
};

describe("plain-language search", () => {
  it("reads a full request into filters, keyword and skills", () => {
    const r = read(
      "senior remote backend job using Go and Kubernetes, over $180k, posted this week",
    );
    expect(r?.params).toMatchObject({
      q: "backend",
      remote: ["remote"],
      seniority: ["senior"],
      salary: 180_000,
      posted: "7",
      skills: ["go", "kubernetes"],
    });
    expect(r?.understood).toEqual([
      "“backend”",
      "$180K+ a year",
      "Posted in the past week",
      "Remote",
      "Senior",
      "Skills: Go, Kubernetes",
    ]);
  });

  it("finds places, levels and keeps role-naming skills in the keyword", () => {
    expect(
      filters("I'm looking for a junior frontend developer role in Berlin with React"),
    ).toEqual(
      expect.objectContaining({
        q: "frontend developer",
        l: "Berlin",
        seniority: ["entry"],
        skills: ["react"],
      }),
    );
    expect(filters("python developer jobs in Austin")).toEqual(
      expect.objectContaining({ q: "python developer", l: "Austin", skills: ["python"] }),
    );
    expect(filters("product designer hybrid in Lisbon with salary listed")).toEqual(
      expect.objectContaining({
        q: "product designer",
        l: "Lisbon",
        remote: ["hybrid"],
        paid: true,
      }),
    );
  });

  it("knows city nicknames and doesn't read a skill as a place", () => {
    expect(filters("data scientist in NYC paying 150k+ newest first")).toEqual(
      expect.objectContaining({
        q: "data scientist",
        l: "New York",
        salary: 150_000,
        sort: "newest",
      }),
    );
    expect(filters("backend work in Go please")).toEqual(
      expect.objectContaining({ q: "backend", l: "", skills: ["go"] }),
    );
    expect(filters("remote jobs near sf")?.l).toBe("San Francisco");
  });

  it("reads pay as yearly, hourly, ranges and sorts", () => {
    expect(filters("machine learning engineer with 5+ years of experience, $90/hr")).toEqual(
      expect.objectContaining({ q: "machine learning engineer", salary: 187_000 }),
    );
    expect(filters("analyst roles $120-160k in Chicago")?.salary).toBe(120_000);
    expect(filters("highest paying staff engineer roles in San Francisco")).toEqual(
      expect.objectContaining({ q: "engineer", sort: "salary", seniority: ["staff"] }),
    );
    // A bare number isn't pay, and neither is a 401k.
    expect(filters("engineer with 401k match and 3 day weeks")?.salary).toBeUndefined();
  });

  it("leaves lead roles' levels in the keyword, since listings file them as managers", () => {
    expect(filters("senior engineering manager remote")).toEqual(
      expect.objectContaining({
        q: "senior engineering manager",
        seniority: [],
        remote: ["remote"],
      }),
    );
  });

  it("drops mid-level rather than filtering on it", () => {
    expect(filters("mid-level data engineer remote")).toEqual(
      expect.objectContaining({ q: "data engineer", seniority: [], remote: ["remote"] }),
    );
  });

  it("searches by skills alone when no role is named", () => {
    expect(filters("a job where I can use React Native and TypeScript")).toEqual(
      expect.objectContaining({ q: "", skills: ["react native", "typescript"] }),
    );
    expect(filters("remote python jobs")).toEqual(
      expect.objectContaining({ q: "", remote: ["remote"], skills: ["python"] }),
    );
  });

  it("keeps filters the person already set, and adds to them", () => {
    const p = filters(
      "senior remote data engineer in Denver",
      "&l=Boston&remote=hybrid&salary=90000",
    );
    expect(p).toEqual(
      expect.objectContaining({ l: "Boston", remote: ["hybrid", "remote"], salary: 90_000 }),
    );
  });

  it("leaves keyword searches and search syntax alone", () => {
    expect(read("data engineer")).toBeNull();
    expect(read("underwater basket weaving")).toBeNull();
    expect(read('"staff engineer" remote -crypto')).toBeNull();
    expect(read("senior remote backend engineer", "&exact=1")).toBeNull();
    expect(looksPlain("two words")).toBe(false);
    expect(looksPlain("three whole words")).toBe(true);
  });

  it("matches skills once each, longest first", () => {
    expect(skillMatches("React Native and React with k8s").map((m) => m.key)).toEqual([
      "react native",
      "kubernetes",
    ]);
  });
});
