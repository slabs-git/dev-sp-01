/**
 * The long-running worker: pg-boss on the same Postgres (no Redis), scheduling ingestion of every
 * board every 6 hours and pruning raw payloads older than 30 days once a day.
 */
import { createDb } from "@samepath/db";
import { Http } from "@samepath/ingest";
import { PgBoss } from "pg-boss";
import { pruneApiUsage } from "@samepath/mcp";
import { pruneRateLimits } from "@samepath/ops";
import { sendAlerts, sendCandidateAlerts, sendDailyNotifications } from "./alerts.js";
import { runAllSources } from "./ingest.js";
import { DiskRawStore } from "./raw-store.js";

// A long-running process with a job queue: use the direct connection when there is one, not the
// transaction pooler (pg-boss relies on session-level behaviour).
const url = process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is not set");

const { db, close } = createDb(url);
const rawStore = new DiskRawStore(process.env.RAW_DIR ?? ".data/raw");
const boss = new PgBoss(url);
boss.on("error", (err) => {
  console.error("pg-boss", err);
});

await boss.start();
await boss.createQueue("ingest-all");
await boss.createQueue("prune-raw");
await boss.schedule("ingest-all", "17 */6 * * *");
await boss.schedule("prune-raw", "43 4 * * *");
// Alerts land in the US morning: 14:07 UTC is 9:07 in New York, 6:07 in San Francisco.
await boss.createQueue("alerts-daily");
await boss.createQueue("alerts-weekly");
await boss.schedule("alerts-daily", "7 14 * * *");
await boss.schedule("alerts-weekly", "13 14 * * 1");
// "New jobs match your skills" goes out after the morning ingest, before people start their day.
await boss.createQueue("notify-daily");
await boss.schedule("notify-daily", "37 12 * * *");

await boss.work("ingest-all", async () => {
  const results = await runAllSources(db, { http: new Http(), rawStore });
  const failed = results.filter((r) => r.status !== "ok");
  console.log(`ingest-all: ${results.length} sources, ${failed.length} not ok`);
  for (const f of failed) console.warn(`  ${f.status} ${f.source} ${f.error ?? ""}`);
});
await boss.work("prune-raw", async () => {
  console.log(`prune-raw: removed ${await rawStore.prune(30)} files`);
  console.log(`prune-rate-limits: removed ${await pruneRateLimits(db)} windows`);
  console.log(`prune-api-usage: removed ${await pruneApiUsage(db)} anonymous buckets`);
});

await boss.work("alerts-daily", async () => {
  await sendAlerts(db, "daily");
});
await boss.work("alerts-weekly", async () => {
  await sendAlerts(db, "weekly");
});
await boss.work("notify-daily", async () => {
  await sendDailyNotifications(db);
  await sendCandidateAlerts(db);
});

const shutdown = async () => {
  await boss.stop();
  await close();
  process.exit(0);
};
process.on("SIGTERM", () => void shutdown());
process.on("SIGINT", () => void shutdown());
console.log("worker started");
