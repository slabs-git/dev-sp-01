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
  /**
   * Retries for a 429 (too many requests), on top of `retries`. Rate limits clear if you wait, so
   * they get more patience than a server error.
   */
  rateLimitRetries?: number;
  sleep?: (ms: number) => Promise<void>;
  /** Clock, for tests. */
  now?: () => number;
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

/** Longest we'll wait on one Retry-After, so a hostile or broken header can't stall a run. */
export const MAX_RETRY_AFTER_MS = 60_000;
/** A host that keeps answering 429 is slowed down to at most this many times its usual gap. */
export const MAX_SLOWDOWN = 16;
/** Gap used for a rate-limited host that has no interval of its own. */
const PENALTY_BASE_MS = 250;

/**
 * How long a 429 or 503 asks us to wait: Retry-After in seconds or as an HTTP date. Null when the
 * header is missing or makes no sense. Capped at MAX_RETRY_AFTER_MS.
 */
export function retryAfterMs(header: string | null, now = Date.now()): number | null {
  if (!header) return null;
  const value = header.trim();
  if (/^\d+(\.\d+)?$/.test(value)) return Math.min(Number(value) * 1000, MAX_RETRY_AFTER_MS);
  const at = Date.parse(value);
  if (Number.isNaN(at)) return null;
  return Math.min(Math.max(0, at - now), MAX_RETRY_AFTER_MS);
}

export class Http {
  private readonly fetchImpl: FetchLike;
  private readonly intervals: Record<string, number>;
  private readonly timeoutMs: number;
  private readonly retries: number;
  private readonly rateLimitRetries: number;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly now: () => number;
  private readonly nextSlot = new Map<string, number>();
  /** Per host: how many times its usual gap we're leaving, after it told us to slow down. */
  private readonly slowdown = new Map<string, number>();

  constructor(opts: HttpOptions = {}) {
    this.fetchImpl = opts.fetch ?? ((url, init) => fetch(url, init));
    this.intervals = { ...DEFAULT_INTERVALS, ...opts.minIntervalMs };
    this.timeoutMs = opts.timeoutMs ?? 20_000;
    this.retries = opts.retries ?? 2;
    this.rateLimitRetries = opts.rateLimitRetries ?? 4;
    this.sleep = opts.sleep ?? defaultSleep;
    this.now = opts.now ?? Date.now;
  }

  /** How much a host is currently slowed down (1 = not at all). For logs and tests. */
  slowdownFor(host: string): number {
    return this.slowdown.get(host) ?? 1;
  }

  /**
   * A 429: pause every request to this host, not just this one, until the wait is over, and
   * leave a longer gap after that. The gap eases back as requests succeed.
   */
  private rateLimited(host: string, waitMs: number): void {
    const factor = Math.min(this.slowdownFor(host) * 2, MAX_SLOWDOWN);
    this.slowdown.set(host, factor);
    const until = this.now() + waitMs;
    this.nextSlot.set(host, Math.max(this.nextSlot.get(host) ?? 0, until));
  }

  private succeeded(host: string): void {
    const factor = this.slowdown.get(host);
    if (factor === undefined) return;
    const eased = factor * 0.9;
    if (eased <= 1) this.slowdown.delete(host);
    else this.slowdown.set(host, eased);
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
    const factor = this.slowdownFor(host);
    const base = this.intervalFor(host);
    const gap = factor > 1 ? Math.max(base, PENALTY_BASE_MS) * factor : base;
    const now = this.now();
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
    let limited = 0;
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
      if (res.ok) {
        this.succeeded(host);
        return res.json();
      }
      if (res.status === 404) return null;
      if (res.status === 429) {
        // Doesn't use up the ordinary retry budget: waiting is the fix.
        attempt--;
        if (limited >= this.rateLimitRetries) throw new HttpError(res.status, url);
        const asked = retryAfterMs(res.headers.get("retry-after"), this.now());
        this.rateLimited(host, asked ?? Math.min(1000 * 2 ** limited, 30_000));
        limited++;
        continue;
      }
      if (res.status < 500 || attempt >= this.retries) throw new HttpError(res.status, url);
      const asked =
        res.status === 503 ? retryAfterMs(res.headers.get("retry-after"), this.now()) : null;
      await this.sleep(asked ?? 500 * 2 ** attempt);
    }
  }
}
