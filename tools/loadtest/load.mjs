/* global process, fetch, performance, console */
// Usage: node load.mjs [baseUrl] [seconds] [concurrency]
// Hits a mix of real search URLs (and job pages found on them) and reports throughput and latency.
const base = (process.argv[2] ?? "http://localhost:3000").replace(/\/$/, "");
const seconds = Number(process.argv[3] ?? 30);
const concurrency = Number(process.argv[4] ?? 20);

const SEARCHES = [
  "/jobs",
  "/jobs?q=engineer",
  "/jobs?q=react+typescript",
  "/jobs?q=data&remote=remote",
  "/jobs?q=product+manager&salary=150000",
  "/jobs?l=new+york",
  "/jobs?paid=1&sort=salary",
  "/jobs?q=sofware+enginer",
  "/jobs?page=5",
  "/browse/remote-software-engineer-jobs",
];

async function discoverJobPages() {
  const html = await (await fetch(`${base}/jobs?q=engineer`)).text();
  return [...new Set(html.match(/\/jobs\/[0-9a-f-]{36}\/[a-z0-9-]+/g) ?? [])].slice(0, 10);
}

const pct = (sorted, p) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))] ?? 0;

async function main() {
  const urls = [...SEARCHES, ...(await discoverJobPages())];
  const times = { search: [], job: [] };
  let errors = 0;
  let requests = 0;
  const end = Date.now() + seconds * 1000;
  let i = 0;
  const worker = async () => {
    while (Date.now() < end) {
      const path = urls[i++ % urls.length];
      const t = performance.now();
      try {
        const res = await fetch(base + path, { redirect: "manual" });
        await res.arrayBuffer();
        if (res.status >= 500) errors++;
      } catch {
        errors++;
      }
      (path.startsWith("/jobs/") && path.split("/").length > 3 ? times.job : times.search).push(
        performance.now() - t,
      );
      requests++;
    }
  };
  await Promise.all(Array.from({ length: concurrency }, worker));
  const report = (name, xs) => {
    const s = [...xs].sort((a, b) => a - b);
    return `${name.padEnd(8)} n=${String(s.length).padStart(5)}  p50 ${pct(s, 0.5).toFixed(0).padStart(4)} ms  p95 ${pct(s, 0.95).toFixed(0).padStart(4)} ms  p99 ${pct(s, 0.99).toFixed(0).padStart(4)} ms`;
  };
  console.log(`${base}  ${seconds}s  concurrency ${concurrency}`);
  console.log(`${requests} requests, ${(requests / seconds).toFixed(1)} req/s, ${errors} errors`);
  console.log(report("search", times.search));
  console.log(report("job page", times.job));
  if (errors) process.exitCode = 1;
}

await main();
