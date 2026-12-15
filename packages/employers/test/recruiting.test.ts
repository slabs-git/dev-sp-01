import { companies, companyMembers, jobs, notifications, sources, users } from "@samepath/db";
import { createTestDb } from "@samepath/db/testing";
import { addBlock, setMutedTypes, updateProfile } from "@samepath/members";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import {
  acceptTeamInvite,
  addCandidateNote,
  candidateDetail,
  candidateThread,
  canManage,
  collaboratorJobIds,
  declineInvite,
  employerThread,
  getTeamInvite,
  inviteCandidate,
  invitesFor,
  inviteTeammate,
  isStage,
  jobAccess,
  jobPipeline,
  jobTeam,
  matchCandidates,
  moveCandidate,
  notifyNewCandidates,
  pipelineCounts,
  removeCollaborator,
  removeFromPipeline,
  removeTeammate,
  replyInterested,
  revokeTeamInvite,
  sendCandidateMessage,
  sendEmployerMessage,
  setCandidateVote,
  shortlistCandidate,
  teamFor,
  teamRole,
} from "../src/index.js";

const url = process.env.DATABASE_URL;
if (!url && process.env.CI) throw new Error("DATABASE_URL must be set in CI");
const testDb = url ? await createTestDb("employer_recruiting") : undefined;
afterAll(() => testDb?.close());

const NOW = new Date("2026-11-28T12:00:00Z");
const DAY = 86_400_000;
const MIN = 60_000;
const DESCRIPTION =
  "Build our data platform with Python, SQL, dbt and Airflow on AWS. You will own pipelines end to end. ".repeat(
    8,
  );
const NONE = "00000000-0000-4000-8000-000000000000";

