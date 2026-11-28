/**
 * Generates src/tokens.css from tokens.json (a copy of the sourceWFM design system's tokens).
 * Linen is the default theme; Night garden applies under prefers-color-scheme: dark unless the
 * page forces a theme with <html data-theme="light|dark">.
 */
import { readFileSync, writeFileSync } from "node:fs";

interface ColorToken {
  name: string;
  value: string | Record<string, string>;
}
interface FlatToken {
  name: string;
  value: string;
}
export interface Tokens {
  color: { themes: { id: string }[]; tokens: ColorToken[] };
  spacing: { tokens: FlatToken[] };
  radius: { tokens: FlatToken[] };
  shadow: { tokens: FlatToken[] };
}

export function readTokens(): Tokens {
  return JSON.parse(readFileSync(new URL("../tokens.json", import.meta.url), "utf8")) as Tokens;
}

export function renderTokensCss(tokens: Tokens): string {
  const [light = "light", dark = "dark"] = tokens.color.themes.map((t) => t.id);
  // A token with no value for a theme inherits the first theme's, as the design system specifies.
  const colorVars = (theme: string) =>
    tokens.color.tokens.map((t) => {
      const value =
        typeof t.value === "string" ? t.value : (t.value[theme] ?? t.value[light] ?? "");
      return `  --${t.name}: ${value};`;
    });
  const flat = [...tokens.spacing.tokens, ...tokens.radius.tokens, ...tokens.shadow.tokens].map(
    (t) => `  --${t.name}: ${t.value};`,
  );
  return [
    "/* sourceWFM tokens — generated from tokens.json by scripts/build-tokens.ts. Do not edit. */",
    ":root {",
    "  color-scheme: light;",
    ...colorVars(light),
    ...flat,
    "}",
    "@media (prefers-color-scheme: dark) {",
    '  :root:not([data-theme="light"]) {',
    "    color-scheme: dark;",
    ...colorVars(dark).map((l) => `  ${l}`),
    "  }",
    "}",
    ':root[data-theme="dark"] {',
    "  color-scheme: dark;",
    ...colorVars(dark),
    "}",
    "",
  ].join("\n");
}

if (import.meta.url === `file://${process.argv[1] ?? ""}`) {
  writeFileSync(new URL("../src/tokens.css", import.meta.url), renderTokensCss(readTokens()));
  console.log("wrote src/tokens.css");
}
