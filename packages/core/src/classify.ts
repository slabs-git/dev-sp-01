import type { EmploymentType, RemoteType, Seniority } from "./job.js";

/** Remote/hybrid/onsite from a feed's own workplace field, falling back to the location text. */
export function detectRemoteType(
  workplace: string | null | undefined,
  location?: string | null,
): RemoteType {
  const w = (workplace ?? "").toLowerCase().replace(/[\s_-]+/g, "");
  if (w === "remote") return "remote";
  if (w === "hybrid") return "hybrid";
  if (w === "onsite" || w === "inoffice" || w === "office") return "onsite";
  const loc = (location ?? "").toLowerCase();
  if (/\bhybrid\b/.test(loc)) return "hybrid";
  if (/\bremote\b|\banywhere\b|\bwork from home\b/.test(loc)) return "remote";
  return "unknown";
}

const SENIORITY_RULES: [RegExp, Seniority][] = [
  [/\bintern(ship)?\b|\bco-?op\b/, "intern"],
  [/\b(chief|cto|ceo|cfo|coo|cpo|vp|vice president|head of)\b/, "executive"],
  [/\bdirector\b/, "director"],
  [/\bprincipal\b|\bdistinguished\b|\bfellow\b/, "principal"],
  [/\bstaff\b/, "staff"],
  [/\bmanager\b|\blead\b/, "manager"],
  [/\bsenior\b|\bsr\b|\biii\b|\biv\b/, "senior"],
  [/\b(junior|jr|entry|graduate|new grad|associate)\b|\bi\b/, "entry"],
  [/\bii\b|\bmid\b/, "mid"],
];

/** Seniority from the title. Order matters: "Senior Engineering Manager" is a manager. */
export function detectSeniority(title: string): Seniority {
  const t = title.toLowerCase();
  for (const [re, level] of SENIORITY_RULES) if (re.test(t)) return level;
  return "unknown";
}

/** Employment type from the many spellings feeds use ("FullTime", "Full-time", "Permanent"...). */
export function detectEmploymentType(raw: string | null | undefined): EmploymentType {
  const v = (raw ?? "").toLowerCase().replace(/[\s_-]+/g, "");
  if (!v) return "unknown";
  if (v.includes("intern")) return "internship";
  if (v.includes("parttime")) return "part_time";
  if (v.includes("contract") || v.includes("freelance")) return "contract";
  if (v.includes("temp")) return "temporary";
  if (v.includes("fulltime") || v.includes("permanent") || v.includes("regular"))
    return "full_time";
  return "unknown";
}
