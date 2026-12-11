/**
 * The supply side next to the demand side: how many open-to-work Samepath profiles match a need's
 * skills and place. Counts only, never people, and nothing under a minimum, so no seeker can be
 * singled out from a planning screen.
 */
import { parseTalentFilters, searchTalent } from "@samepath/employers";
import type { Db } from "@samepath/db";

/** Counts below this show as "fewer than". */
export const MIN_SUPPLY = 10;

export interface Supply {
  /** Null when fewer than MIN_SUPPLY match. */
  count: number | null;
  skills: string[];
  place: string;
}

export async function supplyFor(
  db: Db,
  companyId: string,
  need: { skills: string[]; location: string | null; remoteType: string },
): Promise<Supply> {
  const q = new URLSearchParams();
  q.set("skills", need.skills.join(","));
  const place =
    need.remoteType === "remote" ? "remote" : ((need.location ?? "").split(",")[0] ?? "");
  if (place.trim()) q.set("place", place.trim());
  const filters = parseTalentFilters(q);
  const { total } = await searchTalent(db, companyId, filters, { limit: 0 });
  return {
    count: total >= MIN_SUPPLY ? total : null,
    skills: filters.skills,
    place: filters.place,
  };
}
