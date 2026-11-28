import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { readTokens, renderTokensCss } from "../scripts/build-tokens.js";

const tokens = readTokens();
const color = (name: string, theme: "light" | "dark") => {
  const t = tokens.color.tokens.find((x) => x.name === name);
  if (!t) throw new Error(`no token ${name}`);
  return typeof t.value === "string" ? t.value : (t.value[theme] ?? t.value.light ?? "");
};

function luminance(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  const channels = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * channels[0]! + 0.7152 * channels[1]! + 0.0722 * channels[2]!;
}
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
};

// Every text pairing samepath uses, from the design system's usage notes.
const TEXT_PAIRS: [fg: string, bg: string][] = [
  ["ink", "surface"],
  ["ink", "surface-raised"],
  ["ink", "surface-sunk"],
  ["ink-muted", "surface"],
  ["ink-muted", "surface-raised"],
  ["fern", "surface"],
  ["fern", "surface-raised"],
  ["fern", "fern-soft"],
  ["on-fern", "fern"],
  ["on-terracotta", "terracotta"],
  // terracotta on terracotta-soft is 4.45:1 in Linen, so samepath never sets text in that pair (see styles.css).
  ["ink", "terracotta-soft"],
  ["terracotta", "surface-raised"],
  ["ochre-ink", "ochre-soft"],
  ["ochre-ink", "surface"],
  ["berry", "berry-soft"],
  ["berry", "surface-raised"],
  ["ink", "fern-soft"],
  ["ink", "sage-soft"],
  ["surface", "bark"],
];

describe.each(["light", "dark"] as const)("%s theme", (theme) => {
  it.each(TEXT_PAIRS)("%s on %s meets 4.5:1", (fg, bg) => {
    expect(contrast(color(fg, theme), color(bg, theme))).toBeGreaterThanOrEqual(4.5);
  });
  it("control borders meet 3:1", () => {
    expect(
      contrast(color("line-strong", theme), color("surface-raised", theme)),
    ).toBeGreaterThanOrEqual(3);
  });
});

describe("tokens.css", () => {
  it("is up to date with tokens.json (run `pnpm --filter @samepath/ui tokens`)", () => {
    const css = readFileSync(new URL("../src/tokens.css", import.meta.url), "utf8");
    expect(css).toBe(renderTokensCss(readTokens()));
  });
  it("defines both themes and the system-preference fallback", () => {
    const css = renderTokensCss(readTokens());
    expect(css).toContain("--surface: #F6F1E7;");
    expect(css).toContain("--surface: #1C1A16;");
    expect(css).toContain(':root[data-theme="dark"]');
    expect(css).toContain("prefers-color-scheme: dark");
  });
});
