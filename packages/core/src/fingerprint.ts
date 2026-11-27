import { createHash } from "node:crypto";
import { normalizeTitle } from "./text.js";

/**
 * Dedupe key from the data model: hash of company + normalized title + location.
 * The same role imported from two sources produces the same fingerprint.
 */
export function jobFingerprint(
  companyDomain: string,
  title: string,
  location: string | null,
): string {
  const parts = [
    companyDomain
      .trim()
      .toLowerCase()
      .replace(/^www\./, ""),
    normalizeTitle(title),
    (location ?? "").trim().toLowerCase().replace(/\s+/g, " "),
  ];
  return createHash("sha256").update(parts.join("\u0000")).digest("hex");
}
