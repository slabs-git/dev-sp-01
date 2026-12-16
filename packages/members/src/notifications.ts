/**
 * Notifications: one place every part of samepath tells a person something happened. Each one is
 * stored for the in-app bell and list, and sent as web push to people who turned push on and
 * haven't muted that type. Repeats collapse by `dedupeKey`, so a busy day is one notification,
 * not twenty.
 */
import { notificationPrefs, notifications, pushSubscriptions, type Db } from "@samepath/db";
import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";

export const NOTIFICATION_TYPES = {
  invite: { label: "Employers inviting you to apply", mutable: true, hiring: false },
  message: { label: "Messages about roles", mutable: true, hiring: false },
  matches: { label: "New jobs that match your skills", mutable: true, hiring: false },
  saved_search: { label: "New jobs for your saved searches", mutable: true, hiring: false },
  saved_job: { label: "Changes to jobs you saved", mutable: true, hiring: false },
  verification: { label: "Verifications and vouches", mutable: true, hiring: false },
  application: { label: "Updates on your applications", mutable: true, hiring: false },
  // For people on a hiring team.
  invite_reply: { label: "Replies to invites you sent", mutable: true, hiring: true },
  applicant: { label: "People applying to your roles", mutable: true, hiring: true },
  new_candidates: { label: "New candidates matching your roles", mutable: true, hiring: true },
  team: { label: "Your team’s notes and votes on candidates", mutable: true, hiring: true },
  staffing: { label: "Staffing needs waiting on you", mutable: true, hiring: true },
  account: { label: "Account notices", mutable: false, hiring: false },
} as const;
export type NotificationType = keyof typeof NOTIFICATION_TYPES;

export interface NotificationInput {
  userId: string;
  type: NotificationType;
  title: string;
  body?: string | null;
  /** A path on this site. */
  url: string;
  dedupeKey?: string;
}

export interface Notification {
  id: string;
  type: NotificationType;
  title: string;
  body: string | null;
  url: string;
  createdAt: Date;
  read: boolean;
}

/** Sends one push message to one subscription. Returns false when the subscription is gone. */
export type PushSender = (
  sub: { endpoint: string; p256dh: string; auth: string },
  payload: { title: string; body: string; url: string; tag: string },
) => Promise<boolean>;

/** Store a notification and push it. Returns null when it's a repeat of one already sent. */
export async function notify(
  db: Db,
  input: NotificationInput,
  opts: { push?: PushSender | null } = {},
): Promise<Notification | null> {
  if (!input.url.startsWith("/") || input.url.startsWith("//"))
    throw new Error("notification url must be a site path");
  const [row] = await db
    .insert(notifications)
    .values({
      userId: input.userId,
      type: input.type,
      title: input.title.slice(0, 140),
      body: input.body?.slice(0, 280) ?? null,
      url: input.url,
      dedupeKey: input.dedupeKey ?? null,
    })
    .onConflictDoNothing()
    .returning();
  if (!row) return null;
  if (opts.push)
    await pushTo(
      db,
      input.userId,
      input.type,
      { title: row.title, body: row.body ?? "", url: row.url, tag: input.dedupeKey ?? row.id },
      opts.push,
    );
  return toNotification(row);
}

const toNotification = (r: typeof notifications.$inferSelect): Notification => ({
  id: r.id,
  type: r.type as NotificationType,
  title: r.title,
  body: r.body,
  url: r.url,
  createdAt: r.createdAt,
  read: !!r.readAt,
});

async function pushTo(
  db: Db,
  userId: string,
  type: NotificationType,
  payload: Parameters<PushSender>[1],
  send: PushSender,
) {
  const prefs = await getNotificationPrefs(db, userId);
  if (prefs.muted.includes(type)) return;
  const subs = await db
    .select()
    .from(pushSubscriptions)
    .where(eq(pushSubscriptions.userId, userId));
  for (const sub of subs) {
    try {
      // A subscription the browser revoked is removed, so we stop trying it.
      if (!(await send(sub, payload)))
        await db.delete(pushSubscriptions).where(eq(pushSubscriptions.id, sub.id));
    } catch (err) {
      console.error("push failed:", err);
    }
  }
}

export async function listNotifications(
  db: Db,
  userId: string,
  { limit = 50 } = {},
): Promise<Notification[]> {
  const rows = await db
    .select()
    .from(notifications)
    .where(eq(notifications.userId, userId))
    .orderBy(desc(notifications.createdAt))
    .limit(limit);
  return rows.map(toNotification);
}

