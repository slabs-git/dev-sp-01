/**
 * Workforce maths for any countable work, not only contact center volume: claims, tickets, site
 * visits, story points. Required FTE = work hours / productive hours per FTE, where productive hours
 * are paid hours less shrinkage (PTO, training, meetings, ramp).
 */

export interface FteDrivers {
  /** Units of work in the period (calls, claims, visits, points). */
  volume: number;
  /** Hours of effort per unit. */
  hoursPerUnit: number;
  /** Share of paid time not available for the work, 0 to 0.9. */
  shrinkage: number;
  /** Paid hours per FTE in the period. */
  paidHours: number;
}

/** Rounds to two decimals, the precision FTE is stored at. */
export const roundFte = (n: number): number => Math.round(n * 100) / 100;

/** FTE needed to do the work. Zero when the inputs can't produce a sensible number. */
export function requiredFte(d: FteDrivers): number {
  const { volume, hoursPerUnit, shrinkage, paidHours } = d;
  if (![volume, hoursPerUnit, shrinkage, paidHours].every(Number.isFinite)) return 0;
  if (volume <= 0 || hoursPerUnit <= 0 || paidHours <= 0) return 0;
  const productive = paidHours * (1 - Math.min(Math.max(shrinkage, 0), 0.9));
  return roundFte((volume * hoursPerUnit) / productive);
}

/**
 * The gap between what the work needs and the team has. Positive means short-staffed. Needs are
 * proposed in whole people, so `toHire` rounds up anything above a small tolerance.
 */
export function staffingGap(
  required: number,
  headcount: number,
  tolerance = 0.25,
): { gap: number; toHire: number } {
  const gap = roundFte(required - headcount);
  return { gap, toHire: gap > tolerance ? Math.ceil(gap - tolerance) : 0 };
}

/** Starting values for each kind of work, which planners then adjust. */
export const WORK_TYPE_TEMPLATES = {
  contact_center: { driver: "contacts", hoursPerUnit: 0.12, shrinkage: 0.32, paidHours: 160 },
  back_office: { driver: "cases", hoursPerUnit: 0.5, shrinkage: 0.25, paidHours: 160 },
  field: { driver: "site visits", hoursPerUnit: 2.5, shrinkage: 0.3, paidHours: 160 },
  project: { driver: "story points", hoursPerUnit: 6, shrinkage: 0.35, paidHours: 160 },
  other: { driver: "units", hoursPerUnit: 1, shrinkage: 0.25, paidHours: 160 },
} as const satisfies Record<string, Omit<FteDrivers, "volume"> & { driver: string }>;

export type WorkType = keyof typeof WORK_TYPE_TEMPLATES;
export const WORK_TYPES = Object.keys(WORK_TYPE_TEMPLATES) as WorkType[];
export const WORK_TYPE_LABEL: Record<WorkType, string> = {
  contact_center: "Contact center",
  back_office: "Back office",
  field: "Field service",
  project: "Project work",
  other: "Other",
};
