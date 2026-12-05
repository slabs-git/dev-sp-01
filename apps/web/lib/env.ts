/**
 * Variables the site can't work properly without in production. Checked at server start
 * (instrumentation.ts) so a misconfigured deploy shows up in the logs straight away.
 */
const REQUIRED = ["DATABASE_URL", "AUTH_SECRET", "NEXT_PUBLIC_SITE_URL"] as const;

export function missingProductionEnv(env: NodeJS.ProcessEnv = process.env): string[] {
  const missing: string[] = REQUIRED.filter((name) => !env[name]);
  // Without a Resend key, mail goes to the outbox folder, which only makes sense when asked for.
  if (!env.RESEND_API_KEY && !env.MAIL_OUTBOX_DIR) missing.push("RESEND_API_KEY");
  return missing;
}
