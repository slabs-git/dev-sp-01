import { track } from "@samepath/ops";
import { after } from "next/server";
import { loadResume, resumeResponse } from "@/lib/resume";
import { currentUserId } from "@/lib/session";

export const dynamic = "force-dynamic";

/** The member's usual resume as a PDF (default) or plain text. Private: signed in only. */
export async function GET(request: Request) {
  const userId = await currentUserId();
  if (!userId) return new Response("Sign in first", { status: 401 });
  const format = new URL(request.url).searchParams.get("format") === "txt" ? "txt" : "pdf";
  const loaded = await loadResume(userId);
  if (!loaded) return new Response("Not found", { status: 404 });
  after(() => track("resume_downloaded", { userId, format, tailored: false }));
  return resumeResponse(loaded.doc, format);
}
