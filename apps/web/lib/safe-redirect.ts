/** Only same-site paths: "/jobs?q=x" passes; "//evil.com", "https://evil.com" and "javascript:" fall back. */
export function safeRedirect(target: unknown, fallback = "/account"): string {
  if (
    typeof target !== "string" ||
    !target.startsWith("/") ||
    target.startsWith("//") ||
    target.startsWith("/\\")
  )
    return fallback;
  return target;
}
