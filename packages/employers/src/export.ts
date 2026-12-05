/**
 * A role's pipeline as CSV, for importing into a hiring system. Email addresses appear only for
 * candidates who chose to share theirs with the company.
 */
import { jobInvites, users, type Db } from "@samepath/db";
import { skillLabel } from "@samepath/members";
import { and, eq, isNotNull } from "drizzle-orm";
import { jobPipeline, STAGE_LABEL } from "./pipeline.js";

/** Quote a cell, and stop spreadsheet apps reading it as a formula. */
export function csvCell(value: string | number | null): string {
  let v = value === null ? "" : String(value);
  if (/^[=+\-@\t\r]/.test(v)) v = `'${v}`;
  return /[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

export async function pipelineCsv(
  db: Db,
  companyId: string,
  jobId: string,
  viewerId: string,
  siteUrl: string,
): Promise<string | null> {
  const columns = await jobPipeline(db, companyId, jobId, viewerId);
  if (!columns) return null;
  const shared = new Map(
    (
      await db
        .select({ userId: jobInvites.userId, email: users.email })
        .from(jobInvites)
        .innerJoin(users, eq(users.id, jobInvites.userId))
        .where(
          and(
            eq(jobInvites.jobId, jobId),
            eq(jobInvites.response, "interested"),
            isNotNull(jobInvites.contactSharedAt),
          ),
        )
    ).map((r) => [r.userId, r.email]),
  );
  const header = [
    "Name",
    "Email (shared by candidate)",
    "Stage",
    "Skill match",
    "Skills they have",
    "Headline",
    "Public card",
    "Replied",
    "Thumbs up",
    "Thumbs down",
    "Notes",
    "Added",
  ];
  const lines = [header.map(csvCell).join(",")];
  for (const col of columns)
    for (const card of col.cards) {
      const c = card.candidate;
      lines.push(
        [
          c.name,
          shared.get(c.userId) ?? "",
          STAGE_LABEL[card.stage],
          c.hidden ? "" : `${String(c.score)}%`,
          c.matched.map(skillLabel).join("; "),
          c.headline,
          c.handle ? `${siteUrl}/p/${c.handle}` : "",
          c.interested
            ? "Interested"
            : c.declined
              ? "Not interested"
              : c.invited
                ? "No reply yet"
                : "",
          card.votes.up,
          card.votes.down,
          card.notes,
          card.addedAt.toISOString().slice(0, 10),
        ]
          .map(csvCell)
          .join(","),
      );
    }
  return `${lines.join("\r\n")}\r\n`;
}
