import { describe, expect, it } from "vitest";
import { requiredFte, roundFte, staffingGap, WORK_TYPE_TEMPLATES, WORK_TYPES } from "./fte.js";

describe("requiredFte", () => {
  it("turns any work volume into FTE after shrinkage", () => {
    // 2,000 claims at 30 minutes, 160 paid hours, 25% shrinkage: 1,000 h / 120 h = 8.33
    expect(requiredFte({ volume: 2000, hoursPerUnit: 0.5, shrinkage: 0.25, paidHours: 160 })).toBe(
      8.33,
    );
  });

  it("works for project hours the same way", () => {
    expect(requiredFte({ volume: 120, hoursPerUnit: 6, shrinkage: 0.35, paidHours: 160 })).toBe(
      6.92,
    );
  });

  it("returns zero for empty or nonsense inputs", () => {
    expect(requiredFte({ volume: 0, hoursPerUnit: 1, shrinkage: 0.2, paidHours: 160 })).toBe(0);
    expect(requiredFte({ volume: 10, hoursPerUnit: -1, shrinkage: 0.2, paidHours: 160 })).toBe(0);
    expect(requiredFte({ volume: 10, hoursPerUnit: 1, shrinkage: 0.2, paidHours: 0 })).toBe(0);
    expect(requiredFte({ volume: NaN, hoursPerUnit: 1, shrinkage: 0.2, paidHours: 160 })).toBe(0);
  });

  it("caps shrinkage at 90% and floors it at zero", () => {
    expect(requiredFte({ volume: 16, hoursPerUnit: 1, shrinkage: 2, paidHours: 160 })).toBe(1);
    expect(requiredFte({ volume: 160, hoursPerUnit: 1, shrinkage: -1, paidHours: 160 })).toBe(1);
  });
});

describe("staffingGap", () => {
  it("rounds a real shortfall up to whole hires", () => {
    expect(staffingGap(8.33, 6)).toEqual({ gap: 2.33, toHire: 3 });
  });

  it("ignores a gap within tolerance and surpluses", () => {
    expect(staffingGap(6.2, 6)).toEqual({ gap: 0.2, toHire: 0 });
    expect(staffingGap(4, 6)).toEqual({ gap: -2, toHire: 0 });
  });
});

describe("templates", () => {
  it("has a template for every work type", () => {
    expect(WORK_TYPES).toHaveLength(5);
    for (const t of WORK_TYPES) expect(WORK_TYPE_TEMPLATES[t].paidHours).toBeGreaterThan(0);
    expect(roundFte(1.005)).toBe(1);
  });
});
