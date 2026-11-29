import { withDb } from "./helpers";

/**
 * Start every run from the demo dataset alone: drop companies (and their jobs) created by earlier
 * runs on e2e-* domains, and set every feed back to active.
 */
export default async function globalSetup() {
  await withDb(async (db) => {
    const { sql } = await import("drizzle-orm");
    // This suite creates and deletes rows freely. Refuse to run against a database that holds
    // real ingested jobs (anything not on a demo .example domain): that's a development or
    // production database, not a test one.
    const [real] = await db.execute<{ n: number }>(
      sql`select count(*)::int as n from jobs j join companies c on c.id = j.company_id where c.domain not like '%.example'`,
    );
    if (real && real.n > 0)
      throw new Error(
        `DATABASE_URL points at a database with ${String(real.n)} real jobs. Run e2e against a test database holding only the demo data (pnpm --filter @samepath/worker demo).`,
      );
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
    // Test employers sign in with addresses on the demo companies' .example domains. Clearing
    // them keeps each company's team (and who gets its alerts) to the people in this run.
    await db.execute(
      sql`delete from users u using companies c where c.domain like '%.example' and u.email like '%@' || c.domain`,
    );
    // Company-level recruiting data from earlier runs: templates (capped per company), recorded
    // outcomes and the company description.
    await db.execute(sql`delete from invite_templates`);
    await db.execute(sql`delete from job_outcomes`);
    // Promotions the admin spec creates (its headlines start "Promo "); the demo ones stay.
    await db.execute(sql`delete from promotions where headline like 'Promo %'`);
    await db.execute(sql`update companies set about = null where about is not null`);
    await db.execute(sql`delete from rate_limits`);
  });
}
