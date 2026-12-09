import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { FetchLike } from "@samepath/ingest";

/**
 * A fetch that answers ATS requests from feeds saved earlier, so ingestion can run where the
 * job sites can't be reached (a sandbox, an offline demo). The folder holds `urls.tsv`
 * ("<file>\t<url>" per line) and the saved bodies under `raw/<file>`. A url with no saved body
 * answers 404, which ingestion treats as "board not found" and skips.
 */
export function replayFetch(dir: string): FetchLike {
  const files = new Map<string, string>();
  for (const line of readFileSync(join(dir, "urls.tsv"), "utf8").split(/\r?\n/)) {
    const [file, url] = line.split("\t");
    if (file && url) files.set(url.trim(), file.trim());
  }
  const answer = (url: string): Response => {
    const file = files.get(url);
    if (!file) return new Response("not saved", { status: 404 });
    try {
      const body = readFileSync(join(dir, "raw", file), "utf8");
      return new Response(body, { status: 200, headers: { "content-type": "application/json" } });
    } catch {
      return new Response("not saved", { status: 404 });
    }
  };
  return (url) => Promise.resolve(answer(url));
}
