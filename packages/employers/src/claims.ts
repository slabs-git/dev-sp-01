import { companies, companyMembers, type Db } from "@samepath/db";
import { asc, eq, sql } from "drizzle-orm";

/** Free mail providers can't prove you work somewhere. */
export const PERSONAL_DOMAINS = new Set([
  "gmail.com",
  "googlemail.com",
  "yahoo.com",
  "outlook.com",
  "hotmail.com",
  "live.com",
  "icloud.com",
  "me.com",
  "aol.com",
  "proton.me",
  "protonmail.com",
  "gmx.com",
  "fastmail.com",
  "hey.com",
  "yandex.com",
  "zoho.com",
]);

export function emailDomain(email: string): string {
  return (email.split("@")[1] ?? "").trim().toLowerCase();
}

/** "eng.acme.com" belongs to "acme.com"; "notacme.com" does not. */
export function domainBelongsTo(domain: string, companyDomain: string): boolean {
  return domain === companyDomain || domain.endsWith(`.${companyDomain}`);
}

export interface ClaimingUser {
  id: string;
  email: string;
  emailVerified: Date | null;
}

export type ClaimResult =
  | { ok: true; companyId: string; created: boolean; role: "owner" | "recruiter" }
  | { ok: false; reason: "unverified" | "personal_email" | "name_required" };

/**
 * Claim a company. Signing in by magic link already proved the user owns their email address, so an
 * address on the company's domain is the verification. A domain with no company yet creates one.
 * The first member becomes the owner.
 */
export async function claimCompany(
  db: Db,
  user: ClaimingUser,
  newCompanyName?: string,
): Promise<ClaimResult> {
  if (!user.emailVerified) return { ok: false, reason: "unverified" };
  const domain = emailDomain(user.email);
  if (!domain || PERSONAL_DOMAINS.has(domain)) return { ok: false, reason: "personal_email" };

  // The most specific existing company the email's domain belongs to.
  const candidates = await db
    .select({ id: companies.id, domain: companies.domain })
    .from(companies)
    .where(sql`${domain} = ${companies.domain} or ${domain} like '%.' || ${companies.domain}`);
  const match = candidates
    .filter((c) => domainBelongsTo(domain, c.domain))
    .sort((a, b) => b.domain.length - a.domain.length)[0];

  let companyId = match?.id;
  let created = false;
  if (!companyId) {
    const name = newCompanyName?.trim();
    if (!name) return { ok: false, reason: "name_required" };
    const [row] = await db
      .insert(companies)
      .values({ name: name.slice(0, 120), domain })
      .returning({ id: companies.id });
    if (!row) throw new Error("company insert returned nothing");
    companyId = row.id;
    created = true;
  }

  const [existingOwner] = await db
    .select({ userId: companyMembers.userId })
    .from(companyMembers)
    .where(sql`${companyMembers.companyId} = ${companyId} and ${companyMembers.role} = 'owner'`)
    .limit(1);
  const role = existingOwner && existingOwner.userId !== user.id ? "recruiter" : "owner";
  await db
    .insert(companyMembers)
    .values({ companyId, userId: user.id, role })
    .onConflictDoNothing();
  // A company with a verified member is a verified employer.
  await db
    .update(companies)
    .set({ verifiedAt: sql`coalesce(${companies.verifiedAt}, now())` })
    .where(eq(companies.id, companyId));
  const [membership] = await db
    .select({ role: companyMembers.role })
    .from(companyMembers)
    .where(
      sql`${companyMembers.companyId} = ${companyId} and ${companyMembers.userId} = ${user.id}`,
    );
  return { ok: true, companyId, created, role: membership?.role ?? role };
}

export interface Membership {
  companyId: string;
  name: string;
  domain: string;
  role: "owner" | "recruiter";
}

export async function membershipsFor(db: Db, userId: string): Promise<Membership[]> {
  return db
    .select({
      companyId: companies.id,
      name: companies.name,
      domain: companies.domain,
      role: companyMembers.role,
    })
    .from(companyMembers)
    .innerJoin(companies, eq(companies.id, companyMembers.companyId))
    .where(eq(companyMembers.userId, userId))
    .orderBy(asc(companies.name));
}

export async function isMember(db: Db, userId: string, companyId: string): Promise<boolean> {
  if (!/^[0-9a-f-]{36}$/i.test(companyId)) return false;
  const [row] = await db
    .select({ userId: companyMembers.userId })
    .from(companyMembers)
    .where(
      sql`${companyMembers.companyId} = ${companyId} and ${companyMembers.userId} = ${userId}`,
    );
  return !!row;
}
