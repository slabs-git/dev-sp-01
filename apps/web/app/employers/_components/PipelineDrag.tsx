"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Drag and drop for the pipeline board. Each card is draggable; dropping it on another stage's
 * column submits the card's own "Move" form, so the server does the
 * same work as choosing the stage from the menu. The menu stays for keyboards, screen readers and
 * touch screens, where browsers don't support drag and drop.
 */
export function PipelineDrag({ children }: { children: React.ReactNode }) {
  const board = useRef<HTMLDivElement>(null);
  const [said, setSaid] = useState("");

  useEffect(() => {
    const root = board.current;
    if (!root) return;
    let dragged: HTMLElement | null = null;
    let from: HTMLElement | null = null;

    const columnOf = (el: EventTarget | null) =>
      el instanceof Element ? el.closest<HTMLElement>(".pipe-col") : null;
    const clear = () => {
      root.querySelectorAll(".is-drop-target").forEach((c) => c.classList.remove("is-drop-target"));
    };

    const onStart = (e: DragEvent) => {
      const card =
        e.target instanceof Element
          ? e.target.closest<HTMLElement>(".pipe-card[draggable='true']")
          : null;
      if (!card || !e.dataTransfer) return;
      dragged = card;
      from = columnOf(card);
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData("text/plain", card.dataset.name ?? "");
      requestAnimationFrame(() => card.classList.add("is-dragging"));
    };
    const onOver = (e: DragEvent) => {
      const col = columnOf(e.target);
      if (!dragged || !col) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = col === from ? "none" : "move";
      if (!col.classList.contains("is-drop-target") && col !== from) {
        clear();
        col.classList.add("is-drop-target");
      }
    };
    const onLeave = (e: DragEvent) => {
      const col = columnOf(e.target);
      if (col && !col.contains(e.relatedTarget as Node | null))
        col.classList.remove("is-drop-target");
    };
    const onDrop = (e: DragEvent) => {
      const col = columnOf(e.target);
      const card = dragged;
      clear();
      if (!card || !col || col === from) return;
      e.preventDefault();
      const stage = col.dataset.stage;
      const form = card.querySelector<HTMLFormElement>("form.pipe-move");
      const select = form?.querySelector<HTMLSelectElement>("select[name='stage']");
      if (!stage || !form || !select) return;
      // React owns the board, so the card isn't moved by hand: it shows as saving, the column
      // stays lit, and the page comes back from the server with the card in its new place.
      card.classList.remove("is-dragging");
      card.classList.add("is-saving");
      col.classList.add("is-drop-target");
      select.value = stage;
      const label = col.querySelector(".pipe-col-title")?.firstChild?.textContent?.trim() ?? stage;
      setSaid(`Moving ${card.dataset.name ?? "candidate"} to ${label}.`);
      form.requestSubmit();
    };
    const onEnd = () => {
      dragged?.classList.remove("is-dragging");
      dragged = null;
      from = null;
      clear();
    };

    root.addEventListener("dragstart", onStart);
    root.addEventListener("dragover", onOver);
    root.addEventListener("dragleave", onLeave);
    root.addEventListener("drop", onDrop);
    root.addEventListener("dragend", onEnd);
    return () => {
      root.removeEventListener("dragstart", onStart);
      root.removeEventListener("dragover", onOver);
      root.removeEventListener("dragleave", onLeave);
      root.removeEventListener("drop", onDrop);
      root.removeEventListener("dragend", onEnd);
    };
  }, []);

  return (
    <div ref={board} className="pipe-drag">
      {children}
      <p className="sw-visually-hidden" role="status" aria-live="polite">
        {said}
      </p>
    </div>
  );
}
