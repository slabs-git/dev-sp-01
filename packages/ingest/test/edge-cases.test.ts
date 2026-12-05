import { describe, expect, it } from "vitest";
import { AshbyJob } from "../src/adapters/ashby.js";
import { GreenhouseJob } from "../src/adapters/greenhouse.js";
import { LeverJob } from "../src/adapters/lever.js";
import { ashby, greenhouse, lever } from "../src/index.js";
import { seed } from "./helpers.js";

describe("sparse records normalize without inventing data", () => {
  it("greenhouse: no location, no pay, updated_at fallback, text salary, hourly range", () => {
    const c = seed("greenhouse", "x");
    const bare = GreenhouseJob.parse({
      id: 1,
      title: "Staff Engineer",
      absolute_url: "https://x.com/1",
      updated_at: "2026-01-02T00:00:00Z",
    });
    expect(greenhouse.normalize(bare, c)).toMatchObject({
      location: null,
      remoteType: "unknown",
      salary: null,
      seniority: "staff",
      employmentType: "unknown",
      postedAt: new Date("2026-01-02T00:00:00Z"),
    });
    const noDates = GreenhouseJob.parse({
      id: 2,
      title: "Engineer",
      absolute_url: "https://x.com/2",
      content: "&lt;p&gt;Range: $150,000 - $180,000&lt;/p&gt;",
    });
    expect(greenhouse.normalize(noDates, c)).toMatchObject({
      postedAt: null,
      salary: { min: 150000, origin: "text" },
    });
    const hourly = GreenhouseJob.parse({
      id: 3,
      title: "Support Rep",
      absolute_url: "https://x.com/3",
      metadata: [
        { name: "Employment Type", value: "Part-time" },
        { name: "Workplace Type", value: 7 },
      ],
      pay_input_ranges: [
        { min_cents: 2000_00, max_cents: 1000_00, currency_type: "EUR" },
        { min_cents: 25_00, max_cents: 30_00, currency_type: "USD", title: "Hourly range" },
      ],
    });
    expect(greenhouse.normalize(hourly, c)).toMatchObject({
      employmentType: "part_time",
      remoteType: "unknown",
      salary: { min: 25, max: 30, period: "hour", currency: "USD" },
    });
    const badRange = GreenhouseJob.parse({
      id: 4,
      title: "X",
      absolute_url: "https://x.com/4",
      pay_input_ranges: [{ min_cents: 0, max_cents: 0, currency_type: "USD" }],
    });
    expect(greenhouse.normalize(badRange, c).salary).toBeNull();
  });

  it("lever: no categories, no createdAt, hosted URL as apply URL", () => {
    const c = seed("lever", "x");
    const bare = LeverJob.parse({
      id: "a",
      text: "Designer",
      hostedUrl: "https://jobs.lever.co/x/a",
      lists: [{ text: "You", content: "<li>Care</li>" }],
    });
    const job = lever.normalize(bare, c);
    expect(job).toMatchObject({
      location: null,
      postedAt: null,
      applyUrl: "https://jobs.lever.co/x/a",
      salary: null,
      remoteType: "unknown",
    });
    expect(job.descriptionHtml).toContain("<h3>You</h3>");
    const single = LeverJob.parse({
      id: "b",
      text: "Designer",
      hostedUrl: "https://x.co/b",
      categories: { location: "Remote - US" },
      salaryRange: { min: 0, max: 0, currency: "usd" },
    });
    expect(lever.normalize(single, c)).toMatchObject({
      location: "Remote - US",
      remoteType: "remote",
      salary: null,
    });
  });

  it("ashby: isRemote fallback, missing compensation, jobUrl as apply URL", () => {
    const c = seed("ashby", "x");
    const bare = AshbyJob.parse({
      id: "a",
      title: "Data Analyst",
      jobUrl: "https://jobs.ashbyhq.com/x/a",
      isRemote: true,
    });
    expect(ashby.normalize(bare, c)).toMatchObject({
      remoteType: "remote",
      location: null,
      postedAt: null,
      salary: null,
      applyUrl: "https://jobs.ashbyhq.com/x/a",
    });
    const textPay = AshbyJob.parse({
      id: "b",
      title: "Analyst",
      jobUrl: "https://x.co/b",
      descriptionPlain: "Salary: $90,000 - $110,000",
      compensation: { summaryComponents: [{ compensationType: "Salary", minValue: null }] },
    });
    expect(ashby.normalize(textPay, c).salary).toMatchObject({ min: 90000, origin: "text" });
  });
});

describe("placeholder pay", () => {
  it("ignores Greenhouse's $0.01 placeholder and falls back to the description", () => {
    const job = GreenhouseJob.parse({
      id: 9,
      title: "Engineer",
      absolute_url: "https://x.com/9",
      content: "&lt;p&gt;The U.S. range is $140,000—$180,000 USD&lt;/p&gt;",
      pay_input_ranges: [{ min_cents: 1, max_cents: 1, currency_type: "USD" }],
    });
    expect(greenhouse.normalize(job, seed("greenhouse", "x")).salary).toMatchObject({
      min: 140000,
      max: 180000,
      origin: "text",
    });
  });
});
