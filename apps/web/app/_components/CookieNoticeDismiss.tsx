"use client";

/** Remembers the dismissal and hides the notice by marking <html>, the same switch the head script uses. */
export function CookieNoticeDismiss({ storageKey }: { storageKey: string }) {
  return (
    <button
      type="button"
      onClick={() => {
        try {
          localStorage.setItem(storageKey, "1");
        } catch {
          // Storage blocked: hide it for this page view anyway.
        }
        document.documentElement.dataset.cookieSeen = "";
      }}
    >
      Got it
    </button>
  );
}
