/* global process, fetch, AbortSignal, URL, Buffer, console */
// One-off for the prototype: fetch each seeded company's own site icon (the cloud sandbox can't
// reach company sites). For every domain in data/seeds/tech-companies.csv it reads the homepage,
// picks the best icon the site itself declares (apple-touch-icon, then the largest/SVG <link rel=icon>,
// then /favicon.ico) and saves it as <outDir>/<domain>.<ext>, with index.tsv listing domain, file, source.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const outDir = process.argv[2] ?? "logos";
const UA = "Mozilla/5.0 (compatible; samepath-prototype/1.0)";
const csv = await readFile("data/seeds/tech-companies.csv", "utf8");
const domains = [
  ...new Set(
    csv
      .trim()
      .split("\n")
      .slice(1)
      .map((l) => l.split(",")[1]?.trim())
      .filter(Boolean),
  ),
];
await mkdir(outDir, { recursive: true });

async function get(url, ms = 12000) {
  const res = await fetch(url, {
    headers: { "user-agent": UA, accept: "*/*" },
    redirect: "follow",
    signal: AbortSignal.timeout(ms),
  });
  return res;
}

function attr(tag, name) {
  const m = tag.match(new RegExp(`${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, "i"));
  return m ? (m[2] ?? m[3] ?? m[4] ?? "") : "";
}

function candidates(html, base) {
  const out = [];
  for (const tag of html.match(/<link\b[^>]*>/gi) ?? []) {
    const rel = attr(tag, "rel").toLowerCase();
    const href = attr(tag, "href");
    if (!href || !rel.includes("icon") || rel.includes("mask")) continue;
    const sizes = attr(tag, "sizes");
    const size = Number(sizes.split(/x/i)[0]) || 0;
    const type = attr(tag, "type").toLowerCase();
    let score = size || 32;
    if (rel.includes("apple-touch-icon")) score = Math.max(score, 180) + 1000;
    if (type.includes("svg") || href.toLowerCase().split("?")[0].endsWith(".svg")) score += 500;
    if (size > 512) score -= 400; // huge splash images
    try {
      out.push({ url: new URL(href.replace(/&amp;/g, "&"), base).href, score });
    } catch {
      // skip this candidate
    }
  }
  return out.sort((a, b) => b.score - a.score);
}

function extFor(type, url) {
  if (type.includes("svg")) return "svg";
  if (type.includes("png")) return "png";
  if (type.includes("jpeg") || type.includes("jpg")) return "jpg";
  if (type.includes("webp")) return "webp";
  if (type.includes("icon") || type.includes("ico")) return "ico";
  const e = path.extname(new URL(url).pathname).slice(1).toLowerCase();
  return ["svg", "png", "jpg", "jpeg", "webp", "ico", "gif"].includes(e) ? e : "";
}

async function one(domain) {
  let list = [];
  let base = `https://${domain}/`;
  try {
    const res = await get(base);
    base = res.url || base;
    const html = (await res.text()).slice(0, 400_000);
    list = candidates(html, base);
  } catch {
    // skip this candidate
  }
  list.push({ url: new URL("/favicon.ico", base).href, score: 0 });
  if (!base.includes(`//${domain}`)) list.push({ url: `https://${domain}/favicon.ico`, score: 0 });
  for (const c of list) {
    try {
      const res = await get(c.url);
      if (!res.ok) continue;
      const type = (res.headers.get("content-type") ?? "").toLowerCase();
      if (type.includes("html")) continue;
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length < 100 || buf.length > 2_000_000) continue;
      const ext = extFor(type, c.url);
      if (!ext) continue;
      const file = `${domain}.${ext}`;
      await writeFile(path.join(outDir, file), buf);
      return `${domain}\t${file}\t${c.url}`;
    } catch {
      // skip this candidate
    }
  }
  return `${domain}\t\t`;
}

const rows = [];
const queue = [...domains];
await Promise.all(
  Array.from({ length: 12 }, async () => {
    while (queue.length) {
      const d = queue.shift();
      rows.push(await one(d));
    }
  }),
);
rows.sort();
await writeFile(path.join(outDir, "index.tsv"), `domain\tfile\tsource\n${rows.join("\n")}\n`);
const ok = rows.filter((r) => r.split("\t")[1]).length;
console.log(`logos: ${ok} of ${domains.length} domains`);
