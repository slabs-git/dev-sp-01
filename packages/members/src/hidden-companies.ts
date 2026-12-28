import { companies, hiddenCompanies, type Db } from "@samepath/db";
import { and, asc, eq } from "drizzle-orm";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Most companies a person can hide; plenty for noisy boards, and it keeps the search cheap. */
export const MAX_HIDDEN_COMPANIES = 200;

export interface HiddenCompany {
  id: string;
  name: string;
  domain: string;
}

/** Leave a company out of this person's job searches. False if the id is bad or the list is full. */
export async function hideCompany(db: Db, userId: string, companyId: string): Promise<boolean> {
  if (!UUID.test(companyId)) return false;
  const current = await db
    .select({ id: hiddenCompanies.companyId })
    .from(hiddenCompanies)
    .where(eq(hiddenCompanies.userId, userId));
  if (current.some((c) => c.id === companyId)) return true;
  if (current.length >= MAX_HIDDEN_COMPANIES) return false;
  const [co] = await db
    .select({ id: companies.id })
    .from(companies)
    .where(eq(companies.id, companyId));
  if (!co) return false;
  await db.insert(hiddenCompanies).values({ userId, companyId }).onConflictDoNothing();
  return true;
}

/** The same, by the company's domain (what job cards carry). False if no company has it. */
export async function hideCompanyByDomain(
  db: Db,
  userId: string,
  domain: string,
): Promise<boolean> {
  if (!domain || domain.length > 253) return false;
  const [co] = await db
    .select({ id: companies.id })
    .from(companies)
    .where(eq(companies.domain, domain.toLowerCase()));
  return co ? hideCompany(db, userId, co.id) : false;
}

/** Put a hidden company back into this person's searches. */
export async function showCompany(db: Db, userId: string, companyId: string): Promise<void> {
  if (!UUID.test(companyId)) return;
  await db
    .delete(hiddenCompanies)
    .where(and(eq(hiddenCompanies.userId, userId), eq(hiddenCompanies.companyId, companyId)));
}

/** The companies this person hid, by name. */
export async function listHiddenCompanies(db: Db, userId: string): Promise<HiddenCompany[]> {
  return db
    .select({ id: companies.id, name: companies.name, domain: companies.domain })
    .from(hiddenCompanies)
    .innerJoin(companies, eq(companies.id, hiddenCompanies.companyId))
    .where(eq(hiddenCompanies.userId, userId))
    .orderBy(asc(companies.name));
}

/** Whether this person hid this company. */
export async function isCompanyHidden(db: Db, userId: string, companyId: string): Promise<boolean> {
  if (!UUID.test(companyId)) return false;
  const [row] = await db
    .select({ id: hiddenCompanies.companyId })
    .from(hiddenCompanies)
    .where(and(eq(hiddenCompanies.userId, userId), eq(hiddenCompanies.companyId, companyId)))
    .limit(1);
  return !!row;
}
