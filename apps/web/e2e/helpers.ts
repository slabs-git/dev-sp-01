import { expect, type Page, type TestInfo } from "@playwright/test";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { OUTBOX } from "../playwright.config";

export const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

/** A fresh address per test and project, so parallel workers never read each other's mail. */
export const freshEmail = (info: Pick<TestInfo, "project" | "title">) =>
  `e2e-${info.project.name}-${info.title.replace(/\W+/g, "-").slice(0, 30)}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.com`.toLowerCase();

export async function magicLinkFor(email: string): Promise<string> {
  for (let attempt = 0; attempt < 40; attempt++) {
    const files = await readdir(OUTBOX).catch(() => [] as string[]);
    for (const f of files.sort().reverse()) {
      const mail = JSON.parse(await readFile(join(OUTBOX, f), "utf8")) as {
        to: string;
        text: string;
      };
      if (mail.to === email) return mail.text.match(/https?:\/\/\S+/)![0];
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`no magic link for ${email}`);
}

/** Request a link on the sign-in page (already there or at /signin?next=…) and follow it. */
export async function completeSignIn(page: Page, email: string) {
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await expect(page.getByRole("heading", { name: "Check your inbox" })).toBeVisible();
  await page.goto(await magicLinkFor(email));
}

export async function signIn(page: Page, email: string, next = "/account") {
  await page.goto(`/signin?next=${encodeURIComponent(next)}`);
  await completeSignIn(page, email);
}

/**
 * Run axe (WCAG 2.2 AA) once the page is complete. Next streams metadata for dynamic pages, so
 * wait for the <title> first or axe can see a document without one.
 */
/**
 * Opens a job from search results by following its link. On wide screens a click on a result
 * opens it in the split view instead, so tests that need the job page go to the link's address.
 */
export async function openJobFromResults(page: Page, title: string) {
  const link = page.locator(".job-card-title a").filter({ hasText: new RegExp(`^${title}$`) });
  const href = await link.first().getAttribute("href");
  if (!href) throw new Error(`No result titled ${title}`);
  await page.goto(href);
}

export async function audit(page: Page) {
  await expect(page).toHaveTitle(/\S/);
  const { default: AxeBuilder } = await import("@axe-core/playwright");
  return (await new AxeBuilder({ page }).withTags(WCAG).analyze()).violations;
}

/** Direct database access for setup the UI deliberately can't do (granting admin, filing reports before M10's button). */
export async function withDb<T>(fn: (db: import("@samepath/db").Db) => Promise<T>): Promise<T> {
  const { createDb } = await import("@samepath/db");
  const { db, close } = createDb(process.env.DATABASE_URL);
  try {
    return await fn(db);
  } finally {
    await close();
  }
}

/** Sign in as a fresh admin (granted the way the CLI does) and land on `next`. */
export async function signInAsAdmin(page: Page, next = "/admin") {
  const email = `admin-${Date.now()}-${Math.floor(Math.random() * 1e6)}@samepath-staff.example`;
  await signIn(page, email, "/account");
  const { setAdmin } = await import("@samepath/admin");
  await withDb((db) => setAdmin(db, email));
  await page.goto(next);
}
