"use client";

import { useState } from "react";

/** A small Copy button for a piece of text; says "Copied" in a live region. */
export function CopyText({ text, label }: { text: string; label: string }) {
  const [status, setStatus] = useState("");
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setStatus("Copied.");
    } catch {
      setStatus("Select the text above to copy it.");
    }
  };
  return (
    <span className="copy-text">
      <button
        type="button"
        className="sw-btn sw-btn-secondary sw-btn-sm"
        aria-label={label}
        onClick={() => void copy()}
      >
        Copy
      </button>
      <span role="status" className="sw-small sw-muted">
        {status}
      </span>
    </span>
  );
}
