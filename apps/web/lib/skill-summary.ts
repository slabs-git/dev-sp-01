import type { Fit } from "./fit";

export interface SkillCount {
  /** Comparable skill key (see `skillKey`). */
  key: string;
  /** Listings among the set that name it. */
  jobs: number;
  /** On the signed-in person's profile. */
  mine: boolean;
}

/**
 * The skills a set of listings names most, from their fits: what a page of results, a company or
 * a role family is really asking for. Ties go to skills you have, then alphabetical.
 */
export function topSkills(fits: Iterable<Fit>, limit = 8): SkillCount[] {
  const counts = new Map<string, SkillCount>();
  for (const fit of fits) {
    const mine = new Set(fit.has ?? []);
    for (const key of fit.wanted) {
      const c = counts.get(key) ?? { key, jobs: 0, mine: mine.has(key) };
      c.jobs += 1;
      counts.set(key, c);
    }
  }
  return [...counts.values()]
    .sort(
      (a, b) => b.jobs - a.jobs || Number(b.mine) - Number(a.mine) || a.key.localeCompare(b.key),
    )
    .slice(0, limit);
}
