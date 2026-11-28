import "server-only";
import { clientIp, LIMITS, rateLimit } from "@samepath/ops";
import { headers } from "next/headers";
import { db } from "./db";

/**
 * Check a named limit for a key; true when the request may go ahead. A limit's maximum can be
 * overridden with RATE_LIMIT_<NAME> (e.g. RATE_LIMIT_SIGNINPERIP=100) without a deploy.
 */
export async function allow(name: keyof typeof LIMITS, key: string): Promise<boolean> {
  const { windowSeconds } = LIMITS[name];
  const override = Number(process.env[`RATE_LIMIT_${name.toUpperCase()}`]);
  const max = Number.isFinite(override) && override > 0 ? override : LIMITS[name].max;
  return (await rateLimit(db(), `${name}:${key}`, max, windowSeconds)).ok;
}

export async function requestIp(): Promise<string> {
  return clientIp(await headers());
}
