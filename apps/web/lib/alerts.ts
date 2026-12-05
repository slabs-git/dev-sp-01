import "server-only";

/** The secret that signs unsubscribe links (the worker signs with the same one). */
export function alertsSecret(): string {
  const secret = process.env.ALERTS_SECRET ?? process.env.AUTH_SECRET;
  if (!secret) throw new Error("ALERTS_SECRET or AUTH_SECRET must be set");
  return secret;
}
