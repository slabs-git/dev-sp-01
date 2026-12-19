import "server-only";
import { getProfile, proofAtLeast, skillProof, skillsInText } from "@samepath/members";
import type { ProofLevel } from "@samepath/members";
import { jobTextsByIds } from "@samepath/search";
import { cache } from "react";
import { db } from "./db";
import { currentUserId } from "./session";

/**
 * How a listing lines up with the signed-in person's skills: the row's lead signal. `wanted` is
 * every skill the listing names (read from its text, so it's a guide, not a requirement list);
 * `has` is the ones on the person's profile, or null when there's no one signed in or their
 * profile has no skills yet. `proven` is the part of `has` that a milestone shows (an outcome) or
 * backs (a link, a work email, a vouch); see proof.ts in members.
 */
export interface Fit {
  wanted: string[];
  has: string[] | null;
  proven: string[] | null;
}

/** The signed-in person's skills with how well each is proven, once per request; null when signed out or none yet. */
export const mySkills = cache(async (): Promise<Map<string, ProofLevel> | null> => {
  const userId = await currentUserId();
  if (!userId) return null;
  const proof = skillProof(await getProfile(db(), userId));
  if (!proof.size) return null;
  return new Map([...proof].map(([key, p]) => [key, p.level]));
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
      proven: has ? has.filter((s) => proofAtLeast(mine?.get(s), "shown")) : null,
    });
  }
  return out;
}
