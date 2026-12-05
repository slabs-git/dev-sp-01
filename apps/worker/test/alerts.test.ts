import { afterEach, describe, expect, it } from "vitest";
import { alertConfig } from "../src/alerts.js";

describe("alertConfig", () => {
  const saved = { ...process.env };
  afterEach(() => {
    process.env = { ...saved };
  });

  it("prefers ALERTS_SECRET, falls back to AUTH_SECRET, and trims the site URL", () => {
    process.env.ALERTS_SECRET = "a";
    process.env.AUTH_SECRET = "b";
    process.env.NEXT_PUBLIC_SITE_URL = "https://samepath.io/";
    expect(alertConfig()).toEqual({ secret: "a", siteUrl: "https://samepath.io" });
    delete process.env.ALERTS_SECRET;
    delete process.env.NEXT_PUBLIC_SITE_URL;
    expect(alertConfig()).toEqual({ secret: "b", siteUrl: "http://localhost:3000" });
  });

  it("refuses to run without a signing secret", () => {
    delete process.env.ALERTS_SECRET;
    delete process.env.AUTH_SECRET;
    expect(() => alertConfig()).toThrow("ALERTS_SECRET or AUTH_SECRET");
  });
});
