import { mkdtemp, readdir, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  alertDigestEmail,
  createMailer,
  escapeHtml,
  inviteToApplyEmail,
  magicLinkEmail,
  newCandidatesEmail,
  newMessageEmail,
  teamInviteEmail,
  vouchRequestEmail,
  workEmailVerificationEmail,
} from "../src/index.js";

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

  it("refuses to send in production without an API key or an explicit outbox", async () => {
    const saved = { ...process.env };
    try {
      delete process.env.RESEND_API_KEY;
      delete process.env.MAIL_OUTBOX_DIR;
      process.env.NODE_ENV = "production";
      await expect(createMailer().send(email)).rejects.toThrow(/RESEND_API_KEY is not set/);
      const dir = await mkdtemp(join(tmpdir(), "outbox-prod-"));
      process.env.MAIL_OUTBOX_DIR = dir;
      expect((await createMailer().send(email)).via).toBe("outbox");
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

describe("alertDigestEmail", () => {
  const job = (n: number) => ({
    title: `Engineer ${n} <&>`,
    company: "Acme",
    location: n % 2 ? "Remote" : null,
    salary: n % 2 ? "$150K – $180K a year" : null,
    url: `https://samepath.io/jobs/${n}`,
  });
  const base = {
    label: "engineer · Remote",
    frequency: "daily" as const,
    searchUrl: "https://samepath.io/jobs?q=engineer",
    manageUrl: "https://samepath.io/saved?tab=searches",
    unsubscribeUrl: "https://samepath.io/alerts/unsubscribe?id=1&sig=x",
  };

  it("lists the jobs, escapes them, and links to the rest", () => {
    const m = alertDigestEmail({ ...base, jobs: [job(1), job(2)], total: 12 });
    expect(m.subject).toBe("12 new jobs: engineer · Remote");
    expect(m.html).toContain("12 new jobs since yesterday");
    expect(m.html).toContain("Engineer 1 &lt;&amp;&gt;");
    expect(m.html).toContain("See all 12");
    expect(m.html).toContain("Pay not listed");
    expect(m.text).toContain("Unsubscribe: https://samepath.io/alerts/unsubscribe?id=1&sig=x");
    expect(m.text).toContain("Acme · Remote");
  });

  it("handles a single job, weekly, with nothing more to see", () => {
    const m = alertDigestEmail({ ...base, frequency: "weekly", jobs: [job(1)], total: 1 });
    expect(m.subject).toBe("1 new job: engineer · Remote");
    expect(m.html).toContain("1 new job this week");
    expect(m.html).toContain("Open this search");
    expect(m.text).toContain("Open this search: https://samepath.io/jobs?q=engineer");
  });
});

describe("verification emails", () => {
  it("asks a work address to confirm, saying the address stays private", () => {
    const m = workEmailVerificationEmail({
      url: "https://samepath.io/verify/abc",
      ownerName: "Alex <b>",
      block: { title: "Support Lead", org: "Acme" },
      domain: "acme.com",
    });
    expect(m.subject).toBe("Confirm your acme.com address for samepath");
    expect(m.html).toContain("Alex &lt;b&gt;");
    expect(m.html).toContain("“Support Lead at Acme”");
    expect(m.html).toContain("https://samepath.io/verify/abc");
    expect(m.text).toContain("never shown");
  });

  it("asks someone to vouch without needing an account", () => {
    const m = vouchRequestEmail({
      url: "https://samepath.io/verify/xyz",
      ownerName: "Alex",
      block: { title: "Community garden app", org: null },
      relationship: "a client of theirs",
    });
    expect(m.subject).toBe("Alex asked you to vouch for their work");
    expect(m.html).toContain("listed you as a client of theirs for");
    expect(m.html).toContain("“Community garden app”");
    expect(m.text).toContain("don't need an account");
  });
});

describe("invite email", () => {
  it("names the company and role, quotes the note safely, and says what stays private", () => {
    const m = inviteToApplyEmail({
      url: "https://samepath.io/jobs/1",
      firstName: "Ren",
      companyName: "Fernwood <Labs>",
      jobTitle: "Data Engineer",
      note: "Loved your <b>pipeline</b> work",
      profileUrl: "https://samepath.io/profile",
    });
    expect(m.subject).toBe("Fernwood <Labs> invited you to apply: Data Engineer");
    expect(m.html).toContain("Fernwood &lt;Labs&gt;");
    expect(m.html).toContain("Loved your &lt;b&gt;pipeline&lt;/b&gt; work");
    expect(m.text).toContain("haven't seen your email address or salary floor");
    const bare = inviteToApplyEmail({
      url: "u",
      firstName: null,
      companyName: "C",
      jobTitle: "J",
      note: null,
      profileUrl: "p",
    });
    expect(bare.html).not.toContain("blockquote");
    expect(bare.text.startsWith("C would like you to apply\n\nHi, C")).toBe(true);
    expect(bare.text).not.toContain("interested");
    const withReply = inviteToApplyEmail({
      url: "u",
      firstName: null,
      companyName: "C",
      jobTitle: "J",
      note: null,
      profileUrl: "p",
      replyUrl: "https://samepath.io/invitations/1",
    });
    expect(withReply.html).toContain("Reply that you’re interested");
    expect(withReply.text).toContain("https://samepath.io/invitations/1");
  });

  it("writes a new-message email for each side without leaking markup", () => {
    const base = {
      url: "https://samepath.io/invitations/1",
      jobTitle: "Data Engineer",
      body: "Does <Thursday> work?\nAny time after 2.",
      settingsUrl: "https://samepath.io/notifications",
    };
    const toCandidate = newMessageEmail({
      ...base,
      senderName: "Dana at Fernwood Labs",
      toCandidate: true,
    });
    expect(toCandidate.subject).toBe(
      "Dana at Fernwood Labs sent you a message about Data Engineer",
    );
    expect(toCandidate.html).toContain("Does &lt;Thursday&gt; work?");
    expect(toCandidate.html).toContain("They can’t see your email address.");
    expect(toCandidate.text).toContain("They can't see your email address.");
    const toTeam = newMessageEmail({ ...base, senderName: "Mae R.", toCandidate: false });
    expect(toTeam.text).toContain("stays private unless they apply");
    expect(toTeam.text).toContain("https://samepath.io/invitations/1");
  });

  it("invites teammates as recruiters or as hiring managers for named roles", () => {
    const hm = teamInviteEmail({
      url: "https://samepath.io/employers/join/t",
      companyName: "Fernwood Labs",
      inviterName: "Jordan Lee",
      role: "hiring_manager",
      jobTitles: ["Senior <Backend> Engineer"],
      days: 14,
    });
    expect(hm.subject).toBe(
      "Jordan Lee asked you to review candidates for Senior <Backend> Engineer",
    );
    expect(hm.html).toContain("<strong>Senior &lt;Backend&gt; Engineer</strong>");
    expect(hm.text).toContain("thumbs up or down");
    expect(hm.text).toContain("(14 days)");
    const two = teamInviteEmail({
      url: "u",
      companyName: "Fernwood Labs",
      inviterName: "Jordan Lee",
      role: "hiring_manager",
      jobTitles: ["A", "B"],
      days: 14,
    });
    expect(two.subject).toBe("Jordan Lee invited you to Fernwood Labs’s hiring team on samepath");
    expect(two.text).toContain("review candidates for A, B.");
    const rec = teamInviteEmail({
      url: "u",
      companyName: "Fernwood Labs",
      inviterName: null,
      role: "recruiter",
      jobTitles: [],
      days: 14,
    });
    expect(rec.subject).toBe(
      "Someone at Fernwood Labs invited you to Fernwood Labs’s hiring team on samepath",
    );
    expect(rec.html).toContain("help run hiring for Fernwood Labs");
  });

  it("summarises new strong matches per role", () => {
    const one = newCandidatesEmail({
      firstName: "Jordan",
      companyName: "Fernwood Labs",
      roles: [{ title: "Data <Engineer>", count: 1, url: "https://samepath.io/employers/jobs/1" }],
      settingsUrl: "https://samepath.io/notifications",
    });
    expect(one.subject).toBe("1 new strong match for Data <Engineer>");
    expect(one.html).toContain("Data &lt;Engineer&gt;");
    expect(one.text).toContain("Hi Jordan, these people are open to work");
    expect(one.text).toContain("your listing names");
    const many = newCandidatesEmail({
      firstName: null,
      companyName: "Fernwood Labs",
      roles: [
        { title: "A", count: 2, url: "u1" },
        { title: "B", count: 3, url: "u2" },
      ],
      settingsUrl: "s",
    });
    expect(many.subject).toBe("5 new strong matches across 2 roles at Fernwood Labs");
    expect(many.text).toContain("A: 2 new strong matches\nu1");
    expect(many.text).toContain("Hi, these people");
    expect(many.text).toContain("Turn these off: s");
  });
});
