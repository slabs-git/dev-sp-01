import { describe, expect, it } from "vitest";
import { NormalizedJob, Salary } from "./job.js";

describe("schemas", () => {
  it("rejects a salary whose max is below its min", () => {
    const r = Salary.safeParse({ min: 2, max: 1, currency: "USD", period: "year", origin: "text" });
    expect(r.success).toBe(false);
  });
  it("accepts a well-formed job", () => {
    const job = {
      externalId: "1",
      title: "Engineer",
      normalizedTitle: "engineer",
      descriptionHtml: "",
      location: null,
      remoteType: "remote",
      salary: null,
      seniority: "unknown",
      employmentType: "full_time",
      applyUrl: "https://example.com/apply",
      postedAt: null,
    };
    expect(NormalizedJob.parse(job)).toEqual(job);
  });
});
