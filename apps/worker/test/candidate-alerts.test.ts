import { mkdtemp, readdir, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { companies, companyMembers, jobs, sources, users } from "@samepath/db";
import { createTestDb } from "@samepath/db/testing";
import { addBlock, updateProfile } from "@samepath/members";
import { sql } from "drizzle-orm";
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { sendCandidateAlerts } from "../src/alerts.js";

const url = process.env.DATABASE_URL;
if (!url && process.env.CI) throw new Error("DATABASE_URL must be set in CI");
const testDb = url ? await createTestDb("worker_candidate_alerts") : undefined;
afterAll(() => testDb?.close());

describe.skipIf(!testDb)("sendCandidateAlerts", () => {
  const db = testDb!.db;
  const saved = { ...process.env };
  afterEach(() => {
    process.env = { ...saved };
  });

  it("emails each teammate one summary of the roles with new strong matches", async () => {
    await db.execute(sql`truncate users, companies, sources, jobs, skills cascade`);
    const outbox = await mkdtemp(join(tmpdir(), "candidate-alerts-"));
    process.env.MAIL_OUTBOX_DIR = outbox;
    process.env.RESEND_API_KEY = "";
    process.env.AUTH_SECRET = "test-secret";
    process.env.NEXT_PUBLIC_SITE_URL = "https://samepath.test/";

    const [company] = await db
      .insert(companies)
      .values({ name: "Fernwood Labs", domain: "fernwood.example" })
      .returning();
    const [source] = await db
      .insert(sources)
      .values({ kind: "ats", name: "greenhouse:fernwood", companyId: company!.id })
      .returning();
    const [job] = await db
      .insert(jobs)
      .values({
        companyId: company!.id,
        sourceId: source!.id,
        externalId: "1",
        title: "Data Engineer",
        normalizedTitle: "data engineer",
        descriptionHtml: "",
        descriptionText: "Python, SQL and dbt on our data platform.",
        fingerprint: "fp-1",
        applyUrl: "https://example.com/jobs/1",
      })
      .returning();
    const [recruiter, candidate] = await db
      .insert(users)
      .values([
        { email: "jordan@fernwood.example", name: "Jordan Lee" },
        { email: "mae@example.com", name: "Mae Rivera" },
      ])
      .returning();
    await db
      .insert(companyMembers)
      .values({ companyId: company!.id, userId: recruiter!.id, role: "recruiter" });
    await updateProfile(db, candidate!.id, {
      headline: "Data engineer",
      salaryFloor: "",
      visibleToRecruiters: true,
      remotePref: "remote",
      locations: "",
    });
    await addBlock(db, candidate!.id, {
      title: "Data Engineer",
      org: "Acme",
      outcomes: "Cut cost",
      skills: "Python, SQL",
    });

    expect(await sendCandidateAlerts(db)).toMatchObject({ roles: 1, notified: 1, emailed: 1 });
    const [file] = await readdir(outbox);
    const mail = JSON.parse(await readFile(join(outbox, file!), "utf8")) as {
      to: string;
      subject: string;
      text: string;
    };
    expect(mail.to).toBe("jordan@fernwood.example");
    expect(mail.subject).toBe("1 new strong match for Data Engineer");
    expect(mail.text).toContain(
      `https://samepath.test/employers/jobs/${job!.id}?company=${company!.id}#candidates`,
    );
    expect(mail.text).not.toContain("mae@example.com");

    // The same people aren't news twice.
    expect(await sendCandidateAlerts(db)).toMatchObject({ roles: 0, notified: 0, emailed: 0 });
    expect(await readdir(outbox)).toHaveLength(1);
  });
});
