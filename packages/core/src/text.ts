const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  ndash: "–",
  mdash: "—",
};

/** Decode the HTML entities feeds commonly use (Greenhouse double-encodes its content). */
export function decodeEntities(input: string): string {
  return input.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, code: string) => {
    if (code.startsWith("#x") || code.startsWith("#X")) {
      return String.fromCodePoint(parseInt(code.slice(2), 16));
    }
    if (code.startsWith("#")) return String.fromCodePoint(parseInt(code.slice(1), 10));
    return ENTITIES[code.toLowerCase()] ?? match;
  });
}

/** Plain text from HTML, for analysis only (never for rendering). */
export function htmlToText(html: string): string {
  return decodeEntities(
    html
      .replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, " ")
      .replace(/<br\s*\/?>|<\/(p|div|li|h[1-6])>/gi, "\n")
      .replace(/<[^>]+>/g, " "),
  )
    .replace(/[^\S\n]+/g, " ") // any whitespace but newlines, including non-breaking spaces
    .replace(/\s*\n\s*/g, "\n")
    .trim();
}

/** Lower-cased, punctuation-light title used for dedupe fingerprints and search. */
export function normalizeTitle(title: string): string {
  return title
    .normalize("NFKD")
    .replace(/(?<=\p{Script=Latin})\p{M}+/gu, "") // drop accents on Latin letters ("é" -> "e")
    .normalize("NFC") // recompose other scripts (Japanese voicing marks etc.)
    .toLowerCase()
    .replace(/\bsr\.?\b/g, "senior")
    .replace(/\bjr\.?\b/g, "junior")
    .replace(/\bswe\b/g, "software engineer")
    .replace(/[^\p{L}\p{M}\p{N}+#]+/gu, " ")
    .trim()
    .replace(/\s+/g, " ");
}
