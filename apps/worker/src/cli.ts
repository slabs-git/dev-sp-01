/**
 * One-off commands: `seed` loads data/seeds into the database; `ingest [source…]` runs ingestion once.
 * The scheduled GitHub workflow (.github/workflows/jobs.yml) runs `ingest`, `prune`, `alerts` and
 * `notify` on the same timetable as the long-running worker in main.ts, so no always-on server is needed.
 */
import { createDb } from "@samepath/db";
import { Http } from "@samepath/ingest";
import { pruneRateLimits } from "@samepath/ops";
import { recategorizeJobs, runAllSources } from "./ingest.js";
import { DiskRawStore } from "./raw-store.js";
import { setAdmin } from "@samepath/admin";
import { sendAlerts, sendCandidateAlerts, sendDailyNotifications } from "./alerts.js";
import { loadDemoCards } from "./demo-cards.js";
import { loadDemoData } from "./demo.js";
import { clayRows, toCsv } from "./export-clay.js";
import { writeFileSync } from "node:fs";
import { loadCompanyProfiles, loadSeeds } from "./seed.js";

const [command, ...args] = process.argv.slice(2);
const { db, close } = createDb();
try {
  if (command === "seed") {
    console.log(`loaded ${await loadSeeds(db)} seed companies`);
    console.log(`set size, stage and funding on ${await loadCompanyProfiles(db)} companies`);
  } else if (command === "recategorize") {
    console.log(`recategorized ${await recategorizeJobs(db)} jobs`);
  } else if (command === "demo") {
    console.log(`loaded ${await loadDemoData(db)} demo jobs on .example domains`);
    console.log(`loaded ${await loadDemoCards(db)} demo public cards`);
  } else if (command === "admin") {
    // Grant or revoke admin: `admin you@example.com` or `admin you@example.com --revoke`.
    const [email, flag] = args;
    if (!email) throw new Error("usage: cli.ts admin <email> [--revoke]");
    const ok = await setAdmin(db, email, flag !== "--revoke");
    console.log(
      ok
        ? `${email} is ${flag === "--revoke" ? "no longer" : "now"} an admin`
        : `no user with email ${email}; they need to sign in once first`,
    );
    if (!ok) process.exitCode = 1;
  } else if (command === "export-clay") {
    // CSV of companies with 3+ open roles for a Clay table: `export-clay [out.csv] [--min N]`.
    // Prints to stdout without a file name. Reads only; sends nothing anywhere.
    const minAt = args.indexOf("--min");
    const minRoles = minAt >= 0 ? Number(args[minAt + 1]) : 3;
    if (!Number.isInteger(minRoles) || minRoles < 1) throw new Error("--min takes a whole number");
    const out = args.find((a, i) => !a.startsWith("--") && (minAt < 0 || i !== minAt + 1));
    const rows = await clayRows(db, { minRoles, siteUrl: process.env.NEXT_PUBLIC_SITE_URL });
    if (out) {
      writeFileSync(out, toCsv(rows));
      console.log(`wrote ${rows.length} companies to ${out}`);
    } else process.stdout.write(toCsv(rows));
  } else if (command === "prune") {
    const rawStore = new DiskRawStore(process.env.RAW_DIR ?? ".data/raw");
    console.log(`prune-raw: removed ${await rawStore.prune(30)} files`);
    console.log(`prune-rate-limits: removed ${await pruneRateLimits(db)} windows`);
  } else if (command === "notify") {
    await sendDailyNotifications(db);
    await sendCandidateAlerts(db);
  } else if (command === "alerts") {
    const frequency = args[0] === "weekly" ? "weekly" : "daily";
    await sendAlerts(db, frequency);
  } else if (command === "ingest") {
    const started = Date.now();
    const results = await runAllSources(db, {
      http: new Http(),
      rawStore: new DiskRawStore(process.env.RAW_DIR ?? ".data/raw"),
      only: args,
    });
    for (const r of results) {
      console.log(
        `${r.status.padEnd(9)} ${r.source.padEnd(24)} fetched ${String(r.fetched).padStart(4)}  upserted ${String(r.upserted).padStart(4)}  closed ${String(r.closed).padStart(3)}${r.normalizeErrors ? `  normalize errors ${r.normalizeErrors}` : ""}${r.error ? `  ${r.error}` : ""}`,
      );
    }
    const total = results.reduce((n, r) => n + r.upserted, 0);
    console.log(
      `\n${results.length} sources, ${total} jobs upserted in ${((Date.now() - started) / 1000).toFixed(1)}s`,
    );
    // Every source failing points at the network or the database, not one company's board: fail the
    // run so the scheduled workflow shows red and GitHub emails the repository owner.
    if (results.length > 0 && results.every((r) => r.status !== "ok")) process.exitCode = 1;
  } else {
    console.error(
      "usage: cli.ts seed | recategorize | demo | admin <email> [--revoke] | alerts daily|weekly | notify | prune | export-clay [out.csv] [--min N] | ingest [source-name…]",
    );
    process.exitCode = 2;
  }
} finally {
  await close();
}
