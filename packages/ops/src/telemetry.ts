import { createHash } from "node:crypto";

type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

export interface TelemetryConfig {
  posthogKey?: string | undefined;
  posthogHost?: string | undefined;
  sentryDsn?: string | undefined;
  environment?: string | undefined;
  release?: string | undefined;
  fetch?: FetchLike;
}

const fromEnv = (): TelemetryConfig => ({
  posthogKey: process.env.POSTHOG_KEY,
  posthogHost: process.env.POSTHOG_HOST,
  sentryDsn: process.env.SENTRY_DSN,
  environment: process.env.SENTRY_ENVIRONMENT ?? process.env.NODE_ENV,
  release: process.env.RELEASE ?? process.env.RENDER_GIT_COMMIT,
});

/** Stable, non-reversible id for analytics: never send raw user ids or emails to a vendor. */
export function pseudonymousId(
  userId: string | null | undefined,
  salt = process.env.AUTH_SECRET ?? "",
): string {
  if (!userId) return "anonymous";
  return createHash("sha256").update(`${salt}:${userId}`).digest("hex").slice(0, 32);
}

export type ProductEvent =
  | "job_viewed"
  | "job_saved"
  | "apply_clicked"
  | "search_saved"
  | "signed_up"
  | "job_reported"
  | "job_posted"
  | "candidate_invited"
  | "candidate_shortlisted"
  | "candidate_moved"
  | "applied_on_samepath"
  | "message_sent"
  | "teammate_invited"
  | "need_created"
  | "need_step"
  | "application_tracked"
  | "application_stage_changed"
  | "application_note_saved"
  | "application_answers_saved"
  | "resume_read"
  | "resume_imported"
  | "resume_settings_saved"
  | "resume_downloaded";

/**
 * Server-side product analytics. Sent to PostHog only when POSTHOG_KEY is set; no browser script
 * and no cookies, so there's nothing to consent to. Never throws: analytics must not break a request.
 */
export async function track(
  event: ProductEvent,
  props: Record<string, string | number | boolean | null | undefined>,
  config: TelemetryConfig = fromEnv(),
): Promise<boolean> {
  if (!config.posthogKey) return false;
  const { userId, ...rest } = props;
  // Drop undefined values; keep the rest as given.
  const properties = Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== undefined));
  try {
    const res = await (config.fetch ?? fetch)(
      `${(config.posthogHost ?? "https://us.i.posthog.com").replace(/\/$/, "")}/capture/`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          api_key: config.posthogKey,
          event,
          distinct_id: pseudonymousId(typeof userId === "string" ? userId : null),
          properties: { ...properties, $process_person_profile: false },
          timestamp: new Date().toISOString(),
        }),
        signal: AbortSignal.timeout(2000),
      },
    );
    return res.ok;
  } catch {
    return false;
  }
}

/** Parse "https://<key>@<host>/<project>" into Sentry's store endpoint and auth header. */
export function parseDsn(dsn: string): { endpoint: string; auth: string } | null {
  try {
    const url = new URL(dsn);
    const project = url.pathname.replace(/^\//, "");
    if (!url.username || !project) return null;
    return {
      endpoint: `${url.protocol}//${url.host}/api/${project}/envelope/`,
      auth: `Sentry sentry_version=7, sentry_client=samepath/1.0, sentry_key=${url.username}`,
    };
  } catch {
    return null;
  }
}

/**
 * Report a server error to Sentry when SENTRY_DSN is set (via its envelope API, without the SDK).
 * Logs locally either way. Never throws.
 */
export async function reportError(
  error: unknown,
  context: Record<string, string | undefined> = {},
  config: TelemetryConfig = fromEnv(),
): Promise<boolean> {
  const err = error instanceof Error ? error : new Error(String(error));
  console.error(`[error] ${err.message}`, context);
  const dsn = config.sentryDsn ? parseDsn(config.sentryDsn) : null;
  if (!dsn) return false;
  const eventId = crypto.randomUUID().replace(/-/g, "");
  const event = {
    event_id: eventId,
    timestamp: Date.now() / 1000,
    platform: "node",
    level: "error",
    environment: config.environment,
    release: config.release,
    tags: Object.fromEntries(Object.entries(context).filter(([, v]) => v !== undefined)),
    exception: {
      values: [{ type: err.name, value: err.message, stacktrace: { frames: framesOf(err) } }],
    },
  };
  const envelope = [
    JSON.stringify({ event_id: eventId, sent_at: new Date().toISOString() }),
    JSON.stringify({ type: "event" }),
    JSON.stringify(event),
  ].join("\n");
  try {
    const res = await (config.fetch ?? fetch)(dsn.endpoint, {
      method: "POST",
      headers: { "content-type": "application/x-sentry-envelope", "x-sentry-auth": dsn.auth },
      body: envelope,
      signal: AbortSignal.timeout(3000),
    });
    return res.ok;
  } catch {
    return false;
  }
}

function framesOf(err: Error) {
  return (err.stack ?? "")
    .split("\n")
    .slice(1)
    .map((line) => line.trim().match(/^at (?:(.+?) \()?(.+?):(\d+):(\d+)\)?$/))
    .filter((m): m is RegExpMatchArray => m !== null)
    .map((m) => ({
      function: m[1] ?? "?",
      filename: m[2],
      lineno: Number(m[3]),
      colno: Number(m[4]),
    }))
    .reverse();
}
