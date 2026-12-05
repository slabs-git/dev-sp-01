import "server-only";
import { notify, type NotificationInput } from "@samepath/members";
import { pushSender } from "@samepath/ops";
import { db } from "./db";

/**
 * Tell someone something happened: stored for the bell, and pushed if they turned push on.
 * Never throws: a failed notification must not undo the action that caused it.
 */
export async function tell(input: NotificationInput): Promise<void> {
  try {
    await notify(db(), input, { push: pushSender() });
  } catch (err) {
    console.error("notification failed:", err);
  }
}
