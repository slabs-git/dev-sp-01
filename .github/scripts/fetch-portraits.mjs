/* global process, fetch, AbortSignal, Buffer, console */
// One-off for the prototype: download a few free stock portraits (Unsplash License: free to use,
// no attribution required; credits kept anyway) for the sample profile cards. The cloud sandbox
// can't reach Unsplash. Saves <outDir>/<id>.jpg and credits.tsv (file, photo page).
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

const outDir = process.argv[2] ?? "portraits";
const PHOTOS = [
  "a-close-up-of-a-person-with-a-smile-on-their-face-QeF6ifnTpww",
  "a-smiling-man-in-a-dark-cardigan-and-shirt-wyIs3Qd0r6o",
  "a-man-smiling-for-the-camera-N8lRH2uxih4",
  "a-smiling-blonde-woman-in-a-white-shirt-indoors-vnppvekjH6o",
  "a-professional-woman-in-a-suit-smiles-confidently-gSSr-hVwOxU",
  "a-professional-woman-in-a-suit-smiling-confidently-LlcpQWSWPUo",
  "young-woman-smiling-with-arms-crossed-in-office-ErSE2pWsjnY",
  "a-smiling-woman-wearing-glasses-and-a-blue-suit-jI4HREHtae4",
];
await mkdir(outDir, { recursive: true });
const rows = [];
for (const slug of PHOTOS) {
  const id = slug.slice(-11);
  const url = `https://unsplash.com/photos/${id}/download?force=true&w=720`;
  try {
    const res = await fetch(url, {
      redirect: "follow",
      headers: { "user-agent": "Mozilla/5.0 (compatible; samepath-prototype/1.0)" },
      signal: AbortSignal.timeout(20000),
    });
    const type = res.headers.get("content-type") ?? "";
    if (!res.ok || !type.startsWith("image/")) {
      console.log(`skip ${id}: ${res.status} ${type}`);
      continue;
    }
    await writeFile(path.join(outDir, `${id}.jpg`), Buffer.from(await res.arrayBuffer()));
    rows.push(`${id}.jpg\thttps://unsplash.com/photos/${slug}`);
  } catch (e) {
    console.log(`skip ${id}: ${e}`);
  }
}
await writeFile(path.join(outDir, "credits.tsv"), `file\tphoto\n${rows.join("\n")}\n`);
console.log(`portraits: ${rows.length} of ${PHOTOS.length}`);
