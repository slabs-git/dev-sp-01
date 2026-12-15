import { describe, expect, it } from "vitest";
import { parseWorkdaySlug, smartrecruiters, workable, workday } from "../src/index.js";
import { WORKDAY_MAX_JOBS } from "../src/adapters/workday.js";
import { fakeHttp, fixture, seed } from "./helpers.js";

describe("workable", () => {
  const URL = "https://apply.workable.com/api/v1/widget/accounts/huggingface?details=true";

  it("normalizes the widget feed", async () => {
    const { http } = fakeHttp({ [URL]: [200, fixture("workable")] });
    const company = seed("workable", "huggingface");
    const jobs = (await workable.fetch(company, http))!.map((j) => workable.normalize(j, company));
    expect(jobs[0]).toMatchObject({
      externalId: "A1B2C3D4E5",
      location: "New York, New York, United States; Paris, Île-de-France, France",
      remoteType: "remote",
      employmentType: "full_time",
      seniority: "senior",
      salary: { min: 180000, max: 240000, currency: "USD", period: "year", origin: "text" },
      applyUrl: "https://apply.workable.com/j/A1B2C3D4E5",
    });
    expect(jobs[0]!.postedAt?.toISOString()).toBe("2026-11-28T00:00:00.000Z");
    expect(jobs[1]).toMatchObject({
      location: "Paris, Île-de-France, France", // from the top-level fields
      remoteType: "onsite",
      employmentType: "part_time",
      salary: null,
    });
    expect(jobs[1]!.postedAt?.toISOString()).toBe("2026-11-02T00:00:00.000Z");
  });

  it("returns null for an account that doesn't exist", async () => {
    const { http } = fakeHttp({});
    expect(await workable.fetch(seed("workable", "nope"), http)).toBeNull();
  });
});

describe("smartrecruiters", () => {
  const LIST = "https://api.smartrecruiters.com/v1/companies/Visa/postings?limit=100&offset=0";
  const DETAIL = "https://api.smartrecruiters.com/v1/companies/Visa/postings/744000012345678";

  it("merges each posting's detail into the list item", async () => {
    const { http, calls } = fakeHttp({
      [LIST]: [200, fixture("smartrecruiters-list")],
      [DETAIL]: [200, fixture("smartrecruiters-detail")],
    });
    const company = seed("smartrecruiters", "Visa");
    const raw = await smartrecruiters.fetch(company, http);
    expect(calls.filter((c) => c === LIST)).toHaveLength(1); // 2 of 2 found: no second page
    const [full, bare] = raw!.map((j) => smartrecruiters.normalize(j, company));
    expect(full).toMatchObject({
      externalId: "744000012345678",
      location: "Austin, TX, United States",
      remoteType: "hybrid",
      employmentType: "full_time",
      seniority: "senior",
      salary: { min: 150000, max: 210000, currency: "USD", period: "year", origin: "text" },
      applyUrl:
        "https://jobs.smartrecruiters.com/Visa/744000012345678-senior-software-engineer-payments",
    });
    expect(full!.descriptionHtml).toContain("<h3>Qualifications</h3>");
    expect(full!.postedAt?.toISOString()).toBe("2026-11-30T17:02:11.000Z");
    // The second posting's detail call 404s: list fields only, URL built from the ids.
    expect(bare).toMatchObject({
      remoteType: "remote",
      employmentType: "internship",
      descriptionHtml: "",
      location: "Remote, US",
      applyUrl: "https://jobs.smartrecruiters.com/Visa/744000087654321",
    });
  });

  it("counts a board with one call", async () => {
    const url = "https://api.smartrecruiters.com/v1/companies/Visa/postings?limit=1&offset=0";
    const { http } = fakeHttp({ [url]: [200, { totalFound: 812, content: [] }] });
    expect(await smartrecruiters.count!(seed("smartrecruiters", "Visa"), http)).toBe(812);
  });

  it("pages until the total is reached", async () => {
    const item = (i: number) => ({ id: String(i), name: `Engineer ${i}` });
    const page = (offset: number, n: number) => ({
      totalFound: 150,
      content: Array.from({ length: n }, (_, i) => item(offset + i)),
    });
    const base = "https://api.smartrecruiters.com/v1/companies/Acme/postings";
    const { http } = fakeHttp({
      [`${base}?limit=100&offset=0`]: [200, page(0, 100)],
      [`${base}?limit=100&offset=100`]: [200, page(100, 50)],
    });
    expect(await smartrecruiters.fetch(seed("smartrecruiters", "Acme"), http)).toHaveLength(150);
  });
});

