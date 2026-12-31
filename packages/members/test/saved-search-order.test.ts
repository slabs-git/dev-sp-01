import { describe, expect, it } from "vitest";
import { byMostNew } from "../src/index.js";

describe("byMostNew", () => {
  it("puts the most new jobs first, then the most open jobs, then the saved order", () => {
    expect(
      byMostNew([
        { total: 40, fresh: 2 },
        { total: 10, fresh: 5 },
        { total: 90, fresh: 2 },
        { total: 5, fresh: null },
        { total: 5, fresh: 0 },
      ]),
    ).toEqual([1, 2, 0, 3, 4]);
  });

  it("is empty for no searches", () => {
    expect(byMostNew([])).toEqual([]);
  });
});
