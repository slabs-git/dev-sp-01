"use client";

import { useEffect, useRef } from "react";

/** Fired by a "Keyboard shortcuts" button to open the list. */
export const OPEN_SHORTCUTS = "samepath:shortcuts";

export type Shortcut = { keys: string[]; what: string };

/** Search results (/jobs). */
export const JOB_SHORTCUTS: Shortcut[] = [
  { keys: ["/"], what: "Jump to the search box" },
  { keys: ["j", "k"], what: "Next or previous job (wide screens)" },
  { keys: ["Esc"], what: "Close a filter menu or this panel" },
  { keys: ["?"], what: "Show these shortcuts" },
];

/** The employer applicants list. */
export const APPLICANT_SHORTCUTS: Shortcut[] = [
  { keys: ["/"], what: "Search applicants" },
  { keys: ["j", "↓"], what: "Next applicant" },
  { keys: ["k", "↑"], what: "Previous applicant" },
  { keys: ["Esc"], what: "Close the applicant or this panel" },
  { keys: ["?"], what: "Show these shortcuts" },
];

const typing = (t: EventTarget | null) =>
  t instanceof HTMLElement &&
  (t.isContentEditable || t.closest("input, textarea, select, [contenteditable]") !== null);

/**
 * "?" opens a list of the page's keyboard shortcuts, as on GitHub and Gmail, so the ones that
 * already work ("/", j and k) can be found. A native dialog: Esc and the close button
 * shut it and focus goes back where it was.
 */
export function ShortcutsHelp({ shortcuts = JOB_SHORTCUTS }: { shortcuts?: Shortcut[] }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const open = () => {
      const d = ref.current;
      if (d && !d.open) d.showModal();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "?" || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
      if (typing(e.target)) return;
      e.preventDefault();
      open();
    };
    // A click on the backdrop (the dialog itself, outside its box) closes it.
    const onBackdrop = (e: MouseEvent) => {
      if (ref.current && e.target === ref.current) ref.current.close();
    };
    const dialog = ref.current;
    document.addEventListener("keydown", onKey);
    window.addEventListener(OPEN_SHORTCUTS, open);
    dialog?.addEventListener("click", onBackdrop);
    return () => {
      dialog?.removeEventListener("click", onBackdrop);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener(OPEN_SHORTCUTS, open);
    };
  }, []);

  return (
    <dialog ref={ref} className="shortcuts" aria-labelledby="shortcuts-title">
      <div className="shortcuts-box">
        <h2 id="shortcuts-title" className="shortcuts-title">
          Keyboard shortcuts
        </h2>
        <dl className="shortcuts-list">
          {shortcuts.map(({ keys, what }) => (
            <div key={what} className="shortcuts-row">
              <dt>
                {keys.map((k, i) => (
                  <span key={k}>
                    {i ? <span className="sw-muted"> or </span> : null}
                    <kbd>{k}</kbd>
                  </span>
                ))}
              </dt>
              <dd>{what}</dd>
            </div>
          ))}
        </dl>
        <form method="dialog">
          <button type="submit" className="sw-btn sw-btn-secondary sw-btn-sm">
            Close
          </button>
        </form>
      </div>
    </dialog>
  );
}

/** Opens the page's shortcuts list. */
export function ShortcutsButton() {
  return (
    <button
      type="button"
      className="link-button"
      onClick={() => window.dispatchEvent(new Event(OPEN_SHORTCUTS))}
    >
      Keyboard shortcuts
    </button>
  );
}