export async function unreadCount(db: Db, userId: string): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(notifications)
    .where(and(eq(notifications.userId, userId), isNull(notifications.readAt)));
  return row?.n ?? 0;
}

/** Mark one (by id) or all of a person's notifications read. */
export async function markRead(
  db: Db,
  userId: string,
  ids?: string[],
  now = new Date(),
): Promise<number> {
  const valid = ids?.filter((id) => /^[0-9a-f-]{36}$/i.test(id));
  if (ids && !valid?.length) return 0;
  const rows = await db
    .update(notifications)
    .set({ readAt: now })
    .where(
      and(
        eq(notifications.userId, userId),
        isNull(notifications.readAt),
        valid ? inArray(notifications.id, valid) : undefined,
      ),
    )
    .returning({ id: notifications.id });
  return rows.length;
}

/** Old read notifications are cleared after 90 days (worker). */
export async function pruneNotifications(db: Db, now = new Date()): Promise<number> {
  const cutoff = new Date(now.getTime() - 90 * 86_400_000);
  const rows = await db
    .delete(notifications)
    .where(
      sql`${notifications.readAt} is not null and ${notifications.createdAt} < ${cutoff.toISOString()}::timestamptz`,
    )
    .returning({ id: notifications.id });
  return rows.length;
}

// --- Preferences and push subscriptions -------------------------------------------------------

export async function getNotificationPrefs(
  db: Db,
  userId: string,
): Promise<{ muted: NotificationType[]; devices: number }> {
  const [prefs] = await db
    .select({ muted: notificationPrefs.muted })
    .from(notificationPrefs)
    .where(eq(notificationPrefs.userId, userId));
  const [devices] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(pushSubscriptions)
    .where(eq(pushSubscriptions.userId, userId));
  return { muted: (prefs?.muted ?? []) as NotificationType[], devices: devices?.n ?? 0 };
}

/** Save which types are muted for push. Account notices can't be muted. */
export async function setMutedTypes(db: Db, userId: string, muted: string[]): Promise<void> {
  const clean = [...new Set(muted)].filter(
    (t): t is NotificationType =>
      t in NOTIFICATION_TYPES && NOTIFICATION_TYPES[t as NotificationType].mutable,
  );
  await db
    .insert(notificationPrefs)
    .values({ userId, muted: clean })
    .onConflictDoUpdate({
      target: notificationPrefs.userId,
      set: { muted: clean, updatedAt: new Date() },
    });
}

export interface PushSubscriptionInput {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

/**
 * Browser push services. Endpoints come from the browser, but a user can post any URL, and the
 * server later POSTs to it: only the real push services are accepted.
 */
const PUSH_HOSTS = [
  /^fcm\.googleapis\.com$/, // Chrome, Edge (Chromium), Opera, Samsung
  /^updates\.push\.services\.mozilla\.com$/, // Firefox
  /^(?:[a-z0-9-]+\.)*push\.apple\.com$/, // Safari
  /^(?:[a-z0-9-]+\.)*notify\.windows\.com$/, // legacy Edge
];

/** Save a browser's push subscription. Only https endpoints on known push services are accepted. */
export async function savePushSubscription(
  db: Db,
  userId: string,
  sub: PushSubscriptionInput,
): Promise<boolean> {
  let url: URL;
  try {
    url = new URL(sub.endpoint);
  } catch {
    return false;
  }
  const key = /^[A-Za-z0-9_-]{16,200}={0,2}$/;
  if (
    url.protocol !== "https:" ||
    url.port !== "" ||
    !PUSH_HOSTS.some((host) => host.test(url.hostname)) ||
    !key.test(sub.keys.p256dh) ||
    !key.test(sub.keys.auth)
  )
    return false;
  await db
    .insert(pushSubscriptions)
    .values({ userId, endpoint: sub.endpoint, p256dh: sub.keys.p256dh, auth: sub.keys.auth })
    .onConflictDoUpdate({
      target: pushSubscriptions.endpoint,
      set: { userId, p256dh: sub.keys.p256dh, auth: sub.keys.auth },
    });
  return true;
}

export async function removePushSubscriptions(
  db: Db,
  userId: string,
  endpoint?: string,
): Promise<void> {
  await db
    .delete(pushSubscriptions)
    .where(
      and(
        eq(pushSubscriptions.userId, userId),
        endpoint ? eq(pushSubscriptions.endpoint, endpoint) : undefined,
      ),
    );
}
