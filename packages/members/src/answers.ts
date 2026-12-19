/**
 * Answers you reuse: the questions most employer application forms ask, answered once and kept
 * on your profile so you can copy them into each form. samepath never sends them anywhere; they
 * are private to you and stay out of your public card, your resume and what employers see.
 */
import { profiles, type Db } from "@samepath/db";
import { eq } from "drizzle-orm";
import { z } from "zod";

export const ANSWER_QUESTIONS = [
  {
    id: "intro",
    label: "Tell us about yourself",
    hint: "Two or three sentences: what you do, what you're best at, what you want next.",
    max: 1000,
  },
  {
    id: "start",
    label: "When can you start?",
    hint: "Your notice period, or a date.",
    max: 200,
  },
  {
    id: "authorization",
    label: "Can you work here? Do you need visa sponsorship?",
    hint: "Where you can work without sponsorship, and whether you'd need it.",
    max: 300,
  },
  {
    id: "pay",
    label: "What pay are you looking for?",
    hint: "A range reads better than one number.",
    max: 200,
  },
  {
    id: "relocate",
    label: "Are you open to relocating or coming into an office?",
    hint: "Where you'd move, and how many office days suit you.",
    max: 300,
  },
  {
    id: "links",
    label: "Links: portfolio, LinkedIn, GitHub",
    hint: "One per line.",
    max: 500,
  },
] as const;

export type AnswerId = (typeof ANSWER_QUESTIONS)[number]["id"];
export type Answers = Partial<Record<AnswerId, string>>;

const BY_ID = new Map<string, (typeof ANSWER_QUESTIONS)[number]>(
  ANSWER_QUESTIONS.map((q) => [q.id, q]),
);

/** Each answer trimmed and within its question's length; blank answers are dropped. */
export const AnswersInput = z.record(z.string(), z.string()).transform((raw, ctx) => {
  const out: Answers = {};
  for (const [id, value] of Object.entries(raw)) {
    const q = BY_ID.get(id);
    if (!q) continue;
    const text = value.replace(/\r\n/g, "\n").trim();
    if (!text) continue;
    if (text.length > q.max) {
      ctx.addIssue({ code: "custom", path: [id], message: `Keep this under ${q.max} characters.` });
      continue;
    }
    out[q.id] = text;
  }
  return out;
});

/** Only known questions with text, in the questions' order. */
function clean(stored: Record<string, string> | null | undefined): Answers {
  const out: Answers = {};
  for (const q of ANSWER_QUESTIONS) {
    const v = stored?.[q.id];
    if (typeof v === "string" && v.trim()) out[q.id] = v;
  }
  return out;
}

export async function getAnswers(db: Db, userId: string): Promise<Answers> {
  const [row] = await db
    .select({ answers: profiles.applicationAnswers })
    .from(profiles)
    .where(eq(profiles.userId, userId));
  return clean(row?.answers);
}

/** Replace all of a person's answers. Returns what was saved. */
export async function setAnswers(db: Db, userId: string, input: unknown): Promise<Answers> {
  const answers = AnswersInput.parse(input);
  await db
    .insert(profiles)
    .values({ userId, applicationAnswers: answers })
    .onConflictDoUpdate({
      target: profiles.userId,
      set: { applicationAnswers: answers, updatedAt: new Date() },
    });
  return answers;
}
