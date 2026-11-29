import { withDb } from "./helpers";

/**
 * Start every run from the demo dataset alone: drop companies (and their jobs) created by earlier
 * runs on e2e-* domains, and set every feed back to active.
 */
export default async function globalSetup() {
  await withDb(async (db) => {
    const { sql } = await import("drizzle-orm");
    await db.execute(
      sql`delete from jobs where company_id in (select id from companies where domain like 'e2e-%')`,
    );
    await db.execute(
      sql`delete from sources where company_id in (select id from companies where domain like 'e2e-%')`,
    );
    await db.execute(sql`delete from companies where domain like 'e2e-%'`);
    await db.execute(
      sql`update sources set status = 'active', error_count = 0 where status <> 'active'`,
    );
    // Test members from earlier runs (profiles, cards, photos, notifications all cascade), so
    // candidate lists and moderation queues start from the demo people alone.
    await db.execute(sql`delete from users where email like 'e2e-%@example.com'`);
    await db.execute(sql`delete from rate_limits`);
  });
}
