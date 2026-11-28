import type { Db } from "@samepath/db";
import { createMailer } from "@samepath/email";
import {
  notifyNewMatches,
  notifySavedJobsClosed,
  pruneNotifications,
  runAlerts,
  type AlertRunFrequency,
} from "@samepath/members";
import { pushSender } from "@samepath/ops";

/** Alert settings from the environment, shared with the web app's unsubscribe handler. */
export function alertConfig() {
  const secret = process.env.ALERTS_SECRET ?? process.env.AUTH_SECRET;
  if (!secret)
    throw new Error("ALERTS_SECRET or AUTH_SECRET must be set to sign unsubscribe links");
  const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000").replace(/\/$/, "");
  return { secret, siteUrl };
}

export async function sendAlerts(db: Db, frequency: AlertRunFrequency) {
  const { secret, siteUrl } = alertConfig();
  const result = await runAlerts(db, frequency, {
    mailer: createMailer(),
    siteUrl,
    secret,
    push: pushSender(),
  });
  console.log(
    `alerts ${frequency}: ${result.due} due, ${result.sent} sent, ${result.empty} with nothing new, ${result.failed} failed`,
  );
  return result;
}

/** The daily nudges: new jobs that match people's skills, and saved jobs that closed. */
export async function sendDailyNotifications(db: Db) {
  const push = pushSender();
  const matches = await notifyNewMatches(db, { push });
  const closed = await notifySavedJobsClosed(db, { push });
  const pruned = await pruneNotifications(db);
  console.log(
    `notifications: ${String(matches)} match nudges, ${String(closed)} closed saved jobs, ${String(pruned)} pruned`,
  );
  return { matches, closed, pruned };
}
