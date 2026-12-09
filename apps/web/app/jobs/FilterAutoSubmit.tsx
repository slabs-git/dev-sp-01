"use client";

import { useEffect, useRef } from "react";

/**
 * With JavaScript, a filter applies as soon as it's picked (checkboxes, radios, the visa toggle),
 * and an open filter panel closes on Escape or a click elsewhere. Text boxes still wait for Enter
 * or the button, so typing never reloads the page.
 */
export function FilterAutoSubmit() {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const form = ref.current?.closest("form");
    if (!form) return;
    const onChange = (e: Event) => {
      const el = e.target as HTMLInputElement;
      if (el.type === "checkbox" || el.type === "radio") form.requestSubmit();
    };
    const closeAll = (except?: Element | null) => {
      for (const d of form.querySelectorAll<HTMLDetailsElement>("details.pill[open]")) {
        if (d !== except) d.open = false;
      }
    };
    const onDocClick = (e: MouseEvent) => {
      closeAll((e.target as Element).closest("details.pill"));
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      const open = form.querySelector<HTMLDetailsElement>("details.pill[open]");
      if (!open) return;
      open.open = false;
      open.querySelector("summary")?.focus();
    };
    form.addEventListener("change", onChange);
    document.addEventListener("click", onDocClick);
    document.addEventListener("keydown", onKey);
    return () => {
      form.removeEventListener("change", onChange);
      document.removeEventListener("click", onDocClick);
      document.removeEventListener("keydown", onKey);
    };
  }, []);
  return <span ref={ref} hidden />;
}
