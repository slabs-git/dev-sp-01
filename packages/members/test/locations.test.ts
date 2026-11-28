import { describe, expect, it } from "vitest";
import { parseLocations, ProfileInput } from "../src/index.js";

describe("locations", () => {
  it("keeps a state or country with its city", () => {
    expect(parseLocations("Denver, CO")).toEqual(["Denver, CO"]);
    expect(parseLocations("Denver, CO, Remote")).toEqual(["Denver, CO", "Remote"]);
    expect(parseLocations("Austin, Texas, Toronto, Canada")).toEqual([
      "Austin, Texas",
      "Toronto, Canada",
    ]);
    expect(parseLocations("Chicago, IL, New York, NY")).toEqual(["Chicago, IL", "New York, NY"]);
    expect(parseLocations("London, UK")).toEqual(["London, UK"]);
  });

  it("still splits plain lists of places on commas", () => {
    expect(parseLocations("Denver, Boulder, Remote")).toEqual(["Denver", "Boulder", "Remote"]);
    expect(parseLocations(" , Denver,, ")).toEqual(["Denver"]);
  });

  it("treats semicolons and new lines as the only separators when present", () => {
    expect(parseLocations("Denver, CO; Remote (US)")).toEqual(["Denver, CO", "Remote (US)"]);
    expect(parseLocations("Portland, Maine, USA\nRemote")).toEqual([
      "Portland, Maine, USA",
      "Remote",
    ]);
  });

  it("is what profile saving uses", () => {
    expect(ProfileInput.parse({ locations: "Denver, CO, Remote" }).locations).toEqual([
      "Denver, CO",
      "Remote",
    ]);
    expect(ProfileInput.parse({ locations: ["Denver, CO"] }).locations).toEqual(["Denver, CO"]);
  });
});
