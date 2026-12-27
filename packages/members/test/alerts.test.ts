import { companies, hiddenCompanies, jobs, savedSearches, sources, users } from "@samepath/db";
import { createTestDb } from "@samepath/db/testing";
import type { Email, Mailer } from "@samepath/email";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import {
  runAlerts,
  unsubscribeSearch,
  unsubscribeSignature,
  unsubscribeUrl,
  verifyUnsubscribe,
} from "../src/index.js";

const url = process.env.DATABASE_URL;
if (!url && process.env.CI) throw new Error("DATABASE_URL must be set in CI");
const testDb = url ? await createTestDb("alerts") : undefined;
afterAll(() => testDb?.close());

const NOW = new Date("2026-11-28T14:00:00Z");
const hoursAgo = (h: number) => new Date(NOW.getTime() - h * 3_600_000);
const SECRET = "test-secret";
const SITE = "https://samepath.example";

function captureMailer() {
  const sent: Email[] = [];
  const mailer: Mailer = {
    send: (e) => (
      sent.push(e),
      Promise.resolve({ id: String(sent.length), via: "outbox" as const })
    ),
  };
  return { sent, mailer };
}

describe.skipIf(!testDb)("runAlerts", () => {
  const db = testDb!.db;
  let alex: string;

  beforeEach(async () => {
    await db.execute(sql`truncate users, companies, sources, jobs cascade`);
    const [a] = await db.insert(users).values({ email: "alex@example.com" }).returning();
    alex = a!.id;
    const [c] = await db
      .insert(companies)
      .values({ name: "Acme", domain: "acme.example" })
      .returning();
    const [s] = await db
      .insert(sources)
      .values({ kind: "ats", name: "greenhouse:acme", companyId: c!.id })
      .returning();
    const job = (
      n: number,
      title: string,
      firstSeenHoursAgo: number,
      extra: Partial<typeof jobs.$inferInsert> = {},
    ) => ({
      companyId: c!.id,
      sourceId: s!.id,
      externalId: String(n),
      title,
      normalizedTitle: title.toLowerCase(),
      descriptionHtml: "",
      descriptionText: title,
      applyUrl: "https://acme.example/apply",
      fingerprint: `fp${n}`,
      postedAt: hoursAgo(firstSeenHoursAgo),
      firstSeenAt: hoursAgo(firstSeenHoursAgo),
      ...extra,
    });
    await db.insert(jobs).values([
      job(1, "Backend Engineer", 2, {
        location: "Remote",
        remoteType: "remote",
        salaryMin: 150000,
        salaryMax: 180000,
        salaryCurrency: "USD",
        salaryPeriod: "year",
      }),
      job(2, "Frontend Engineer", 5, { location: "Austin, TX" }),
      job(3, "Platform Engineer", 30),
      job(4, "Data Analyst", 1),
      job(5, "Closed Engineer", 1, { closedAt: hoursAgo(0.5) }),
    ]);
  });

  const addSearch = async (
    q: string,
    frequency: "daily" | "weekly" | "none",
    lastAlertedHoursAgo: number | null,
  ) => {
    const [row] = await db
      .insert(savedSearches)
      .values({
        userId: alex,
        queryJson: { q },
        alertFrequency: frequency,
        lastAlertedAt: lastAlertedHoursAgo === null ? null : hoursAgo(lastAlertedHoursAgo),
        createdAt: hoursAgo(48),
      })
      .returning();
    return row!;
  };

  it("emails the open jobs first seen since the last alert, newest first, and moves the window", async () => {
    const search = await addSearch("engineer", "daily", 24);
    const { sent, mailer } = captureMailer();
    expect(
      await runAlerts(db, "daily", { mailer, siteUrl: SITE, secret: SECRET, now: NOW }),
    ).toEqual({ due: 1, sent: 1, empty: 0, failed: 0 });
    expect(sent).toHaveLength(1);
    const mail = sent[0]!;
    expect(mail.to).toBe("alex@example.com");
    expect(mail.subject).toBe("2 new jobs: engineer");
    expect(mail.text).toMatch(/Backend Engineer[\s\S]*Frontend Engineer/);
    expect(mail.text).not.toContain("Platform Engineer"); // seen before the last alert
    expect(mail.text).not.toContain("Closed Engineer");
    expect(mail.text).toContain("$150K – $180K a year");
    expect(mail.text).toMatch(new RegExp(`${SITE}/jobs/[0-9a-f-]{36}/backend-engineer-acme`));
    expect(mail.headers?.["List-Unsubscribe"]).toBe(
      `<${SITE}/api/alerts/unsubscribe?id=${search.id}&sig=${unsubscribeSignature(search.id, SECRET)}>`,
    );
    expect(mail.headers?.["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click");
    const [after] = await db.select().from(savedSearches).where(eq(savedSearches.id, search.id));
    expect(after?.lastAlertedAt).toEqual(NOW);

    // Running again straight away sends nothing: the search isn't due.
    expect(
      await runAlerts(db, "daily", { mailer, siteUrl: SITE, secret: SECRET, now: NOW }),
    ).toEqual({ due: 0, sent: 0, empty: 0, failed: 0 });
  });

  it("leaves out companies the member hid", async () => {
    await addSearch("engineer", "daily", 24);
    const [acme] = await db.select({ id: companies.id }).from(companies);
    await db.insert(hiddenCompanies).values({ userId: alex, companyId: acme!.id });
    const { sent, mailer } = captureMailer();
    expect(
      await runAlerts(db, "daily", { mailer, siteUrl: SITE, secret: SECRET, now: NOW }),
    ).toEqual({ due: 1, sent: 0, empty: 1, failed: 0 });
    expect(sent).toHaveLength(0);
  });

  it("skips searches that aren't due, are off, or belong to another frequency", async () => {
    await addSearch("engineer", "daily", 10); // alerted 10 h ago
    await addSearch("engineer", "none", null);
    await addSearch("engineer", "weekly", 24); // weekly, only a day old
    const { sent, mailer } = captureMailer();
    expect(
      await runAlerts(db, "daily", { mailer, siteUrl: SITE, secret: SECRET, now: NOW }),
    ).toMatchObject({ due: 0 });
    expect(
      await runAlerts(db, "weekly", { mailer, siteUrl: SITE, secret: SECRET, now: NOW }),
    ).toMatchObject({ due: 0 });
    expect(sent).toHaveLength(0);
  });

  it("uses the creation time when a search was never alerted, and sends nothing when nothing is new", async () => {
    const fresh = await addSearch("analyst", "weekly", null);
    const quiet = await addSearch("designer", "weekly", 24 * 7);
    const { sent, mailer } = captureMailer();
    expect(
      await runAlerts(db, "weekly", { mailer, siteUrl: SITE, secret: SECRET, now: NOW }),
    ).toEqual({ due: 2, sent: 1, empty: 1, failed: 0 });
    expect(sent[0]?.subject).toBe("1 new job: analyst");
    const rows = await db.select().from(savedSearches);
    expect(rows.find((r) => r.id === fresh.id)?.lastAlertedAt).toEqual(NOW);
    expect(rows.find((r) => r.id === quiet.id)?.lastAlertedAt).toEqual(NOW);
  });

  it("skips deleted users, and retries a search whose email failed", async () => {
    const search = await addSearch("engineer", "daily", 24);
    const failing: Mailer = { send: () => Promise.reject(new Error("smtp down")) };
    const original = console.error;
    console.error = () => undefined;
    try {
      expect(
        await runAlerts(db, "daily", { mailer: failing, siteUrl: SITE, secret: SECRET, now: NOW }),
      ).toMatchObject({ due: 1, failed: 1 });
    } finally {
      console.error = original;
    }
    const [after] = await db.select().from(savedSearches).where(eq(savedSearches.id, search.id));
    expect(after?.lastAlertedAt).toEqual(hoursAgo(24));

    await db.update(users).set({ deletedAt: NOW }).where(eq(users.id, alex));
    const { mailer } = captureMailer();
    expect(
      await runAlerts(db, "daily", { mailer, siteUrl: SITE, secret: SECRET, now: NOW }),
    ).toMatchObject({ due: 0 });
  });

  it("sends once when two runs overlap", async () => {
    await addSearch("engineer", "daily", 24);
    const { sent, mailer: capture } = captureMailer();
    // A slow send, so the second run looks for due searches while the first is still sending.
    const mailer: Mailer = {
      send: async (email) => {
        await new Promise((resolve) => setTimeout(resolve, 100));
        return capture.send(email);
      },
    };
    const run = () => runAlerts(db, "daily", { mailer, siteUrl: SITE, secret: SECRET, now: NOW });
    const results = await Promise.all([run(), run()]);
    expect(sent).toHaveLength(1);
    expect(results.reduce((n, r) => n + r.sent, 0)).toBe(1);
  });

  it("caps an email at 10 jobs and links to the rest", async () => {
    const [c] = await db.select().from(companies);
    const [s] = await db.select().from(sources);
    await db.insert(jobs).values(
      Array.from({ length: 12 }, (_, i) => ({
        companyId: c!.id,
        sourceId: s!.id,
        externalId: `bulk-${i}`,
        title: `Bulk Engineer ${i}`,
        normalizedTitle: `bulk engineer ${i}`,
        descriptionHtml: "",
        descriptionText: "engineer",
        applyUrl: "https://acme.example/apply",
        fingerprint: `bulk-${i}`,
        firstSeenAt: hoursAgo(3),
      })),
    );
    await addSearch("engineer", "daily", 24);
    const { sent, mailer } = captureMailer();
    await runAlerts(db, "daily", { mailer, siteUrl: SITE, secret: SECRET, now: NOW });
    expect(sent[0]?.subject).toBe("14 new jobs: engineer");
    expect(sent[0]?.text.match(/\/jobs\/[0-9a-f-]{36}\//g)).toHaveLength(10);
    expect(sent[0]?.text).toContain(`See all 14: ${SITE}/jobs?q=engineer&sort=newest`);
  });

  it("unsubscribes by id, keeping the search saved", async () => {
    const search = await addSearch("engineer", "daily", 24);
    expect(await unsubscribeSearch(db, search.id)).toBe(true);
    expect(await unsubscribeSearch(db, "nope")).toBe(false);
    expect(await unsubscribeSearch(db, "00000000-0000-4000-8000-000000000000")).toBe(false);
    const [after] = await db.select().from(savedSearches).where(eq(savedSearches.id, search.id));
    expect(after?.alertFrequency).toBe("none");
  });
});

describe("unsubscribe signatures", () => {
  it("verify only for the same id and secret", () => {
    const sig = unsubscribeSignature("abc", SECRET);
    expect(sig).toHaveLength(32);
    expect(verifyUnsubscribe("abc", sig, SECRET)).toBe(true);
    expect(verifyUnsubscribe("abd", sig, SECRET)).toBe(false);
    expect(verifyUnsubscribe("abc", sig, "other")).toBe(false);
    expect(verifyUnsubscribe("abc", "short", SECRET)).toBe(false);
    expect(unsubscribeUrl(SITE, "abc", SECRET)).toBe(
      `${SITE}/alerts/unsubscribe?id=abc&sig=${sig}`,
    );
  });
});
