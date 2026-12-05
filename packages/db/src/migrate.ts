import { sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { fileURLToPath } from "node:url";
import { createDb } from "./client.js";

/**
 * Apply pending migrations. Both deploys run this (Vercel's production build and Render's worker
 * build), so whichever finishes first, new code never meets an old schema. A session advisory lock
 * makes the two runs take turns; the second finds nothing to do.
 *
 * Session locks don't survive a transaction-mode pooler, so this prefers the direct connection
 * (DATABASE_URL_UNPOOLED, which Neon's Vercel integration sets) over the pooled DATABASE_URL.
 */
const MIGRATION_LOCK = 727_001;

const { db, close } = createDb(process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL, {
  max: 1,
});
try {
  // Fail rather than queue behind live traffic: a waiting ALTER blocks every query after it.
  await db.execute(sql`set lock_timeout = '15s'`);
  await db.execute(sql`select pg_advisory_lock(${MIGRATION_LOCK})`);
  await migrate(db, { migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)) });
  await db.execute(sql`select pg_advisory_unlock(${MIGRATION_LOCK})`);
  console.log("migrations applied");
} finally {
  await close();
}
