import type { Metadata } from "next";
import Link from "next/link";
import { Button } from "@samepath/ui";
import {
  getNotificationPrefs,
  listNotifications,
  NOTIFICATION_TYPES,
  type Notification,
  type NotificationType,
} from "@samepath/members";
import { membershipsFor } from "@samepath/employers";
import { vapidPublicKey } from "@samepath/ops";
import { db } from "@/lib/db";
import { requireUserId } from "@/lib/session";
import { markAllReadAction, savePrefsAction } from "./actions";
import { PushToggle } from "./PushToggle";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Notifications", robots: { index: false } };

type Props = { searchParams: Promise<{ saved?: string }> };

const MARK: Record<NotificationType, string> = {
  invite: "✉",
  invite_reply: "↩",
  matches: "★",
  saved_search: "⌕",
  saved_job: "◷",
  verification: "✓",
  account: "!",
  message: "✎",
  new_candidates: "★",
  team: "◎",
  staffing: "▤",
  applicant: "＋",
  application: "→",
};

function when(d: Date, now: Date) {
  const mins = Math.round((now.getTime() - d.getTime()) / 60_000);
  if (mins < 1) return "Just now";
  if (mins < 60) return `${String(mins)} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${String(hours)} h ago`;
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}

function group(list: Notification[], now: Date) {
  const day = 86_400_000;
  const today = list.filter((n) => now.getTime() - n.createdAt.getTime() < day);
  const week = list.filter(
    (n) =>
      now.getTime() - n.createdAt.getTime() >= day &&
      now.getTime() - n.createdAt.getTime() < 7 * day,
  );
  const earlier = list.filter((n) => now.getTime() - n.createdAt.getTime() >= 7 * day);
  return [
    { label: "Today", items: today },
    { label: "This week", items: week },
    { label: "Earlier", items: earlier },
  ].filter((g) => g.items.length);
}

export default async function NotificationsPage({ searchParams }: Props) {
  const userId = await requireUserId("/notifications");
  const sp = await searchParams;
  const [list, prefs, memberships] = await Promise.all([
    listNotifications(db(), userId),
    getNotificationPrefs(db(), userId),
    membershipsFor(db(), userId),
  ]);
  // The hiring-team types only make sense to people on a hiring team.
  const types = (Object.keys(NOTIFICATION_TYPES) as NotificationType[]).filter(
    (t) => memberships.length > 0 || !NOTIFICATION_TYPES[t].hiring,
  );
  const now = new Date();
  const unread = list.filter((n) => !n.read).length;
  const publicKey = vapidPublicKey();

  return (
    <div className="sw-container notif-page">
      <header className="page-head notif-head">
        <div>
          <h1 className="sw-h1">Notifications</h1>
          <p className="sw-muted">
            {unread ? `${String(unread)} unread` : "You’re all caught up."}
          </p>
        </div>
        {unread ? (
          <form action={markAllReadAction}>
            <Button type="submit" variant="secondary" size="sm">
              Mark all read
            </Button>
          </form>
        ) : null}
      </header>

      <div className="notif-layout">
        <section aria-label="Your notifications">
          {list.length ? (
            group(list, now).map((g) => (
              <div key={g.label} className="notif-group">
                <h2 className="sw-label">{g.label}</h2>
                <ul className="notif-list">
                  {g.items.map((n) => (
                    <li
                      key={n.id}
                      className={n.read ? "notif" : "notif is-unread"}
                      data-type={n.type}
                    >
                      <span className="notif-mark" aria-hidden="true">
                        {MARK[n.type]}
                      </span>
                      {/* A plain link: a full page load refreshes the bell's count, and nothing
                          prefetches (and so marks read) a notification before it's opened. */}
                      <a href={`/notifications/open/${n.id}`} className="notif-link">
                        <span className="notif-title">
                          {n.read ? null : <span className="sw-visually-hidden">Unread: </span>}
                          {n.title}
                        </span>
                        {n.body ? <span className="notif-body">{n.body}</span> : null}
                      </a>
                      <span className="notif-when sw-small">{when(n.createdAt, now)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ))
          ) : (
            <div className="empty-panel">
              <p className="sw-body-strong">Nothing yet.</p>
              <p className="sw-muted">
                We’ll tell you here when new jobs match your skills, when an employer invites you to
                apply, and when someone vouches for your work. Add skills to your{" "}
                <Link href="/profile">profile</Link> and save a <Link href="/jobs">search</Link> to
                get started.
              </p>
            </div>
          )}
        </section>

        <aside id="settings" className="side-panel notif-settings" aria-labelledby="settings-h">
          <h2 id="settings-h" className="side-title">
            Push notifications
          </h2>
          {publicKey ? (
            <PushToggle publicKey={publicKey} />
          ) : (
            <p className="sw-small sw-muted">
              Push isn’t switched on for this site yet. Everything still shows here.
            </p>
          )}
          <p className="sw-small sw-muted">
            {prefs.devices
              ? `On for ${String(prefs.devices)} ${prefs.devices === 1 ? "device" : "devices"}.`
              : "Not on for any device yet."}{" "}
            Pick what’s worth a buzz:
          </p>
          <form action={savePrefsAction} className="notif-types">
            <fieldset>
              <legend className="sw-visually-hidden">Push these</legend>
              {types.map((t) => (
                <label key={t} className="sp-check notif-type">
                  <input type="hidden" name="shown" value={t} />
                  <input
                    type="checkbox"
                    name="type"
                    value={t}
                    defaultChecked={!prefs.muted.includes(t)}
                    disabled={!NOTIFICATION_TYPES[t].mutable}
                  />
                  <span>
                    {NOTIFICATION_TYPES[t].label}
                    {NOTIFICATION_TYPES[t].mutable ? null : (
                      <span className="sw-small sw-muted"> (always on)</span>
                    )}
                  </span>
                </label>
              ))}
              <input type="hidden" name="type" value="account" />
            </fieldset>
            <div>
              <Button type="submit" variant="secondary" size="sm">
                Save
              </Button>
            </div>
            {sp.saved ? (
              <p className="sw-small" role="status">
                Saved.
              </p>
            ) : null}
          </form>
        </aside>
      </div>
    </div>
  );
}
