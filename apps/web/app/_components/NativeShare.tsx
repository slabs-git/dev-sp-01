"use client";

import { Button } from "@samepath/ui";
import { useState, useSyncExternalStore } from "react";

const noop = () => () => {};
const canShare = () => typeof navigator.share === "function";

/**
 * The device's own share sheet (phones, Safari, Edge). Hidden where the browser has none. For the
 * card's owner it attaches the story image too when the device can share files, so it can go
 * straight to Instagram or TikTok.
 */
export function NativeShare({
  url,
  title,
  storyImage,
  fileName,
}: {
  url: string;
  title: string;
  storyImage: string | null;
  fileName: string;
}) {
  // False on the server and in browsers without a share sheet; no flash of a dead button.
  const supported = useSyncExternalStore(noop, canShare, () => false);
  const [status, setStatus] = useState("");
  if (!supported) return null;

  const share = async () => {
    setStatus("");
    try {
      let files: File[] | undefined;
      if (storyImage && typeof navigator.canShare === "function") {
        const res = await fetch(storyImage);
        if (res.ok) {
          const file = new File([await res.blob()], fileName, { type: "image/png" });
          if (navigator.canShare({ files: [file] })) files = [file];
        }
      }
      await navigator.share({ title, text: title, url, ...(files ? { files } : {}) });
    } catch (err) {
      // Closing the share sheet is not an error worth showing.
      if ((err as { name?: string }).name !== "AbortError")
        setStatus("Couldn’t open sharing. Copy the link instead.");
    }
  };

  return (
    <span className="native-share">
      <Button type="button" variant="primary" size="sm" onClick={() => void share()}>
        Share…
      </Button>
      {status ? (
        <span role="status" className="sw-small sw-muted">
          {status}
        </span>
      ) : null}
    </span>
  );
}
