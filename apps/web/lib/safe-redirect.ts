const BASE = "http://samepath.invalid";

/**
 * Only same-site paths: "/jobs?q=x" passes; "//evil.com", "/\\evil.com", "/\t/evil.com",
 * "https://evil.com" and "javascript:" fall back. Browsers strip tabs and newlines from URLs and
 * treat backslashes as slashes, so the target is resolved the way a browser would and must stay
 * on our origin.
 */
export function safeRedirect(target: unknown, fallback = "/account"): string {
  if (typeof target !== "string" || !target.startsWith("/")) return fallback;
  // Control characters (browsers drop tabs and newlines) and backslashes never appear in our paths.
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f\\]/.test(target)) return fallback;
  try {
    const url = new URL(target, BASE);
    if (url.origin !== BASE) return fallback;
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return fallback;
  }
}
