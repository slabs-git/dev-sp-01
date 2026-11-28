import { mkdtemp, readdir, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createMailer, escapeHtml, magicLinkEmail } from "../src/index.js";

const email = { to: "alex@example.com", subject: "Hi", html: "<p>Hi</p>", text: "Hi" };

describe("createMailer", () => {
  it("writes to the outbox without an API key", async () => {
    const dir = await mkdtemp(join(tmpdir(), "outbox-"));
    const mailer = createMailer({ apiKey: "", outboxDir: dir, from: "test <t@example.com>" });
    const r1 = await mailer.send(email);
    const r2 = await mailer.send({ ...email, subject: "Second" });
    expect(r1.via).toBe("outbox");
    const files = (await readdir(dir)).sort();
    expect(files).toEqual([`${r1.id}.json`, `${r2.id}.json`]);
    expect(JSON.parse(await readFile(join(dir, files[0]!), "utf8"))).toEqual({
      from: "test <t@example.com>",
      ...email,
    });
  });

  it("reads its defaults from the environment", async () => {
    const dir = await mkdtemp(join(tmpdir(), "outbox-env-"));
    const saved = { ...process.env };
    try {
      delete process.env.RESEND_API_KEY;
      process.env.MAIL_OUTBOX_DIR = dir;
      process.env.EMAIL_FROM = "env <env@example.com>";
      await createMailer().send(email);
      const [file] = await readdir(dir);
      const saved = JSON.parse(await readFile(join(dir, file!), "utf8")) as { from: string };
      expect(saved.from).toBe("env <env@example.com>");
      delete process.env.EMAIL_FROM;
      process.env.RESEND_API_KEY = "re_env";
      const fetchImpl = (() =>
        Promise.resolve(new Response('{"id":"x"}', { status: 200 }))) as unknown as typeof fetch;
      expect((await createMailer({ fetch: fetchImpl }).send(email)).via).toBe("resend");
    } finally {
      process.env = saved;
    }
  });

  it("posts to Resend with an API key", async () => {
    const calls: [string, RequestInit][] = [];
    const fetchImpl = ((url: string, init: RequestInit) => {
      calls.push([url, init]);
      return Promise.resolve(new Response(JSON.stringify({ id: "re_123" }), { status: 200 }));
    }) as unknown as typeof fetch;
    const r = await createMailer({ apiKey: "re_key", from: "a <a@b.c>", fetch: fetchImpl }).send({
      ...email,
      headers: { "List-Unsubscribe": "<https://x>" },
    });
    expect(r).toEqual({ id: "re_123", via: "resend" });
    const [url, init] = calls[0]!;
    expect(url).toBe("https://api.resend.com/emails");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer re_key");
    expect(JSON.parse(init.body as string)).toMatchObject({
      from: "a <a@b.c>",
      to: "alex@example.com",
      headers: { "List-Unsubscribe": "<https://x>" },
    });
  });

  it("throws on a Resend error", async () => {
    const fetchImpl = (() =>
      Promise.resolve(new Response("bad key", { status: 401 }))) as unknown as typeof fetch;
    await expect(createMailer({ apiKey: "x", fetch: fetchImpl }).send(email)).rejects.toThrow(
      "Resend error 401: bad key",
    );
  });

  it("handles a Resend reply without an id", async () => {
    const fetchImpl = (() =>
      Promise.resolve(new Response("{}", { status: 200 }))) as unknown as typeof fetch;
    expect(await createMailer({ apiKey: "x", fetch: fetchImpl }).send(email)).toEqual({
      id: "",
      via: "resend",
    });
  });
});

describe("templates", () => {
  it("builds a magic link email with the link in both parts, escaped in HTML", () => {
    const url = "https://samepath.io/api/auth/callback/resend?token=a&email=b%40c.com";
    const m = magicLinkEmail(url);
    expect(m.subject).toBe("Your samepath sign-in link");
    expect(m.text).toContain(url);
    expect(m.html).toContain(
      'href="https://samepath.io/api/auth/callback/resend?token=a&amp;email=b%40c.com"',
    );
    expect(escapeHtml(`<a href="x">&</a>`)).toBe("&lt;a href=&quot;x&quot;&gt;&amp;&lt;/a&gt;");
  });
});
