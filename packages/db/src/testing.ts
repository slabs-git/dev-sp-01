/**
 * Test helper: an isolated, migrated database per test package, so suites that run in parallel
 * (Turborepo) never truncate each other's rows. Derived from DATABASE_URL.
 */
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { fileURLToPath } from "node:url";
import postgres from "postgres";
import * as schema from "./schema.js";

export async function createTestDb(name: string, baseUrl = process.env.DATABASE_URL) {
  if (!baseUrl) throw new Error("DATABASE_URL is not set");
  if (!/^[a-z0-9_]+$/.test(name)) throw new Error(`bad test database name: ${name}`);
  const dbName = `samepath_test_${name}`;
  const admin = postgres(baseUrl, { max: 1, onnotice: () => undefined });
  try {
    const exists = await admin`select 1 from pg_database where datname = ${dbName}`;
    if (exists.length === 0) await admin.unsafe(`create database ${dbName}`);
  } finally {
    await admin.end();
  }
  const url = new URL(baseUrl);
  url.pathname = `/${dbName}`;
  const client = postgres(url.toString(), { max: 5, onnotice: () => undefined });
  const db = drizzle(client, { schema, casing: "snake_case" });
  await migrate(db, { migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)) });
  return { db, url: url.toString(), close: () => client.end() };
}
