/** Search latency against whatever DATABASE_URL holds (the quality bar: p95 < 300 ms server-side). */
import { createDb } from "@samepath/db";
import { parseSearchParams, searchJobs } from "../src/index.js";

const QUERIES = [
  "",
  "q=engineer",
  "q=react+typescript",
  "q=sofware+enginer",
  "l=new+york",
  "remote=remote&paid=1",
  "salary=200000",
  "q=data&sort=salary",
  "page=20",
  "q=product+manager&remote=hybrid,remote&seniority=senior",
];
const RUNS = 25;
const { db, close } = createDb();
const all: number[] = [];
for (const qs of QUERIES) {
  const p = parseSearchParams(new URLSearchParams(qs));
  const times: number[] = [];
  let total = 0;
  for (let i = 0; i < RUNS; i++) {
    const t = performance.now();
    total = (await searchJobs(db, p)).total;
    times.push(performance.now() - t);
  }
  times.sort((a, b) => a - b);
  all.push(...times);
  console.log(
    `${(qs || "(all)").padEnd(58)} ${String(total).padStart(6)} results  p50 ${times[Math.floor(RUNS / 2)]!.toFixed(0).padStart(4)} ms  p95 ${times[Math.floor(RUNS * 0.95)]!.toFixed(0).padStart(4)} ms`,
  );
}
all.sort((a, b) => a - b);
console.log(
  `\noverall p95 ${all[Math.floor(all.length * 0.95)]!.toFixed(0)} ms over ${all.length} queries`,
);
await close();