describe.skipIf(!testDb)("recruiting tools", () => {
  const db = testDb!.db;
  let company: string;
  let other: string;
  let jobId: string;
  let secondJob: string;
  let otherJob: string;
  let owner: string;
  let recruiter: string;

  const user = async (email: string, name: string | null = null, verified = true) => {
    const [u] = await db
      .insert(users)
      .values({ email, name, emailVerified: verified ? NOW : null })
      .returning();
    return u!;
  };
  const candidate = async (
    email: string,
    name: string,
    skills = "Python, SQL, dbt",
    open = true,
  ) => {
    const u = await user(email, name);
    await updateProfile(db, u.id, {
      headline: "Data engineer",
      salaryFloor: "",
      visibleToRecruiters: open,
      remotePref: "remote",
      locations: "Denver",
    });
    await addBlock(db, u.id, { title: "Data Engineer", org: "Acme", outcomes: "Cut cost", skills });
    return u.id;
  };
  const job = async (companyId: string, sourceId: string, n: number, title: string) => {
    const [j] = await db
      .insert(jobs)
      .values({
        companyId,
        sourceId,
        externalId: String(n),
        title,
        normalizedTitle: title.toLowerCase(),
        descriptionHtml: "",
        descriptionText: DESCRIPTION,
        fingerprint: `fp-${String(n)}`,
        applyUrl: `https://example.com/jobs/${String(n)}`,
        postedAt: new Date(NOW.getTime() - 10 * DAY),
      })
      .returning();
    return j!.id;
  };

  beforeEach(async () => {
    await db.execute(sql`truncate users, companies, sources, jobs, skills cascade`);
    const [c, o] = await db
      .insert(companies)
      .values([
        { name: "Fernwood Labs", domain: "fernwood.example" },
        { name: "Other Co", domain: "other.example" },
      ])
      .returning();
    company = c!.id;
    other = o!.id;
    const [s, s2] = await db
      .insert(sources)
      .values([
        { kind: "ats", name: "greenhouse:fernwood", companyId: company },
        { kind: "ats", name: "greenhouse:other", companyId: other },
      ])
      .returning();
    jobId = await job(company, s!.id, 1, "Senior Data Engineer");
    secondJob = await job(company, s!.id, 2, "Analytics Engineer");
    otherJob = await job(other, s2!.id, 3, "Data Engineer");
    owner = (await user("olive@fernwood.example", "Olive Park")).id;
    recruiter = (await user("jordan@fernwood.example", "Jordan Lee")).id;
    await db.insert(companyMembers).values([
      { companyId: company, userId: owner, role: "owner" },
      { companyId: company, userId: recruiter, role: "recruiter" },
    ]);
  });

  it("invites a hiring manager to specific roles and limits what they can reach", async () => {
    const invite = (email: string, role: string, jobIds: string[] = []) =>
      inviteTeammate(db, { companyId: company, invitedBy: recruiter, email, role, jobIds }, NOW);

    expect(await invite("not an email", "recruiter")).toMatchObject({ ok: false, field: "email" });
    expect(await invite("sam@gmail.com", "recruiter")).toMatchObject({
      ok: false,
      field: "email",
      message: expect.stringContaining("fernwood.example") as string,
    });
    expect(await invite("sam@fernwood.example", "admin")).toMatchObject({
      ok: false,
      field: "role",
    });
    // A hiring manager needs a role, and it must be one of this company's.
    expect(
      await invite("sam@fernwood.example", "hiring_manager", [otherJob, "nope"]),
    ).toMatchObject({ ok: false, field: "jobs" });
    expect(
      await inviteTeammate(db, {
        companyId: NONE,
        invitedBy: recruiter,
        email: "sam@fernwood.example",
        role: "recruiter",
        jobIds: [],
      }),
    ).toMatchObject({ ok: false });
    expect(await invite("jordan@fernwood.example", "recruiter")).toMatchObject({
      ok: false,
      message: "They’re already on the team and can see every role.",
    });

    const first = await invite("Sam@Fernwood.example", "hiring_manager", [jobId]);
    // Asking again replaces the first link.
    const sent = await invite("sam@fernwood.example", "hiring_manager", [jobId]);
    if (!first.ok || !sent.ok || !first.token || !sent.token) throw new Error("expected invites");
    expect(sent).toMatchObject({
      outcome: "invited",
      email: "sam@fernwood.example",
      companyName: "Fernwood Labs",
      jobTitles: ["Senior Data Engineer"],
    });
    expect(await getTeamInvite(db, first.token, NOW)).toBeNull();
    expect(await getTeamInvite(db, "short")).toBeNull();
    expect(await getTeamInvite(db, sent.token, NOW)).toMatchObject({
      companyName: "Fernwood Labs",
      role: "hiring_manager",
      inviterName: "Jordan Lee",
      state: "open",
      jobs: [{ id: jobId, title: "Senior Data Engineer" }],
    });
    expect((await teamFor(db, company, NOW)).invites).toMatchObject([
      { email: "sam@fernwood.example", role: "hiring_manager", jobs: [{ id: jobId }] },
    ]);

    // Only the invited, verified address can accept, and only in time.
    const sam = await user("sam@fernwood.example", "Sam Ortiz");
    const stranger = await user("eve@fernwood.example", "Eve");
    const unverified = await user("sam2@fernwood.example", "Sam", false);
    expect(await acceptTeamInvite(db, "x".repeat(43), sam, NOW)).toEqual({
      ok: false,
      reason: "not_found",
    });
    expect(await acceptTeamInvite(db, sent.token, stranger, NOW)).toEqual({
      ok: false,
      reason: "wrong_email",
    });
    expect(
      await acceptTeamInvite(db, sent.token, { ...unverified, email: sam.email }, NOW),
    ).toEqual({ ok: false, reason: "unverified" });
    expect(await acceptTeamInvite(db, sent.token, sam, new Date(NOW.getTime() + 15 * DAY))).toEqual(
      { ok: false, reason: "expired" },
    );
    expect(await acceptTeamInvite(db, sent.token, sam, NOW)).toEqual({
      ok: true,
      companyId: company,
      jobId,
    });
    expect((await getTeamInvite(db, sent.token, NOW))?.state).toBe("accepted");

    expect(await teamRole(db, sam.id, company)).toBe("hiring_manager");
    expect(await teamRole(db, sam.id, "nope")).toBeNull();
    expect(canManage("hiring_manager")).toBe(false);
    expect(canManage("owner")).toBe(true);
    expect(await jobAccess(db, sam.id, company, jobId)).toBe("review");
    expect(await jobAccess(db, sam.id, company, secondJob)).toBeNull();
    expect(await jobAccess(db, recruiter, company, secondJob)).toBe("manage");
    expect(await jobAccess(db, recruiter, company, otherJob)).toBeNull();
    expect(await jobAccess(db, recruiter, company, "nope")).toBeNull();
    expect(await jobAccess(db, stranger.id, company, jobId)).toBeNull();
    expect([...(await collaboratorJobIds(db, sam.id, company))]).toEqual([jobId]);
    expect((await jobTeam(db, company, jobId)).map((t) => t.name)).toEqual([
      "Olive Park",
      "Jordan Lee",
      "Sam Ortiz",
    ]);
    expect((await jobTeam(db, company, secondJob)).map((t) => t.name)).toEqual([
      "Olive Park",
      "Jordan Lee",
    ]);
    expect(await jobTeam(db, "nope", jobId)).toEqual([]);

    // Someone already on the team is added to more roles without another email.
    expect(await invite("sam@fernwood.example", "hiring_manager", [secondJob])).toMatchObject({
      ok: true,
      outcome: "added",
      token: null,
      userId: sam.id,
    });
    const team = await teamFor(db, company, NOW);
    expect(team.invites).toEqual([]);
    expect(team.members.map((m) => [m.name, m.role, m.jobs.length])).toEqual([
      ["Olive Park", "owner", 0],
      ["Jordan Lee", "recruiter", 0],
      ["Sam Ortiz", "hiring_manager", 2],
    ]);
    expect(await teamFor(db, "nope")).toEqual({ members: [], invites: [] });

    expect(await removeCollaborator(db, company, secondJob, sam.id)).toBe(true);
    expect(await removeCollaborator(db, company, secondJob, sam.id)).toBe(false);
    expect(await removeCollaborator(db, company, "nope", sam.id)).toBe(false);

    // Removing: not yourself, not an owner, and recruiters only remove hiring managers.
    const remove = (actorId: string, userId: string) =>
      removeTeammate(db, { companyId: company, actorId, userId });
    expect(await remove(owner, owner)).toMatchObject({ ok: false });
    expect(await remove(recruiter, owner)).toMatchObject({ ok: false });
    expect(await remove(sam.id, recruiter)).toMatchObject({ ok: false });
    expect(await remove(owner, stranger.id)).toEqual({
      ok: false,
      message: "They’re not on the team.",
    });
    expect(await remove(recruiter, sam.id)).toEqual({ ok: true });
    expect(await teamRole(db, sam.id, company)).toBeNull();
    expect(await jobAccess(db, sam.id, company, jobId)).toBeNull();
    expect(await remove(owner, recruiter)).toEqual({ ok: true });

    // Promoting a hiring manager to recruiter, and revoking a pending invite.
    await db
      .insert(companyMembers)
      .values({ companyId: company, userId: sam.id, role: "hiring_manager" });
    expect(await invite("sam@fernwood.example", "recruiter")).toMatchObject({
      ok: true,
      outcome: "added",
    });
    expect(await teamRole(db, sam.id, company)).toBe("recruiter");
    const pending = await invite("new@fernwood.example", "recruiter");
    if (!pending.ok) throw new Error("expected an invite");
    const [row] = (await teamFor(db, company, NOW)).invites;
    expect(await revokeTeamInvite(db, other, row!.id)).toBe(false);
    expect(await revokeTeamInvite(db, company, "nope")).toBe(false);
    expect(await revokeTeamInvite(db, company, row!.id)).toBe(true);
    expect((await teamFor(db, company, NOW)).invites).toEqual([]);
  });

  it("tracks candidates through a role's pipeline with the team's notes and votes", async () => {
    const mae = await candidate("mae@example.com", "Mae Rivera");
    const ren = await candidate("ren@example.com", "Ren Abara", "Python");
    const closed = await candidate("kim@example.com", "Kim Doe", "Python", false);
    const add = (userId: string, companyId = company, job = jobId) =>
      shortlistCandidate(db, { companyId, jobId: job, userId, addedBy: recruiter });

    expect(await add(mae, other)).toEqual({ ok: false, message: "That role wasn’t found." });
    expect(await add("nope")).toEqual({ ok: false, message: "That candidate wasn’t found." });
    expect(await add(closed)).toEqual({
      ok: false,
      message: "That candidate isn’t open to work any more.",
    });
    expect(await add(mae)).toEqual({ ok: true });
    expect(await add(mae)).toEqual({ ok: true });
    expect(await add(ren)).toEqual({ ok: true });
    expect((await matchCandidates(db, company, jobId, { now: NOW }))?.candidates[0]).toMatchObject({
      name: "Mae R.",
      stage: "shortlisted",
      isNew: false,
    });

    // Notes and votes need the candidate to be in the pipeline.
    const note = (userId: string, body: string, authorId = owner) =>
      addCandidateNote(db, { companyId: company, jobId, userId, authorId, body });
    expect(await note(mae, "  ")).toEqual({ ok: false, message: "Write a note first." });
    expect(await note(mae, "x".repeat(2001))).toMatchObject({ ok: false });
    expect(await note(closed, "Hello")).toMatchObject({ ok: false });
    expect(await note(mae, "Strong on dbt. Let’s talk.")).toEqual({ ok: true, addedBy: recruiter });
    const vote = (userId: string, v: string, authorId = owner) =>
      setCandidateVote(db, { companyId: company, jobId, userId, authorId, vote: v }, NOW);
    expect(await vote(mae, "maybe")).toEqual({ ok: false });
    expect(await vote(closed, "up")).toEqual({ ok: false });
    expect(await vote(mae, "up")).toEqual({ ok: true, vote: "up", addedBy: recruiter });
    expect(await vote(mae, "down")).toMatchObject({ vote: "down" });
    expect(await vote(mae, "down")).toMatchObject({ vote: null });
    expect(await vote(mae, "up")).toMatchObject({ vote: "up" });
    expect(await vote(mae, "down", recruiter)).toMatchObject({ vote: "down" });

    // Inviting moves a shortlisted person to contacted; moving by hand works for any stage.
    expect(isStage("hired")).toBe(true);
    expect(
      await inviteCandidate(db, { companyId: company, jobId, userId: mae, invitedBy: recruiter }),
    ).toMatchObject({ ok: true });
    const move = (userId: string, stage: string, companyId = company) =>
      moveCandidate(db, { companyId, jobId, userId, stage }, NOW);
    expect(await move(ren, "promoted")).toBe(false);
    expect(await move(ren, "interviewing", other)).toBe(false);
    expect(await move(ren, "interviewing")).toBe(true);

    const board = await jobPipeline(db, company, jobId, owner, NOW);
    expect(board?.map((c) => [c.stage, c.cards.map((x) => x.candidate.name)])).toEqual([
      ["shortlisted", []],
      ["contacted", ["Mae R."]],
      ["applied", []],
      ["screening", []],
      ["interviewing", ["Ren A."]],
      ["offer", []],
      ["hired", []],
      ["passed", []],
    ]);
    expect(board?.[1]?.cards[0]).toMatchObject({
      votes: { up: 1, down: 1, mine: "up" },
      notes: 1,
      awaitingReply: false,
      candidate: { invited: true, score: 60, hidden: false },
    });
    expect(await jobPipeline(db, other, jobId, owner)).toBeNull();

    const detail = await candidateDetail(db, company, jobId, mae, owner, NOW);
    expect(detail).toMatchObject({
      stage: "contacted",
      votes: [
        { name: "Olive Park", vote: "up", mine: true },
        { name: "Jordan Lee", vote: "down", mine: false },
      ],
      notes: [{ author: "Olive Park", mine: true, body: "Strong on dbt. Let’s talk." }],
    });
    expect(await candidateDetail(db, other, jobId, mae, owner)).toBeNull();
    expect(await candidateDetail(db, company, jobId, "nope", owner)).toBeNull();
    expect(await candidateDetail(db, company, jobId, NONE, owner)).toBeNull();
    // Someone who was never open to work and isn't in the pipeline can't be looked up.
    expect(await candidateDetail(db, company, jobId, closed, owner)).toBeNull();

    // If they turn "open to work" off, the team keeps the name and nothing else.
    await updateProfile(db, ren, {
      headline: "Data engineer",
      salaryFloor: "",
      visibleToRecruiters: false,
      remotePref: "remote",
      locations: "",
    });
    expect((await candidateDetail(db, company, jobId, ren, owner, NOW))?.candidate).toMatchObject({
      name: "Ren A.",
      hidden: true,
      headline: "",
      matched: [],
      recent: [],
    });

    expect((await pipelineCounts(db, company)).get(jobId)).toEqual({
      active: 2,
      interested: 0,
      awaitingReply: 0,
    });
    expect(await pipelineCounts(db, "nope")).toEqual(new Map());

    expect(await removeFromPipeline(db, other, jobId, mae)).toBe(false);
    expect(await removeFromPipeline(db, company, "nope", mae)).toBe(false);
    expect(await removeFromPipeline(db, company, jobId, mae)).toBe(true);
    expect((await candidateDetail(db, company, jobId, mae, owner, NOW))?.notes).toEqual([]);
  });

  it("opens a conversation only when the candidate says they’re interested", async () => {
    const mae = await candidate("mae@example.com", "Mae Rivera");
    const ren = await candidate("ren@example.com", "Ren Abara");
    await inviteCandidate(db, {
      companyId: company,
      jobId,
      userId: mae,
      invitedBy: recruiter,
      note: "Loved your dbt work.",
    });
    const [invite] = await invitesFor(db, mae);
    const inviteId = invite!.id;
    const fromTeam = (body: string, at: Date, senderId = recruiter, candidateId = mae) =>
      sendEmployerMessage(db, { companyId: company, jobId, candidateId, senderId, body }, at);

    // Until they reply, the employer can't write and there is no thread to write in.
    expect(await fromTeam("Hello?", NOW)).toEqual({
      ok: false,
      message: "You can write once they’ve replied that they’re interested.",
    });
    expect(
      await sendCandidateMessage(db, { userId: mae, inviteId, body: "Hi" }, NOW),
    ).toMatchObject({ ok: false });
    expect(await fromTeam("Hello?", NOW, recruiter, ren)).toMatchObject({ ok: false });
    expect(await fromTeam("Hello?", NOW, recruiter, "nope")).toMatchObject({ ok: false });
    expect(await replyInterested(db, ren, jobId)).toMatchObject({ ok: false });
    expect(await replyInterested(db, mae, "nope")).toMatchObject({ ok: false });
    expect(await replyInterested(db, mae, jobId, "x".repeat(2001), NOW)).toMatchObject({
      ok: false,
    });

    const opened = await replyInterested(db, mae, jobId, "", NOW);
    expect(opened).toMatchObject({
      ok: true,
      inviteId,
      jobTitle: "Senior Data Engineer",
      companyName: "Fernwood Labs",
      candidateName: "Mae R.",
      body: "I’m interested in this role.",
      email: true,
      team: [{ userId: recruiter, email: "jordan@fernwood.example" }],
    });
    expect((await pipelineCounts(db, company)).get(jobId)).toEqual({
      active: 1,
      interested: 1,
      awaitingReply: 1,
    });
    expect((await jobPipeline(db, company, jobId, owner, NOW))?.[1]?.cards[0]).toMatchObject({
      awaitingReply: true,
      candidate: { interested: true },
    });

    // Both sides write. A quick second message isn't emailed again; a reply after a pause is.
    const reply = await fromTeam("Great. Does Thursday work?", new Date(NOW.getTime() + 5 * MIN));
    expect(reply).toMatchObject({
      ok: true,
      senderName: "Jordan at Fernwood Labs",
      candidateEmail: "mae@example.com",
      email: true,
    });
    expect(await fromTeam("  ", NOW)).toEqual({ ok: false, message: "Write a message first." });
    expect(await fromTeam("x".repeat(2001), NOW)).toMatchObject({ ok: false });
    expect(await fromTeam("Or Friday.", new Date(NOW.getTime() + 6 * MIN), owner)).toMatchObject({
      ok: true,
      senderName: "Olive at Fernwood Labs",
      email: false,
    });
    const back = await sendCandidateMessage(
      db,
      { userId: mae, inviteId, body: "Thursday is good." },
      new Date(NOW.getTime() + 60 * MIN),
    );
    expect(back).toMatchObject({ ok: true, senderName: "Mae R.", email: true });
    if (!back.ok) throw new Error("expected a message");
    expect(back.team.map((t) => t.userId).sort()).toEqual([owner, recruiter].sort());
    expect(await sendCandidateMessage(db, { userId: ren, inviteId, body: "Hi" })).toMatchObject({
      ok: false,
    });
    expect(
      await sendCandidateMessage(db, { userId: mae, inviteId: "nope", body: "Hi" }),
    ).toMatchObject({ ok: false });
    expect(await sendCandidateMessage(db, { userId: mae, inviteId, body: "" })).toMatchObject({
      ok: false,
    });

    const mine = await candidateThread(db, mae, inviteId);
    expect(mine).toMatchObject({
      title: "Senior Data Engineer",
      company: "Fernwood Labs",
      note: "Loved your dbt work.",
      jobOpen: true,
      response: "interested",
    });
    expect(mine?.messages.map((m) => [m.sender, m.body])).toEqual([
      ["You", "I’m interested in this role."],
      ["Jordan at Fernwood Labs", "Great. Does Thursday work?"],
      ["Olive at Fernwood Labs", "Or Friday."],
      ["You", "Thursday is good."],
    ]);
    expect(await candidateThread(db, ren, inviteId)).toBeNull();
    expect(await candidateThread(db, mae, "nope")).toBeNull();
    expect(await candidateThread(db, mae, NONE)).toBeNull();
    const theirs = await employerThread(db, company, jobId, mae);
    expect(theirs).toMatchObject({
      inviteId,
      response: "interested",
      note: "Loved your dbt work.",
    });
    expect(theirs?.messages[0]?.sender).toBe("Mae R.");
    expect(await employerThread(db, other, jobId, mae)).toBeNull();
    expect(await employerThread(db, company, jobId, "nope")).toBeNull();
    expect((await invitesFor(db, mae))[0]).toMatchObject({
      response: "interested",
      messages: 4,
      awaitingYou: false,
    });

    // Ending the conversation closes it for both sides and moves them to passed.
    expect(await declineInvite(db, mae, jobId, NOW)).toMatchObject({ invitedBy: recruiter });
    expect(await fromTeam("One more thing", NOW)).toMatchObject({ ok: false });
    expect(await sendCandidateMessage(db, { userId: mae, inviteId, body: "Hi" })).toMatchObject({
      ok: false,
    });
    expect(
      (await jobPipeline(db, company, jobId, owner, NOW))?.find((c) => c.stage === "passed")
        ?.cards[0],
    ).toMatchObject({
      stage: "passed",
      candidate: { declined: true, interested: false },
    });
    // They can change their mind while the role is open, with a message of their own.
    expect(await replyInterested(db, mae, jobId, "Actually, yes.", NOW)).toMatchObject({
      ok: true,
      body: "Actually, yes.",
    });
    expect((await jobPipeline(db, company, jobId, owner, NOW))?.[1]?.cards).toHaveLength(1);
    await db.update(jobs).set({ closedAt: NOW }).where(eq(jobs.id, jobId));
    await declineInvite(db, mae, jobId, NOW);
    expect(await replyInterested(db, mae, jobId, "", NOW)).toEqual({
      ok: false,
      message: "That role has closed.",
    });
  });

  it("tells each role’s team about strong matches once", async () => {
    const sam = (await user("sam@fernwood.example", "Sam Ortiz")).id;
    await db
      .insert(companyMembers)
      .values({ companyId: company, userId: sam, role: "hiring_manager" });
    const added = await inviteTeammate(db, {
      companyId: company,
      invitedBy: owner,
      email: "sam@fernwood.example",
      role: "hiring_manager",
      jobIds: [jobId],
    });
    expect(added).toMatchObject({ ok: true, outcome: "added" });
    await setMutedTypes(db, recruiter, ["new_candidates"]);

    const mae = await candidate("mae@example.com", "Mae Rivera");
    await candidate("ren@example.com", "Ren Abara");
    await candidate("weak@example.com", "Wes Weak", "Python");
    await candidate("off@example.com", "Otto Off", "Python, SQL, dbt", false);
    // Someone already invited isn't news.
    await inviteCandidate(db, { companyId: company, jobId, userId: mae, invitedBy: recruiter });

    const first = await notifyNewCandidates(db, { now: NOW });
    // Two roles at Fernwood have news; Other Co has nobody to tell.
    expect(first.roles).toBe(2);
    // Owner and recruiter hear about both roles, the hiring manager about theirs only.
    expect(first.notified).toBe(5);
    expect(first.digests.map((d) => [d.email, d.roles.map((r) => [r.title, r.count])])).toEqual([
      [
        "olive@fernwood.example",
        [
          ["Senior Data Engineer", 1],
          ["Analytics Engineer", 2],
        ],
      ],
      ["sam@fernwood.example", [["Senior Data Engineer", 1]]],
    ]);
    const [n] = await db.select().from(notifications).where(eq(notifications.userId, sam));
    expect(n).toMatchObject({
      type: "new_candidates",
      title: "1 new strong match for Senior Data Engineer",
      url: `/employers/jobs/${jobId}?company=${company}#candidates`,
    });
    const shown = await matchCandidates(db, company, jobId, { now: NOW });
    expect(Object.fromEntries(shown?.candidates.map((c) => [c.name, c.isNew]) ?? [])).toEqual({
      "Mae R.": false,
      "Ren A.": true,
      "Wes W.": false,
    });
    const later = new Date(NOW.getTime() + 4 * DAY);
    expect(
      (await matchCandidates(db, company, jobId, { now: later }))?.candidates.some((c) => c.isNew),
    ).toBe(false);

    // Nothing new the next day; a new person the day after is the only one mentioned.
    expect(await notifyNewCandidates(db, { now: new Date(NOW.getTime() + DAY) })).toEqual({
      roles: 0,
      notified: 0,
      digests: [],
    });
    await candidate("new@example.com", "Nia New");
    const next = await notifyNewCandidates(db, { now: new Date(NOW.getTime() + 2 * DAY) });
    expect(next.roles).toBe(2);
    expect(next.digests[0]?.roles.map((r) => r.count)).toEqual([1, 1]);

    await db.execute(sql`truncate company_members cascade`);
    expect(await notifyNewCandidates(db, { now: NOW })).toEqual({
      roles: 0,
      notified: 0,
      digests: [],
    });
  });
});
