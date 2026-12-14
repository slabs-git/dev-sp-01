"use client";

import { useEffect, useRef, useState } from "react";

/**
 * The company's own icon over its monogram, once it has loaded. Until then (or if the company has
 * no icon we can fetch) the monogram underneath shows, so nothing ever looks broken.
 */
export function CompanyLogo({ domain }: { domain: string }) {
  const ref = useRef<HTMLImageElement>(null);
  const [ok, setOk] = useState(false);
  useEffect(() => {
    const img = ref.current;
    if (!img) return;
    const check = () => setOk(img.complete && img.naturalWidth > 0);
    // It may have loaded before hydration, when React wasn't listening yet.
    check();
    img.addEventListener("load", check);
    img.addEventListener("error", check);
    return () => {
      img.removeEventListener("load", check);
      img.removeEventListener("error", check);
    };
  }, []);
  return (
    // A same-origin proxy (see /api/logo), so visitors' browsers never call the company's site.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      ref={ref}
      className="company-logo"
      src={`/api/logo/${encodeURIComponent(domain)}`}
      alt=""
      loading="lazy"
      decoding="async"
      data-ok={ok ? "" : undefined}
    />
  );
}
