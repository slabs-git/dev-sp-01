import Link from "next/link";
import { CookieNoticeDismiss } from "./CookieNoticeDismiss";

export const COOKIE_NOTICE_KEY = "samepath:cookie-notice-seen";

/**
 * Runs in <head> before first paint: if the notice was dismissed, mark <html> so CSS hides it.
 * The notice itself is server-rendered, so it paints with the page instead of after hydration
 * (as a late client render it became the page's largest contentful paint).
 */
export const cookieNoticeHeadScript = `try{if(localStorage.getItem(${JSON.stringify(COOKIE_NOTICE_KEY)})==="1")document.documentElement.dataset.cookieSeen=""}catch(e){}`;

/**
 * A one-time notice that we use a single sign-in cookie. Strictly necessary cookies need no
 * consent, so this only informs; dismissal is remembered in localStorage (not a cookie).
 */
export function CookieNotice() {
  return (
    <section className="cookie-notice" aria-label="Cookies">
      <p>
        We use one cookie, to keep you signed in. No ads, no tracking cookies.{" "}
        <Link href="/privacy#cookies">How we use cookies</Link>
      </p>
      <CookieNoticeDismiss storageKey={COOKIE_NOTICE_KEY} />
    </section>
  );
}
