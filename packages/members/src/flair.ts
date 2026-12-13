/**
 * Flair: short tags a person pins to their card to say how they work or where they are on their path.
 * The list is fixed (no free text), so a public card can't carry contact details, slurs or claims we
 * can't stand behind, and every tag reads well to an employer. Nothing here is about identity,
 * health or family: those stay the person's own to share elsewhere.
 */
export const FLAIR = [
  { id: "open-to-work", label: "Open to work", mark: "●" },
  { id: "career-changer", label: "Career changer", mark: "↗" },
  { id: "returning", label: "Returning to work", mark: "↺" },
  { id: "first-role", label: "Looking for a first role", mark: "✦" },
  { id: "self-taught", label: "Self-taught", mark: "§" },
  { id: "lifelong-learner", label: "Always learning", mark: "∞" },
  { id: "builder", label: "Builds side projects", mark: "▲" },
  { id: "open-source", label: "Open source contributor", mark: "{}" },
  { id: "mentor", label: "Happy to mentor", mark: "♥" },
  { id: "community", label: "Community builder", mark: "◎" },
  { id: "remote-pro", label: "Remote veteran", mark: "⌂" },
  { id: "multilingual", label: "Multilingual", mark: "Aa" },
  { id: "writer", label: "Clear writer", mark: "¶" },
  { id: "ai-native", label: "Works with AI daily", mark: "◇" },
] as const;

export type FlairId = (typeof FLAIR)[number]["id"];
export const FLAIR_IDS = FLAIR.map((f) => f.id) as unknown as readonly [FlairId, ...FlairId[]];
export const MAX_FLAIR = 3;

const BY_ID = new Map<string, (typeof FLAIR)[number]>(FLAIR.map((f) => [f.id, f]));

export const flairInfo = (id: string) => BY_ID.get(id) ?? null;

/** Known ids only, first three, no repeats, in the order given. Unknown ids are dropped quietly. */
export function cleanFlair(ids: readonly string[]): FlairId[] {
  const out: FlairId[] = [];
  for (const id of ids) {
    if (out.length >= MAX_FLAIR) break;
    if (BY_ID.has(id) && !out.includes(id as FlairId)) out.push(id as FlairId);
  }
  return out;
}
