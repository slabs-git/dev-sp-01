import type { Db } from "@samepath/db";
import { createMailer } from "@samepath/email";
import { runAlerts, type AlertRunFrequency } from "@samepath/members";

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
  const result = await runAlerts(db, frequency, { mailer: createMailer(), siteUrl, secret });
  console.log(
    `alerts ${frequency}: ${result.due} due, ${result.sent} sent, ${result.empty} with nothing new, ${result.failed} failed`,
  );
  return result;
}
