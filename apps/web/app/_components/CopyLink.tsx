"use client";

import { Button } from "@samepath/ui";
import { useState } from "react";

/**
 * Copies a URL to the clipboard and says so in a live region. `block` makes a full-width button
 * with the status under it, to sit in a stack of full-width actions (the job page's apply card).
 */
export function CopyLink({
  url,
  label = "Copy link",
  block = false,
}: {
  url: string;
  label?: string;
  block?: boolean;
}) {
  const [status, setStatus] = useState("");
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setStatus("Link copied.");
    } catch {
      setStatus(`Copy this link: ${url}`);
    }
  };
  return (
    <span className={block ? "copy-link copy-link-block" : "copy-link"}>
      <Button
        type="button"
        variant="secondary"
        size={block ? "md" : "sm"}
        block={block}
        onClick={() => void copy()}
      >
        {label}
      </Button>
      <span role="status" className="sw-small sw-muted">
        {status}
      </span>
    </span>
  );
}