describe("workday", () => {
  const API = "https://nvidia.wd5.myworkdayjobs.com/wday/cxs/nvidia/NVIDIAExternalCareerSite";
  const FIRST = "/job/US-CA-Santa-Clara/Senior-GPU-Architect_JR2001234";
  const posting = (i: number) => ({
    title: `Engineer ${i}`,
    externalPath: i === 0 ? FIRST : `/job/US-TX-Austin/Engineer-${i}_JR${i}`,
    locationsText: i === 1 ? "3 Locations" : "US, TX, Austin",
    postedOn: "Posted 30+ Days Ago",
    bulletFields: [`JR${i}`],
  });

  it("parses tenant/pod/site slugs", () => {
    expect(parseWorkdaySlug("nvidia/wd5/NVIDIAExternalCareerSite")).toEqual({
      host: "nvidia.wd5.myworkdayjobs.com",
      tenant: "nvidia",
      site: "NVIDIAExternalCareerSite",
    });
    expect(() => parseWorkdaySlug("nvidia")).toThrow(/tenant\/wd5\/site/);
    expect(() => parseWorkdaySlug("nvidia/us/site")).toThrow();
  });

  it("pages the search with POST and reads each posting's detail", async () => {
    const offsets: number[] = [];
    const { http } = fakeHttp({
      [`${API}/jobs`]: (body) => {
        const { offset, limit } = body as { offset: number; limit: number };
        offsets.push(offset);
        expect(limit).toBe(20);
        // Workday only reports the total on the first page.
        const n = Math.max(0, Math.min(20, 21 - offset));
        return [
          200,
          {
            total: offset === 0 ? 21 : 0,
            jobPostings: Array.from({ length: n }, (_, i) => posting(offset + i)),
          },
        ];
      },
      [`${API}${FIRST}`]: [200, fixture("workday-detail")],
      [`${API}/job/US-TX-Austin/Engineer-2_JR2`]: [400, {}],
    });
    const company = seed("workday", "nvidia/wd5/NVIDIAExternalCareerSite");
    const raw = await workday.fetch(company, http);
    expect(offsets).toEqual([0, 20]);
    expect(raw).toHaveLength(21);
    const jobs = raw!.map((j) => workday.normalize(j, company));
    expect(jobs[0]).toMatchObject({
      externalId: FIRST,
      title: "Senior GPU Architect",
      location: "US, CA, Santa Clara; US, TX, Austin",
      remoteType: "hybrid",
      employmentType: "full_time",
      seniority: "senior",
      salary: { min: 184000, max: 356500, currency: "USD", period: "year", origin: "text" },
      applyUrl:
        "https://nvidia.wd5.myworkdayjobs.com/NVIDIAExternalCareerSite/job/US-CA-Santa-Clara/Senior-GPU-Architect_JR2001234",
    });
    expect(jobs[0]!.postedAt?.toISOString()).toBe("2026-12-05T00:00:00.000Z");
    // No detail: search fields only, and "3 Locations" is not a place.
    expect(jobs[1]).toMatchObject({ location: null, descriptionHtml: "", postedAt: null });
    expect(jobs[2]).toMatchObject({
      location: "US, TX, Austin",
      applyUrl:
        "https://nvidia.wd5.myworkdayjobs.com/NVIDIAExternalCareerSite/job/US-TX-Austin/Engineer-2_JR2",
    });
  });

  it("skips listed rows without a title instead of failing the board", async () => {
    const { http } = fakeHttp({
      [`${API}/jobs`]: [
        200,
        { total: 3, jobPostings: [posting(5), { externalPath: "/job/x" }, posting(6)] },
      ],
    });
    const raw = await workday.fetch(seed("workday", "nvidia/wd5/NVIDIAExternalCareerSite"), http);
    expect(raw).toHaveLength(2);
  });

  it("stops at the per-company cap", async () => {
    let calls = 0;
    const { http } = fakeHttp({
      [`${API}/jobs`]: (body) => {
        calls++;
        const { offset } = body as { offset: number };
        return [
          200,
          {
            total: 99_999,
            jobPostings: Array.from({ length: 20 }, (_, i) => posting(offset + i + 1)),
          },
        ];
      },
    });
    const raw = await workday.fetch(seed("workday", "nvidia/wd5/NVIDIAExternalCareerSite"), http);
    expect(raw).toHaveLength(WORKDAY_MAX_JOBS);
    expect(calls).toBe(WORKDAY_MAX_JOBS / 20);
  });

  it("returns null for a site that doesn't exist", async () => {
    const { http } = fakeHttp({});
    expect(await workday.fetch(seed("workday", "acme/wd1/External"), http)).toBeNull();
    expect(await workday.count!(seed("workday", "acme/wd1/External"), http)).toBeNull();
  });

  it("counts a board from the first search page", async () => {
    const { http, calls } = fakeHttp({
      [`${API}/jobs`]: () => [200, { total: 1234, jobPostings: [posting(0)] }],
    });
    expect(await workday.count!(seed("workday", "nvidia/wd5/NVIDIAExternalCareerSite"), http)).toBe(
      1234,
    );
    expect(calls).toHaveLength(1);
  });
});
