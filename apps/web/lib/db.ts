import "server-only";
import { createDb, type Db } from "@samepath/db";

// One pool per server process; reused across hot reloads in development.
const globalForDb = globalThis as unknown as { samepathDb?: Db };

export function db(): Db {
  globalForDb.samepathDb ??= createDb().db;
  return globalForDb.samepathDb;
}
