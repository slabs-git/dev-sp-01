import { users } from "@samepath/db";
import { createTestDb } from "@samepath/db/testing";
import { sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import {
  ANSWER_QUESTIONS,
  AnswersInput,
  getAnswers,
  getProfile,
  setAnswers,
} from "../src/index.js";

describe("AnswersInput", () => {
  it("trims, drops blanks and unknown questions", () => {
    expect(
      AnswersInput.parse({ intro: "  Hi there \r\n ", pay: "   ", nope: "x", start: "2 weeks" }),
    ).toEqual({ intro: "Hi there", start: "2 weeks" });
  });

  it("refuses an answer over its question's length", () => {
    const start = ANSWER_QUESTIONS.find((q) => q.id === "start")!;
    expect(AnswersInput.safeParse({ start: "x".repeat(start.max + 1) }).success).toBe(false);
    expect(AnswersInput.safeParse({ start: "x".repeat(start.max) }).success).toBe(true);
  });
});

const url = process.env.DATABASE_URL;
if (!url && process.env.CI) throw new Error("DATABASE_URL must be set in CI");
const testDb = url ? await createTestDb("answers") : undefined;
afterAll(() => testDb?.close());

describe.skipIf(!testDb)("saved application answers", () => {
  const db = testDb!.db;
  let alex: string;
  let sam: string;

  beforeEach(async () => {
    await db.execute(sql`truncate users cascade`);
    const [x, y] = await db
      .insert(users)
      .values([{ email: "alex@example.com" }, { email: "sam@example.com" }])
      .returning();
    alex = x!.id;
    sam = y!.id;
  });

  it("starts empty, even with no profile row", async () => {
    expect(await getAnswers(db, alex)).toEqual({});
  });

  it("saves, replaces and clears answers per person", async () => {
    await setAnswers(db, alex, { intro: "Backend engineer", pay: "$150k-$170k" });
    expect(await getAnswers(db, alex)).toEqual({ intro: "Backend engineer", pay: "$150k-$170k" });
    expect(await getAnswers(db, sam)).toEqual({});

    await setAnswers(db, alex, { intro: "Backend engineer", pay: "" });
    expect(await getAnswers(db, alex)).toEqual({ intro: "Backend engineer" });
    await setAnswers(db, alex, {});
    expect(await getAnswers(db, alex)).toEqual({});
  });

  it("leaves the rest of the profile alone", async () => {
    const before = await getProfile(db, alex);
    await setAnswers(db, alex, { start: "Two weeks" });
    const after = await getProfile(db, alex);
    expect(after.headline).toEqual(before.headline);
    expect(after.blocks).toEqual(before.blocks);
  });
});
