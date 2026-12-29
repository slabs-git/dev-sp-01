import type { Db } from "@samepath/db";
import { createMailer, newCandidatesEmail } from "@samepath/email";
import { notifyNewCandidates } from "@samepath/employers";
import {
  notifyInterviewsTomorrow,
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

/** The daily nudges: new matching jobs, saved jobs that closed, and tomorrow's interviews. */
export async function sendDailyNotifications(db: Db) {
  const push = pushSender();
  const matches = await notifyNewMatches(db, { push });
  const closed = await notifySavedJobsClosed(db, { push });
  const interviews = await notifyInterviewsTomorrow(db, { push });
  const pruned = await pruneNotifications(db);
  console.log(
    `notifications: ${String(matches)} match nudges, ${String(closed)} closed saved jobs, ${String(interviews)} interview reminders, ${String(pruned)} pruned`,
  );
  return { matches, closed, interviews, pruned };
}

/** The hiring side's daily nudge: new strong matches for each live role, by bell and by email. */
export async function sendCandidateAlerts(db: Db) {
  const { siteUrl } = alertConfig();
  const result = await notifyNewCandidates(db, { push: pushSender() });
  const mailer = createMailer();
  let emailed = 0;
  for (const d of result.digests) {
    try {
      await mailer.send({
        to: d.email,
        ...newCandidatesEmail({
          firstName: d.firstName,
          companyName: d.companyName,
          roles: d.roles.map((r) => ({
            title: r.title,
            count: r.count,
            url: `${siteUrl}/employers/jobs/${r.jobId}?company=${d.companyId}#candidates`,
          })),
          settingsUrl: `${siteUrl}/notifications#settings`,
        }),
      });
      emailed++;
    } catch (err) {
      console.error(`candidate alert to ${d.userId} failed:`, err);
    }
  }
  console.log(
    `candidate alerts: ${String(result.roles)} roles with new matches, ${String(result.notified)} notified, ${String(emailed)} emailed`,
  );
  return { ...result, emailed };
}
