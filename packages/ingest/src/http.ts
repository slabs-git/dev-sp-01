/** Small HTTP client for public ATS endpoints: per-host rate limits, timeouts, bounded retries. */

export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

export interface HttpOptions {
  fetch?: FetchLike;
  /**
   * Minimum gap between requests to the same host, in ms. Lever's terms ask for 1 request/second.
   * A key starting with "." matches every host under that domain (each Workday tenant has its own).
   */
  minIntervalMs?: Record<string, number>;
  timeoutMs?: number;
  retries?: number;
  sleep?: (ms: number) => Promise<void>;
}

export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly url: string,
  ) {
    super(`HTTP ${status} for ${url}`);
    this.name = "HttpError";
  }
}

const DEFAULT_INTERVALS: Record<string, number> = {
  "api.lever.co": 1000,
  "boards-api.greenhouse.io": 250,
  "api.ashbyhq.com": 250,
  "api.smartrecruiters.com": 250,
  "apply.workable.com": 500,
  ".myworkdayjobs.com": 250,
};

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export class Http {
  private readonly fetchImpl: FetchLike;
  private readonly intervals: Record<string, number>;
  private readonly timeoutMs: number;
  private readonly retries: number;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly nextSlot = new Map<string, number>();

  constructor(opts: HttpOptions = {}) {
    this.fetchImpl = opts.fetch ?? ((url, init) => fetch(url, init));
    this.intervals = { ...DEFAULT_INTERVALS, ...opts.minIntervalMs };
    this.timeoutMs = opts.timeoutMs ?? 20_000;
    this.retries = opts.retries ?? 2;
    this.sleep = opts.sleep ?? defaultSleep;
  }

  private intervalFor(host: string): number {
    const exact = this.intervals[host];
    if (exact !== undefined) return exact;
    for (const [key, gap] of Object.entries(this.intervals)) {
      if (key.startsWith(".") && host.endsWith(key)) return gap;
    }
    return 0;
  }

  private async waitForSlot(host: string): Promise<void> {
    const gap = this.intervalFor(host);
    const now = Date.now();
    const slot = Math.max(now, this.nextSlot.get(host) ?? 0);
    this.nextSlot.set(host, slot + gap);
    if (slot > now) await this.sleep(slot - now);
  }

  /** GET JSON. Returns null on 404 (board doesn't exist); throws HttpError on other failures. */
  getJson(url: string): Promise<unknown> {
    return this.request(url);
  }

  /** POST a JSON body and read JSON back (Workday's job search). Same 404 and retry rules as GET. */
  postJson(url: string, body: unknown): Promise<unknown> {
    return this.request(url, JSON.stringify(body));
  }

  private async request(url: string, body?: string): Promise<unknown> {
    const host = new URL(url).host;
    for (let attempt = 0; ; attempt++) {
      await this.waitForSlot(host);
      let res: Response;
      try {
        res = await this.fetchImpl(url, {
          ...(body === undefined
            ? { headers: { accept: "application/json", "user-agent": "samepath-ingest/0.1" } }
            : {
                method: "POST",
                body,
                headers: {
                  accept: "application/json",
                  "content-type": "application/json",
                  "user-agent": "samepath-ingest/0.1",
                },
              }),
          signal: AbortSignal.timeout(this.timeoutMs),
        });
      } catch (err) {
        // Network errors and timeouts are retried like a 5xx.
        if (attempt >= this.retries) throw err;
        await this.sleep(500 * 2 ** attempt);
        continue;
      }
      if (res.ok) return res.json();
      if (res.status === 404) return null;
      const retryable = res.status === 429 || res.status >= 500;
      if (!retryable || attempt >= this.retries) throw new HttpError(res.status, url);
      await this.sleep(500 * 2 ** attempt);
    }
  }
}
