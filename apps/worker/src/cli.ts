/** One-off commands: `seed` loads data/seeds into the database; `ingest [source…]` runs ingestion once. */
import { createDb } from "@samepath/db";
import { Http } from "@samepath/ingest";
import { runAllSources } from "./ingest.js";
import { DiskRawStore } from "./raw-store.js";
import { setAdmin } from "@samepath/admin";
import { sendAlerts, sendCandidateAlerts, sendDailyNotifications } from "./alerts.js";
import { loadDemoCards } from "./demo-cards.js";
import { loadDemoData } from "./demo.js";
import { loadSeeds } from "./seed.js";
import { replayFetch } from "./replay-fetch.js";
import { exportPrototype } from "./export-prototype.js";

const [command, ...args] = process.argv.slice(2);
const { db, close } = createDb();
try {
  if (command === "seed") {
    console.log(`loaded ${await loadSeeds(db)} seed companies`);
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
  } else if (command === "notify") {
    await sendDailyNotifications(db);
    await sendCandidateAlerts(db);
  } else if (command === "alerts") {
    const frequency = args[0] === "weekly" ? "weekly" : "daily";
    await sendAlerts(db, frequency);
  } else if (command === "export-prototype") {
    const out = args[0] ?? ".data/prototype";
    const n = await exportPrototype(db, out);
    console.log(`wrote ${n.jobs} jobs at ${n.companies} companies to ${out}`);
  } else if (command === "ingest") {
    // `ingest --replay <dir> [source…]` reads feeds saved earlier instead of the network.
    const replayAt = args.indexOf("--replay");
    const replayDir = replayAt >= 0 ? args[replayAt + 1] : undefined;
    if (replayAt >= 0 && !replayDir) throw new Error("usage: cli.ts ingest --replay <dir>");
    const only = replayAt >= 0 ? args.filter((_, i) => i !== replayAt && i !== replayAt + 1) : args;
    const started = Date.now();
    const results = await runAllSources(db, {
      http: new Http(
        replayDir ? { fetch: replayFetch(replayDir), sleep: async () => {}, retries: 0 } : {},
      ),
      rawStore: new DiskRawStore(process.env.RAW_DIR ?? ".data/raw"),
      only,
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
  } else {
    console.error(
      "usage: cli.ts seed | demo | admin <email> [--revoke] | alerts daily|weekly | notify | ingest [--replay <dir>] [source-name…] | export-prototype [dir]",
    );
    process.exitCode = 2;
  }
} finally {
  await close();
}
