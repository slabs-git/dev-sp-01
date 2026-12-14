import "server-only";
import { getProfile, skillKey, skillsInText } from "@samepath/members";
import { jobTextsByIds } from "@samepath/search";
import { cache } from "react";
import { db } from "./db";
import { currentUserId } from "./session";

/**
 * How a listing lines up with the signed-in person's skills: the row's lead signal. `wanted` is
 * every skill the listing names (read from its text, so it's a guide, not a requirement list);
 * `has` is the ones on the person's profile, or null when there's no one signed in or their
 * profile has no skills yet.
 */
export interface Fit {
  wanted: string[];
  has: string[] | null;
}

/** The signed-in person's skill keys, once per request; null when signed out or none yet. */
export const mySkills = cache(async (): Promise<Set<string> | null> => {
  const userId = await currentUserId();
  if (!userId) return null;
  const keys = new Set(
    (await getProfile(db(), userId)).blocks.flatMap((b) => b.skills).map(skillKey),
  );
  return keys.size ? keys : null;
});

/** Fit for each listed job, keyed by id. One query for the texts, whatever the page size. */
export async function fitsFor(ids: string[]): Promise<Map<string, Fit>> {
  if (!ids.length) return new Map();
  const [texts, mine] = await Promise.all([jobTextsByIds(db(), ids), mySkills()]);
  const out = new Map<string, Fit>();
  for (const [id, text] of texts) {
    const wanted = skillsInText(text);
    // Skills you have first, so the row can name them.
    const has = mine ? wanted.filter((s) => mine.has(s)) : null;
    out.set(id, {
      wanted: has ? [...has, ...wanted.filter((s) => !mine?.has(s))] : wanted,
      has,
    });
  }
  return out;
}
