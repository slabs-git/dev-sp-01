/**
 * Waits for the server Lighthouse will measure, then loads each of its pages twice, so the scores
 * describe a warm server (as visitors meet it) rather than the first request after start-up.
 */
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
/** @type {{ ci: { collect: { url: string[] } } }} */
const config = require("../lighthouserc.cjs");
const urls = config.ci.collect.url;
const first = urls[0];
if (!first) throw new Error("lighthouserc.cjs lists no URLs");

const deadline = Date.now() + 60_000;
for (;;) {
  try {
    if ((await fetch(first)).ok) break;
  } catch {
    // Not listening yet.
  }
  if (Date.now() > deadline) throw new Error(`No answer from ${first} within 60 s`);
  await new Promise((r) => setTimeout(r, 500));
}

for (let round = 0; round < 2; round++) {
  for (const url of urls) {
    const res = await fetch(url);
    await res.arrayBuffer();
    if (!res.ok) throw new Error(`${url} answered ${String(res.status)}`);
  }
}
console.log(`Warmed ${String(urls.length)} pages.`);
