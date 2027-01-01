import { describe, expect, it } from "vitest";
import { MAX_COMPARE, parseCompareIds } from "../src/index.js";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

describe("parseCompareIds", () => {
  it("keeps valid ids in order, without repeats, up to the limit", () => {
    expect(parseCompareIds([id(1), "nope", id(2), id(1).toUpperCase(), id(3), id(4)])).toEqual([
      id(1),
      id(2),
      id(3),
    ]);
    expect(MAX_COMPARE).toBe(3);
  });

  it("reads one id, a comma list, or nothing", () => {
    expect(parseCompareIds(id(5))).toEqual([id(5)]);
    expect(parseCompareIds(`${id(6)}, ${id(7)}`)).toEqual([id(6), id(7)]);
    expect(parseCompareIds(undefined)).toEqual([]);
  });
});
