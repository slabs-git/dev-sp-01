import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema.js";

export type Db = ReturnType<typeof createDb>["db"];

export interface DbOptions {
  /** Connections in this process's pool (default DATABASE_POOL_MAX, else 10). */
  max?: number;
}

/**
 * One pooled connection per process. Callers own `close()`. Idle connections are closed after 20 s
 * so serverless instances don't sit on database connections between requests.
 */
export function createDb(url = process.env.DATABASE_URL, options: DbOptions = {}) {
  if (!url) throw new Error("DATABASE_URL is not set");
  const max = options.max ?? (Number(process.env.DATABASE_POOL_MAX) || 10);
  const client = postgres(url, { max, idle_timeout: 20, connect_timeout: 10 });
  return { db: drizzle(client, { schema, casing: "snake_case" }), close: () => client.end() };
}
