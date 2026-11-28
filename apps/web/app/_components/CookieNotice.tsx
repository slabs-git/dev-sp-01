"use client";

import Link from "next/link";
import { useSyncExternalStore } from "react";

const KEY = "samepath:cookie-notice-seen";
const listeners = new Set<() => void>();

function seen(): boolean {
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    // Storage blocked: stay quiet rather than nag on every page.
    return true;
  }
}

function subscribe(onChange: () => void) {
  listeners.add(onChange);
  window.addEventListener("storage", onChange);
  return () => {
    listeners.delete(onChange);
    window.removeEventListener("storage", onChange);
  };
}

function dismiss() {
  try {
    localStorage.setItem(KEY, "1");
  } catch {
    // ignore: the notice hides for this page view either way
  }
  for (const l of listeners) l();
}

/**
 * A one-time notice that we use a single sign-in cookie. Strictly necessary cookies need no
 * consent, so this only informs; dismissal is remembered in localStorage (not a cookie).
 * The server renders nothing, so the notice never flashes for people who've dismissed it.
 */
export function CookieNotice() {
  const hidden = useSyncExternalStore(subscribe, seen, () => true);
  if (hidden) return null;
  return (
    <section className="cookie-notice" aria-label="Cookies">
      <p>
        We use one cookie, to keep you signed in. No ads, no tracking cookies.{" "}
        <Link href="/privacy#cookies">Read more</Link>
      </p>
      <button type="button" onClick={dismiss}>
        Got it
      </button>
    </section>
  );
}
