import { describe, expect, it } from "vitest";
import { ashby, greenhouse, lever } from "../src/index.js";
import { fakeHttp, fixture, seed } from "./helpers.js";

const GH_URL =
  "https://boards-api.greenhouse.io/v1/boards/airbnb/jobs?content=true&pay_transparency=true";
const LEVER_URL = "https://api.lever.co/v0/postings/spotify?mode=json";
const ASHBY_URL = "https://api.ashbyhq.com/posting-api/job-board/ramp?includeCompensation=true";

describe("greenhouse", () => {
  it("fetches and normalizes a board", async () => {
    const { http } = fakeHttp({ [GH_URL]: [200, fixture("greenhouse")] });
    const company = seed("greenhouse", "airbnb");
    const raw = await greenhouse.fetch(company, http);
    expect(raw).toHaveLength(2);
    const [paid, unpaid] = raw!.map((j) => greenhouse.normalize(j, company));
    expect(paid).toMatchObject({
      title: "AirCover Specialist, Claims Experience",
      location: "Canada",
      remoteType: "remote",
      salary: { min: 58000, max: 68000, currency: "CAD", period: "year", origin: "structured" },
    });
    expect(paid!.descriptionHtml.startsWith("<")).toBe(true); // entity-decoded
    expect(unpaid).toMatchObject({
      location: "Barcelona, Spain",
      remoteType: "hybrid",
      salary: null,
    });
    expect(unpaid!.postedAt?.toISOString()).toBe("2026-11-10T09:49:33.000Z");
  });

  it("returns null for a board that doesn't exist", async () => {
    const { http } = fakeHttp({});
    expect(await greenhouse.fetch(seed("greenhouse", "nope"), http)).toBeNull();
  });
});

describe("lever", () => {
  it("uses the structured range, then falls back to text in 'additional'", async () => {
    const { http } = fakeHttp({ [LEVER_URL]: [200, fixture("lever")] });
    const company = seed("lever", "spotify");
    const jobs = (await lever.fetch(company, http))!.map((j) => lever.normalize(j, company));
    expect(jobs[0]!.salary).toEqual({
      min: 75645,
      max: 94556,
      currency: "USD",
      period: "year",
      origin: "structured",
    });
    expect(jobs[1]!.salary).toEqual({
      min: 87069,
      max: 124385,
      currency: "USD",
      period: "year",
      origin: "text",
    });
    expect(jobs[1]!.employmentType).toBe("full_time");
    expect(jobs[2]).toMatchObject({
      remoteType: "remote",
      location: "New York, NY; San Francisco, CA",
    });
    expect(jobs[0]!.applyUrl).toMatch(/\/apply$/);
  });
});

describe("ashby", () => {
  it("reads the compensation summary and secondary locations", async () => {
    const { http } = fakeHttp({ [ASHBY_URL]: [200, fixture("ashby")] });
    const company = seed("ashby", "ramp");
    const jobs = (await ashby.fetch(company, http))!.map((j) => ashby.normalize(j, company));
    expect(jobs[0]).toMatchObject({
      title: "Software Engineer, Security, Cloud",
      normalizedTitle: "software engineer security cloud",
      remoteType: "hybrid",
      employmentType: "full_time",
      salary: { min: 211400, max: 290600, currency: "USD", period: "year", origin: "structured" },
    });
    expect(jobs[0]!.location).toContain("Remote (US)");
    expect(jobs[1]!.salary).toBeNull();
  });

  it("drops unlisted jobs", async () => {
    const board = fixture("ashby") as { jobs: { isListed: boolean }[] };
    board.jobs[1]!.isListed = false;
    const { http } = fakeHttp({ [ASHBY_URL]: [200, board] });
    expect(await ashby.fetch(seed("ashby", "ramp"), http)).toHaveLength(1);
  });
});
