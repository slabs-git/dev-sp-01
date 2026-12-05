"use client";

import { Button } from "@samepath/ui";
import { useState } from "react";

/** Copies a URL to the clipboard and says so in a live region. */
export function CopyLink({ url, label = "Copy link" }: { url: string; label?: string }) {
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
    <span className="copy-link">
      <Button type="button" variant="secondary" size="sm" onClick={() => void copy()}>
        {label}
      </Button>
      <span role="status" className="sw-small sw-muted">
        {status}
      </span>
    </span>
  );
}
