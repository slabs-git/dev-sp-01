"use client";

import { useEffect } from "react";

/** Inputs marked with this attribute can be reached with "/". "page" boxes win over "header". */
export const SLASH_ATTR = "data-slash-search";

const editable = (t: EventTarget | null) =>
  t instanceof HTMLElement &&
  (t.isContentEditable || t.closest("input, textarea, select, [contenteditable]") !== null);

const visible = (el: HTMLElement) => el.getClientRects().length > 0;

/**
 * Press "/" anywhere to jump to the job search box, as on GitHub and YouTube. The page's own box
 * comes first (home, search results); otherwise the header box. Typing in a field is left alone,
 * and a page with its own "/" (the applicants list) handles it first.
 */
export function SlashToSearch() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
      if (editable(e.target)) return;
      const boxes = [...document.querySelectorAll<HTMLInputElement>(`input[${SLASH_ATTR}]`)].filter(
        visible,
      );
      const box =
        boxes.find((b) => b.getAttribute(SLASH_ATTR) === "page") ??
        boxes.find((b) => b.getAttribute(SLASH_ATTR) === "header");
      if (!box) return;
      e.preventDefault();
      box.focus();
      box.select();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return null;
}
