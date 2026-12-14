import "server-only";
import {
  buildResume,
  getProfile,
  getResumeSettings,
  resumeFileName,
  resumeName,
  resumePdf,
  resumeToText,
  type ResumeDoc,
  skillsInText,
} from "@samepath/members";
import { getJob } from "@samepath/search";
import { htmlToText } from "@samepath/core";
import { db } from "./db";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Which Milestones a tailored resume leaves off, from the page's own form: `set=1` marks a
 * submitted form (so unticking everything is possible), `show` lists the ticked ones. Without a
 * submitted form, the member's usual resume choices apply.
 */
export function hiddenFrom(
  sp: { set?: string; show?: string | string[]; hide?: string },
  allIds: string[],
  usual: string[],
): Set<string> {
  if (sp.hide !== undefined)
    return new Set(sp.hide.split(",").filter((id) => UUID.test(id) && allIds.includes(id)));
  if (sp.set !== "1") return new Set(usual.filter((id) => allIds.includes(id)));
  const shown = new Set([sp.show ?? []].flat());
  return new Set(allIds.filter((id) => !shown.has(id)));
}

/** Everything a resume page or download needs, for the member's usual resume or one job. */
export async function loadResume(
  userId: string,
  opts: { jobId?: string; sp?: { set?: string; show?: string | string[]; hide?: string } } = {},
) {
  const [profile, settings, name] = await Promise.all([
    getProfile(db(), userId),
    getResumeSettings(db(), userId),
    resumeName(db(), userId),
  ]);
  const job = opts.jobId && UUID.test(opts.jobId) ? await getJob(db(), opts.jobId) : undefined;
  if (opts.jobId && (!job || job.hiddenAt)) return null;
  const ids = profile.blocks.map((b) => b.id);
  const hidden = hiddenFrom(opts.sp ?? {}, ids, settings.hiddenBlockIds);
  const wanted = job ? skillsInText(`${job.title}\n${htmlToText(job.descriptionHtml)}`) : undefined;
  const { doc, report, matches } = buildResume({
    name: settings.name || name,
    headline: profile.headline,
    settings,
    blocks: profile.blocks,
    hidden,
    wanted,
    tailoredFor: job ? { jobId: job.id, title: job.title, company: job.companyName } : undefined,
  });
  return { profile, settings, doc, report, matches, hidden, job };
}

/** A download of the resume as PDF or plain text. */
export async function resumeResponse(doc: ResumeDoc, format: "pdf" | "txt"): Promise<Response> {
  const body = format === "pdf" ? Buffer.from(await resumePdf(doc)) : resumeToText(doc);
  return new Response(body, {
    headers: {
      "content-type": format === "pdf" ? "application/pdf" : "text/plain; charset=utf-8",
      "content-disposition": `attachment; filename="${resumeFileName(doc, format)}"`,
      "cache-control": "private, no-store",
      "x-robots-tag": "noindex",
    },
  });
}
