import { describe, expect, it } from "vitest";
import { detectEmploymentType, detectRemoteType, detectSeniority } from "./classify.js";

describe("detectRemoteType", () => {
  it.each([
    ["remote", null, "remote"],
    ["Hybrid", null, "hybrid"],
    ["onsite", null, "onsite"],
    ["On-site", null, "onsite"],
    ["unspecified", "Remote (US)", "remote"],
    [null, "New York, NY (Hybrid)", "hybrid"],
    [null, "Berlin", "unknown"],
    [undefined, undefined, "unknown"],
  ] as const)("%s / %s -> %s", (workplace, location, expected) => {
    expect(detectRemoteType(workplace, location)).toBe(expected);
  });
});

describe("detectSeniority", () => {
  it.each([
    ["Software Engineering Intern", "intern"],
    ["VP of Engineering", "executive"],
    ["Head of Data", "executive"],
    ["Director, Product", "director"],
    ["Principal Engineer", "principal"],
    ["Staff Data Scientist", "staff"],
    ["Senior Engineering Manager", "manager"],
    ["Sr. Backend Engineer", "senior"],
    ["Software Engineer III", "senior"],
    ["Junior Designer", "entry"],
    ["Software Engineer I", "entry"],
    ["Software Engineer II", "mid"],
    ["Product Designer", "unknown"],
  ] as const)("%s -> %s", (title, expected) => {
    expect(detectSeniority(title)).toBe(expected);
  });
});

describe("detectEmploymentType", () => {
  it.each([
    ["FullTime", "full_time"],
    ["Full-time", "full_time"],
    ["Permanent", "full_time"],
    ["Regular", "full_time"],
    ["Part Time", "part_time"],
    ["Contract", "contract"],
    ["Freelance", "contract"],
    ["Intern", "internship"],
    ["Temporary", "temporary"],
    ["Seasonal", "unknown"],
    [null, "unknown"],
  ] as const)("%s -> %s", (raw, expected) => {
    expect(detectEmploymentType(raw)).toBe(expected);
  });
});
