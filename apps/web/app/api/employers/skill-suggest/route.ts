import { degreeAsk, suggestMustHaves } from "@samepath/employers";
import { skillLabel } from "@samepath/members";
import { NextResponse } from "next/server";
import { currentUserId } from "@/lib/session";

export const dynamic = "force-dynamic";

/**
 * Skills found in a draft post, for the must-have field, and whether the draft asks for a degree.
 * Reads only the text it is sent and stores nothing. Signed-in people only: it backs the post form.
 */
export async function POST(request: Request) {
  if (!(await currentUserId())) return NextResponse.json({ error: "sign in" }, { status: 401 });
  const body = (await request.json().catch(() => null)) as {
    title?: unknown;
    description?: unknown;
  } | null;
  const title = typeof body?.title === "string" ? body.title.slice(0, 200) : "";
  const description =
    typeof body?.description === "string" ? body.description.slice(0, 20_000) : "";
  return NextResponse.json({
    skills: suggestMustHaves(title, description).map((key) => ({ key, label: skillLabel(key) })),
    degree: degreeAsk(description),
  });
}
