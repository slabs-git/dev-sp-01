import {
  applications,
  companies,
  jobs,
  notifications,
  savedJobs,
  sources,
  users,
} from "@samepath/db";
import { createTestDb } from "@samepath/db/testing";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  addBlock,
  getNotificationPrefs,
  isStrongMatch,
  listNotifications,
  markRead,
  notify,
  notifyInterviewsTomorrow,
  notifyNewMatches,
  notifySavedJobsClosed,
  pruneNotifications,
  removePushSubscriptions,
  savePushSubscription,
  setMutedTypes,
  unreadCount,
  type PushSender,
} from "../src/index.js";

const url = process.env.DATABASE_URL;
if (!url && process.env.CI) throw new Error("DATABASE_URL must be set in CI");
const testDb = url ? await createTestDb("notifications") : undefined;
afterAll(() => testDb?.close());

const NOW = new Date("2026-11-28T12:00:00Z");
const DAY = 86_400_000;
const sub = {
  endpoint: "https://fcm.googleapis.com/fcm/send/abc",
  keys: {
    p256dh:
      "BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM",
    auth: "tBHItJI5svbpez7KI4CCXg",
  },
};

describe.skipIf(!testDb)("notifications", () => {
  const db = testDb!.db;
  let alex: string;

  beforeEach(async () => {
    await db.execute(sql`truncate users, companies, sources, jobs, skills cascade`);
    const [a] = await db.insert(users).values({ email: "alex@example.com" }).returning();
    alex = a!.id;
  });

  it("stores, lists, counts and marks notifications read; repeats collapse", async () => {
    const n = await notify(db, {
      userId: alex,
      type: "invite",
      title: "Fernwood Labs invited you",
      url: "/jobs/1",
      dedupeKey: "invite:1",
    });
    expect(n).toMatchObject({ type: "invite", title: "Fernwood Labs invited you", read: false });
    expect(
      await notify(db, {
        userId: alex,
        type: "invite",
        title: "again",
        url: "/jobs/1",
        dedupeKey: "invite:1",
      }),
    ).toBeNull();
    await notify(db, {
      userId: alex,
      type: "account",
      title: "Photo removed",
      body: "x".repeat(400),
      url: "/profile",
    });
    expect(await unreadCount(db, alex)).toBe(2);
    const list = await listNotifications(db, alex);
    expect(list.map((x) => x.title)).toEqual(["Photo removed", "Fernwood Labs invited you"]);
    expect(list[0]?.body).toHaveLength(280);

    expect(await markRead(db, alex, [n!.id])).toBe(1);
    expect(await unreadCount(db, alex)).toBe(1);
    expect(await markRead(db, alex, ["nope"])).toBe(0);
    expect(await markRead(db, alex)).toBe(1);
    expect(await unreadCount(db, alex)).toBe(0);
  });

  it("refuses links that leave the site", async () => {
    await expect(
      notify(db, { userId: alex, type: "account", title: "x", url: "https://evil.example" }),
    ).rejects.toThrow("site path");
    await expect(
      notify(db, { userId: alex, type: "account", title: "x", url: "//evil.example" }),
    ).rejects.toThrow("site path");
  });

  it("pushes to subscribed devices unless the type is muted, and drops dead subscriptions", async () => {
    expect(await savePushSubscription(db, alex, sub)).toBe(true);
    expect(
      await savePushSubscription(db, alex, { ...sub, endpoint: "http://insecure.example" }),
    ).toBe(false);
    expect(
      await savePushSubscription(db, alex, { ...sub, endpoint: "https://internal.example/hook" }),
    ).toBe(false);
    expect(
      await savePushSubscription(db, alex, {
        ...sub,
        endpoint: "https://fcm.googleapis.com.evil.example/x",
      }),
    ).toBe(false);
    expect(await savePushSubscription(db, alex, { ...sub, endpoint: "not a url" })).toBe(false);
    expect(
      await savePushSubscription(db, alex, { ...sub, keys: { p256dh: "<script>", auth: "x" } }),
    ).toBe(false);
    expect(await getNotificationPrefs(db, alex)).toEqual({ muted: [], devices: 1 });

    const push = vi.fn<PushSender>().mockResolvedValue(true);
    await notify(
      db,
      { userId: alex, type: "matches", title: "3 new jobs match your skills", url: "/" },
      { push },
    );
    expect(push).toHaveBeenCalledWith(
      expect.objectContaining({ endpoint: sub.endpoint }),
      expect.objectContaining({ title: "3 new jobs match your skills", url: "/" }),
    );

    await setMutedTypes(db, alex, ["matches", "account", "bogus"]);
    expect((await getNotificationPrefs(db, alex)).muted).toEqual(["matches"]);
    push.mockClear();
    await notify(db, { userId: alex, type: "matches", title: "muted", url: "/" }, { push });
    expect(push).not.toHaveBeenCalled();
    // Still stored in-app.
    expect(await unreadCount(db, alex)).toBe(2);

    const gone = vi.fn<PushSender>().mockResolvedValue(false);
    await notify(
      db,
      { userId: alex, type: "account", title: "Photo removed", url: "/profile" },
      { push: gone },
    );
    expect((await getNotificationPrefs(db, alex)).devices).toBe(0);

    const broken = vi.fn<PushSender>().mockRejectedValue(new Error("network"));
    await savePushSubscription(db, alex, sub);
    const err = vi.spyOn(console, "error").mockImplementation(() => undefined);
    await notify(
      db,
      { userId: alex, type: "account", title: "Still stored", url: "/profile" },
      { push: broken },
    );
    expect(err).toHaveBeenCalled();
    err.mockRestore();
    await removePushSubscriptions(db, alex, sub.endpoint);
    expect((await getNotificationPrefs(db, alex)).devices).toBe(0);
    await savePushSubscription(db, alex, sub);
    await removePushSubscriptions(db, alex);
    expect((await getNotificationPrefs(db, alex)).devices).toBe(0);
  });

  it("prunes read notifications after 90 days", async () => {
    await notify(db, { userId: alex, type: "account", title: "old", url: "/" });
    await db
      .update(notifications)
      .set({ createdAt: new Date(NOW.getTime() - 100 * DAY), readAt: NOW });
    await notify(db, { userId: alex, type: "account", title: "new", url: "/" });
    expect(await pruneNotifications(db, NOW)).toBe(1);
    expect((await listNotifications(db, alex)).map((x) => x.title)).toEqual(["new"]);
  });

  it("tells people once a day about new jobs that match their skills, and when saved jobs close", async () => {
    await addBlock(db, alex, { title: "Engineer", skills: "Go, PostgreSQL, Kafka" });
    const [other] = await db.insert(users).values({ email: "kim@example.com" }).returning();
    await addBlock(db, other!.id, { title: "Designer", skills: "Figma" });
    const [c] = await db
      .insert(companies)
      .values({ name: "Fernwood", domain: "fernwood.example" })
      .returning();
    const [s] = await db
      .insert(sources)
      .values({ kind: "ats", name: "gh:fernwood", companyId: c!.id })
      .returning();
    const job = (n: number, text: string, extra: Partial<typeof jobs.$inferInsert> = {}) => ({
      companyId: c!.id,
      sourceId: s!.id,
      externalId: String(n),
      title: "Backend Engineer",
      normalizedTitle: "backend engineer",
      descriptionHtml: "",
      descriptionText: text,
      fingerprint: `fp${String(n)}`,
      applyUrl: "https://fernwood.example/jobs",
      firstSeenAt: new Date(NOW.getTime() - 3600_000),
      ...extra,
    });
    const [j1] = await db
      .insert(jobs)
      .values([
        job(1, "Go and Kafka on PostgreSQL."),
        job(2, "Go, Rust, Java, Scala and Kafka."),
        job(3, "Go and Kafka, but last week.", { firstSeenAt: new Date(NOW.getTime() - 3 * DAY) }),
        job(4, "No skills named."),
      ])
      .returning();

    expect(await notifyNewMatches(db, { now: NOW })).toBe(1);
    expect(await notifyNewMatches(db, { now: NOW })).toBe(0);
    expect((await listNotifications(db, alex))[0]).toMatchObject({
      type: "matches",
      title: "A new job matches your skills",
      url: "/?feed=for-you",
    });
    expect(await listNotifications(db, other!.id)).toEqual([]);

    await db.insert(savedJobs).values({ userId: alex, jobId: j1!.id });
    await db.update(jobs).set({ closedAt: NOW }).where(eq(jobs.id, j1!.id));
    expect(await notifySavedJobsClosed(db, { now: NOW })).toBe(1);
    expect(await notifySavedJobsClosed(db, { now: NOW })).toBe(0);
    expect((await listNotifications(db, alex))[0]?.title).toBe(
      "A job you saved closed: Backend Engineer",
    );
  });

  it("reminds people the day before an interview on an open application", async () => {
    const [c] = await db
      .insert(companies)
      .values({ name: "Fernwood Labs", domain: "fernwood.example" })
      .returning();
    const [s] = await db
      .insert(sources)
      .values({ kind: "ats", name: "gh:fern", companyId: c!.id })
      .returning();
    const job = (n: number) => ({
      companyId: c!.id,
      sourceId: s!.id,
      externalId: `iv${String(n)}`,
      title: `Role ${String(n)}`,
      normalizedTitle: `role ${String(n)}`,
      descriptionHtml: "",
      descriptionText: "",
      fingerprint: `iv${String(n)}`,
      applyUrl: "https://fernwood.example/jobs",
    });
    const [j1, j2, j3] = await db
      .insert(jobs)
      .values([job(1), job(2), job(3)])
      .returning();
    // NOW is Nov 28, 4 AM in Pacific, so tomorrow there is Nov 29.
    await db.insert(applications).values([
      { userId: alex, jobId: j1!.id, stage: "interviewing", interviewOn: "2026-11-29" },
      { userId: alex, jobId: j2!.id, stage: "rejected", interviewOn: "2026-11-29" },
      { userId: alex, jobId: j3!.id, stage: "interviewing", interviewOn: "2026-11-30" },
    ]);
    expect(await notifyInterviewsTomorrow(db, { now: NOW })).toBe(1);
    expect(await notifyInterviewsTomorrow(db, { now: NOW })).toBe(0);
    expect((await listNotifications(db, alex))[0]).toMatchObject({
      type: "application",
      title: "Interview tomorrow: Role 1 at Fernwood Labs",
      url: `/jobs/${j1!.id}`,
    });
    // The next morning it's the other interview's turn.
    expect(await notifyInterviewsTomorrow(db, { now: new Date(NOW.getTime() + DAY) })).toBe(1);
  });

  it("needs two shared skills and half the listing for a strong match", () => {
    const mine = new Set(["go", "kafka"]);
    expect(isStrongMatch(["go", "kafka", "postgresql"], mine)).toBe(true);
    expect(isStrongMatch(["go", "kafka", "rust", "java", "scala"], mine)).toBe(false);
    expect(isStrongMatch(["go"], mine)).toBe(false);
  });
});
