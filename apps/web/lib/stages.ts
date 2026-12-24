import "server-only";
import { applicationStages, type ApplicationStage } from "@samepath/members";
import { db } from "./db";
import { currentUserId } from "./session";

/**
 * The signed-in person's tracker stage for each of these jobs, for the "Applied" badge on job
 * cards. Empty when signed out, so lists render the same for everyone else.
 */
export async function stagesFor(jobIds: string[]): Promise<Map<string, ApplicationStage>> {
  const userId = await currentUserId();
  if (!userId || !jobIds.length) return new Map();
  return applicationStages(db(), userId, jobIds);
}
