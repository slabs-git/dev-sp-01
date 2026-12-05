import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

export interface Email {
  to: string;
  subject: string;
  html: string;
  text: string;
  /** Extra headers, e.g. List-Unsubscribe on alert emails. */
  headers?: Record<string, string>;
}

export interface Mailer {
  send(email: Email): Promise<{ id: string; via: "resend" | "outbox" }>;
}

export interface MailerConfig {
  /** Resend API key. Without one, emails go to the outbox folder instead of being sent. */
  apiKey?: string | undefined;
  from?: string | undefined;
  outboxDir?: string | undefined;
  fetch?: typeof fetch;
}

const DEFAULT_FROM = "samepath <hello@samepath.io>";

/** Picks Resend or the outbox from config (defaults read from the environment). */
export function createMailer(config: MailerConfig = {}): Mailer {
  const apiKey = config.apiKey ?? process.env.RESEND_API_KEY;
  const from = config.from ?? process.env.EMAIL_FROM ?? DEFAULT_FROM;
  if (apiKey) return resendMailer(apiKey, from, config.fetch ?? fetch);
  const outboxDir = config.outboxDir ?? process.env.MAIL_OUTBOX_DIR;
  // In production the outbox is opt-in: a missing API key must not silently swallow sign-in links
  // (and serverless filesystems are read-only anyway). Checked on send, so builds still work.
  if (!outboxDir && process.env.NODE_ENV === "production") return unconfiguredMailer();
  return outboxMailer(outboxDir ?? ".data/outbox", from);
}

function unconfiguredMailer(): Mailer {
  return {
    send() {
      return Promise.reject(
        new Error("RESEND_API_KEY is not set. Set it, or set MAIL_OUTBOX_DIR to use the outbox."),
      );
    },
  };
}

function resendMailer(apiKey: string, from: string, fetchImpl: typeof fetch): Mailer {
  return {
    async send(email) {
      const res = await fetchImpl("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          from,
          to: email.to,
          subject: email.subject,
          html: email.html,
          text: email.text,
          headers: email.headers,
        }),
        // A hung request mustn't stall a whole alert run or a sign-in.
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) throw new Error(`Resend error ${res.status}: ${await res.text()}`);
      const body = (await res.json()) as { id?: string };
      return { id: body.id ?? "", via: "resend" };
    },
  };
}

/**
 * Development and test delivery: each email is a JSON file in the outbox, named so the newest
 * sorts last. Tests read magic links from here; nothing leaves the machine.
 */
function outboxMailer(dir: string, from: string): Mailer {
  let n = 0;
  return {
    async send(email) {
      await mkdir(dir, { recursive: true });
      const id = `${new Date().toISOString().replace(/[:.]/g, "-")}-${process.pid}-${n++}`;
      await writeFile(join(dir, `${id}.json`), JSON.stringify({ from, ...email }, null, 2));
      return { id, via: "outbox" };
    },
  };
}
