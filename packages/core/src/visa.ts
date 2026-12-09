import type { VisaSponsorship } from "./job.js";

/**
 * Whether a listing says it sponsors work visas, from its plain-text description.
 *
 * "yes" and "no" are only returned when a sentence says so outright; everything else is
 * "unknown", which is most listings. The word "sponsor" alone isn't enough (marketing roles
 * manage event sponsors, executives "sponsor" projects), so a sentence also has to be about
 * immigration or the right to work. When a listing says both ("we do sponsor visas... but can't
 * for every role"), the outright "yes" wins, since the hedge is about some candidates, not the job.
 */
export function detectVisaSponsorship(text: string | null | undefined): VisaSponsorship {
  if (!text) return "unknown";
  let yes = false;
  let no = false;
  for (const sentence of sentences(text)) {
    if (!SPONSOR.test(sentence) && !LABEL.test(sentence)) continue;
    const verdict = classifySentence(sentence);
    if (verdict === "yes") yes = true;
    else if (verdict === "no") no = true;
  }
  if (yes) return "yes";
  if (no) return "no";
  return "unknown";
}

const SPONSOR = /\bsponsor/;

/** A form-style line: "Visa sponsorship: Yes" / "Visa sponsorship available: No". */
const LABEL = /\b(?:visa|h-?1b|immigration)\s+sponsorship(?:\s+available)?\s*[:?-]\s*(yes|no)\b/;

/** Words that make "sponsor" about immigration rather than events or projects. */
const CONTEXT =
  /\bvisas?\b|\bh-?1-?b\b|\bimmigration\b|\bwork (?:permits?|authori[sz]ation|eligibility)\b|\bemployment (?:authori[sz]ation|eligibility)\b|\bauthori[sz]ed to work\b|\bright to work\b|\bgreen cards?\b|\bnow or in the future\b|\bcurrent or future\b|\bopt\b|\bo-1\b|\btn\b/;

const NEGATIVE = [
  // "we are unable to sponsor", "we do not offer visa sponsorship", "won't be able to sponsor"
  /\b(?:not|unable|cannot|can't|can ?not|won't|don't|doesn't|isn't|aren't|never)\b(?:\s+\S+){0,6}?\s+(?:sponsor|sponsorship)/,
  // "no visa sponsorship", "no sponsorship is available"
  /\bno\s+(?:\S+\s+){0,2}sponsorship\b/,
  // "without (the need for) (current or future) visa sponsorship"
  /\bwithout\b(?:\s+\S+){0,8}?\s+sponsorship\b/,
  // "sponsorship is not available / not offered / not provided"
  /\bsponsorship\s+(?:is|will be)\s+not\b/,
  // "not eligible for sponsorship", "ineligible for visa sponsorship"
  /\b(?:not eligible|ineligible)\s+for\s+(?:\S+\s+){0,2}sponsorship\b/,
];

/** A negative that is only about some people or roles ("can't sponsor every candidate"). */
const PARTIAL =
  /\b(?:every|all)\s+(?:role|roles|position|positions|candidate|candidates|case|cases|country|countries|location|locations)\b|\bin all cases\b|\bsome (?:roles|positions|countries)\b/;

const POSITIVE = [
  // "we sponsor visas", "we do sponsor", "we will sponsor", "we can sponsor", "happy to sponsor"
  /\bwe\s+(?:do\s+|will\s+|can\s+|are\s+able\s+to\s+|are\s+happy\s+to\s+|are\s+open\s+to\s+|also\s+|currently\s+|may\s+|would\s+)*sponsor/,
  /\b(?:able|happy|willing|open)\s+to\s+(?:\S+\s+){0,2}sponsor/,
  // "visa sponsorship is available", "sponsorship available", "sponsorship may be available"
  /\bsponsorship\s+(?:is\s+|may\s+be\s+|will\s+be\s+|can\s+be\s+)?(?:available|offered|provided|possible)\b/,
  // "we offer / provide / support visa sponsorship", "offers H-1B sponsorship"
  /\b(?:offer|offers|offering|provide|provides|providing|support|supports|supporting|including|includes)\s+(?:\S+\s+){0,3}sponsorship\b/,
  // "visa sponsorship provided", "visa sponsorship and relocation"
  /\b(?:visa|h-?1b|immigration)\s+sponsorship\s+(?:and|&)\s+relocation\b/,
  /\brelocation\s+(?:and|&)\s+(?:visa|immigration)\s+(?:sponsorship|support)\b/,
  // "we welcome / will consider candidates who require visa sponsorship"
  /\b(?:welcome|consider|considering)\b.*\b(?:require|requires|need|needs)\s+(?:\S+\s+){0,2}sponsorship\b/,
];

function classifySentence(s: string): VisaSponsorship {
  const label = LABEL.exec(s);
  if (label) return label[1] === "yes" ? "yes" : "no";
  if (!CONTEXT.test(s)) return "unknown";
  if (NEGATIVE.some((re) => re.test(s))) return PARTIAL.test(s) ? "unknown" : "no";
  // "require sponsorship" with no negation is about the candidate ("if you require sponsorship,
  // tell us"); it doesn't say either way.
  if (POSITIVE.some((re) => re.test(s))) return "yes";
  return "unknown";
}

/** Lowercased sentences; line breaks end a sentence too, since descriptions are bullet lists. */
function sentences(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .split(/(?<=[.!?;])\s+|\n+|•/)
    .map((s) => s.replace(/\s+/g, " ").trim())
    .filter(Boolean);
}
