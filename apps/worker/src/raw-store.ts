import { mkdir, readdir, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { gzipSync } from "node:zlib";

/**
 * Raw feed payloads, kept 30 days so parsers can be re-run without re-fetching (build plan,
 * "Ingestion rules"). Local disk for now; an R2/S3 implementation slots in behind this interface.
 */
export interface RawStore {
  put(sourceName: string, at: Date, payload: unknown): Promise<void>;
  prune(olderThanDays: number, now?: Date): Promise<number>;
}

export class DiskRawStore implements RawStore {
  constructor(private readonly dir: string) {}

  async put(sourceName: string, at: Date, payload: unknown): Promise<void> {
    const folder = join(this.dir, sourceName.replace(/[^a-z0-9_-]+/gi, "_"));
    await mkdir(folder, { recursive: true });
    const file = join(folder, `${at.toISOString().replace(/[:.]/g, "-")}.json.gz`);
    await writeFile(file, gzipSync(JSON.stringify(payload)));
  }

  async prune(olderThanDays: number, now = new Date()): Promise<number> {
    const cutoff = now.getTime() - olderThanDays * 86_400_000;
    let removed = 0;
    let folders: string[];
    try {
      folders = await readdir(this.dir);
    } catch {
      return 0;
    }
    for (const folder of folders) {
      for (const file of await readdir(join(this.dir, folder))) {
        const path = join(this.dir, folder, file);
        if ((await stat(path)).mtimeMs < cutoff) {
          await rm(path);
          removed++;
        }
      }
    }
    return removed;
  }
}

export const nullRawStore: RawStore = {
  put: () => Promise.resolve(),
  prune: () => Promise.resolve(0),
};
