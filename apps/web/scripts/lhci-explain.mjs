// When Lighthouse fails in CI, print what each run measured so a slow LCP can be traced from the
// job log alone: server response, first paint, LCP, its element and phases, and the slowest
// requests. Reads the reports `lhci collect` left in .lighthouseci. Run only after a failure.
import { readdirSync, readFileSync } from "node:fs";

const dir = ".lighthouseci";
const files = readdirSync(dir).filter((f) => f.startsWith("lhr-") && f.endsWith(".json"));
const ms = (n) => (typeof n === "number" ? `${String(Math.round(n))} ms` : "n/a");

for (const f of files.sort()) {
  const r = JSON.parse(readFileSync(`${dir}/${f}`, "utf8"));
  const a = r.audits;
  const url = r.finalDisplayedUrl ?? r.requestedUrl;
  console.log(
    `\n${url}\n  LCP ${ms(a["largest-contentful-paint"]?.numericValue)} · FCP ${ms(a["first-contentful-paint"]?.numericValue)} · server ${ms(a["server-response-time"]?.numericValue)} · TBT ${ms(a["total-blocking-time"]?.numericValue)}`,
  );
  for (const table of a["largest-contentful-paint-element"]?.details?.items ?? []) {
    for (const item of table.items ?? []) {
      if (item.node)
        console.log(
          `  LCP element: ${String(item.node.snippet ?? item.node.nodeLabel).slice(0, 160)}`,
        );
      if (item.phase) console.log(`  ${String(item.phase)}: ${ms(item.timing)}`);
    }
  }
  const requests = (a["network-requests"]?.details?.items ?? [])
    .map((q) => ({ url: q.url, took: (q.networkEndTime ?? 0) - (q.networkRequestTime ?? 0) }))
    .sort((x, y) => y.took - x.took)
    .slice(0, 3);
  for (const q of requests)
    console.log(`  slow request: ${ms(q.took)} ${String(q.url).slice(0, 120)}`);
}
