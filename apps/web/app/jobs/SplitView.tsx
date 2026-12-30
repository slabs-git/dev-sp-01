"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import type { JobPreviewData } from "@/lib/preview";
import { ShortcutsButton } from "../_components/ShortcutsHelp";
import { JobPreview } from "./JobPreview";

/** At this width and up, results and the selected job sit side by side. */
const WIDE = "(min-width: 1100px)";
const VIEWED_KEY = "samepath:viewed-jobs";
const MAX_VIEWED = 400;

function readViewed(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(VIEWED_KEY) ?? "[]") as unknown;
    return Array.isArray(raw) ? raw.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

function markViewed(id: string) {
  try {
    const ids = [id, ...readViewed().filter((x) => x !== id)].slice(0, MAX_VIEWED);
    localStorage.setItem(VIEWED_KEY, JSON.stringify(ids));
  } catch {
    // Private mode or storage full: the marker is a nicety.
  }
}

const isTyping = (el: EventTarget | null) =>
  el instanceof HTMLElement &&
  (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));

/**
 * Results with the selected job beside them on wide screens. Without JavaScript, or on narrower
 * screens, a result's title is an ordinary link to the job page. With it, on wide screens, the
 * title opens the job in the preview pane instead; j and k move through the results, and jobs
 * you've opened are marked as viewed.
 */
export function SplitView({
  initial,
  children,
}: {
  initial: JobPreviewData | null;
  children: ReactNode;
}) {
  const [job, setJob] = useState(initial);
  const [loading, setLoading] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const paneRef = useRef<HTMLDivElement>(null);
  const cache = useRef(new Map<string, JobPreviewData>(initial ? [[initial.id, initial]] : []));
  const current = useRef(initial?.id ?? null);

  const cards = () => [...(listRef.current?.querySelectorAll<HTMLElement>("[data-job-id]") ?? [])];

  const highlight = useCallback((id: string | null) => {
    for (const card of cards()) {
      if (card.dataset.jobId === id) card.setAttribute("data-selected", "");
      else card.removeAttribute("data-selected");
    }
  }, []);

  const load = useCallback(async (id: string) => {
    const hit = cache.current.get(id);
    if (hit) return hit;
    const res = await fetch(`/api/jobs/${encodeURIComponent(id)}/preview`);
    if (!res.ok) throw new Error(String(res.status));
    const data = (await res.json()) as JobPreviewData;
    cache.current.set(id, data);
    return data;
  }, []);

  const select = useCallback(
    async (id: string, opts: { focusCard?: boolean } = {}) => {
      current.current = id;
      highlight(id);
      markViewed(id);
      const card = cards().find((c) => c.dataset.jobId === id);
      card?.setAttribute("data-viewed", "");
      if (opts.focusCard) {
        card?.querySelector<HTMLAnchorElement>(".job-card-title a")?.focus({ preventScroll: true });
        card?.scrollIntoView({ block: "nearest" });
      }
      const url = new URL(window.location.href);
      url.searchParams.set("job", id);
      window.history.replaceState(window.history.state, "", url);
      setLoading(true);
      try {
        const data = await load(id);
        if (current.current !== id) return;
        setJob(data);
        paneRef.current?.scrollTo({ top: 0 });
      } catch {
        // The preview couldn't load (a removed job, a network blip): open the job page instead.
        const link = card?.querySelector<HTMLAnchorElement>(".job-card-title a");
        if (link) window.location.assign(link.href);
      } finally {
        if (current.current === id) setLoading(false);
      }
    },
    [highlight, load],
  );

  useEffect(() => {
    const viewed = new Set(readViewed());
    for (const card of cards()) {
      if (viewed.has(card.dataset.jobId ?? "")) card.setAttribute("data-viewed", "");
    }
    const wide = window.matchMedia(WIDE);
    if (wide.matches) highlight(current.current);

    const onClick = (e: MouseEvent) => {
      if (!wide.matches || e.defaultPrevented || e.button !== 0) return;
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const target = e.target as HTMLElement;
      const link = target.closest<HTMLAnchorElement>(".job-card-title a");
      const card = link?.closest<HTMLElement>("[data-job-id]");
      if (!link || !card?.dataset.jobId) return;
      e.preventDefault();
      void select(card.dataset.jobId);
    };
    const onHover = (e: PointerEvent) => {
      if (!wide.matches) return;
      const card = (e.target as HTMLElement).closest<HTMLElement>("[data-job-id]");
      const id = card?.dataset.jobId;
      if (id && !cache.current.has(id)) void load(id).catch(() => undefined);
    };
    const onKey = (e: KeyboardEvent) => {
      if (!wide.matches || e.metaKey || e.ctrlKey || e.altKey || isTyping(e.target)) return;
      if (e.key !== "j" && e.key !== "k") return;
      const ids = cards().map((c) => c.dataset.jobId ?? "");
      if (!ids.length) return;
      const at = current.current ? ids.indexOf(current.current) : -1;
      const next = e.key === "j" ? Math.min(ids.length - 1, at + 1) : Math.max(0, at - 1);
      const id = ids[next];
      if (!id || id === current.current) return;
      e.preventDefault();
      void select(id, { focusCard: true });
    };
    const list = listRef.current;
    list?.addEventListener("click", onClick);
    list?.addEventListener("pointerover", onHover);
    document.addEventListener("keydown", onKey);
    return () => {
      list?.removeEventListener("click", onClick);
      list?.removeEventListener("pointerover", onHover);
      document.removeEventListener("keydown", onKey);
    };
  }, [highlight, load, select]);

  return (
    <div className="split">
      <div className="split-list" ref={listRef}>
        {children}
      </div>
      {job ? (
        <aside
          className="split-pane"
          aria-label="Selected job"
          aria-busy={loading}
          ref={paneRef}
          tabIndex={-1}
        >
          <JobPreview job={job} />
          <p className="split-keys sw-small sw-muted">
            <span aria-hidden="true">
              Tip: press <kbd>j</kbd> and <kbd>k</kbd> to move through results.
            </span>{" "}
            <ShortcutsButton />
          </p>
        </aside>
      ) : null}
    </div>
  );
}
