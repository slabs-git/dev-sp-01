import type { ApplicationStage } from "@samepath/members";
import type { BadgeTone } from "@samepath/ui";

/** Badge colour for each application stage: the same on Saved > Applications and result cards. */
export const STAGE_TONE: Record<ApplicationStage, BadgeTone> = {
  applied: "neutral",
  interviewing: "ochre",
  offer: "fern",
  hired: "fern",
  rejected: "berry",
  withdrawn: "neutral",
};
