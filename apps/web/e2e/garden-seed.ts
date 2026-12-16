import { withDb } from "./helpers";

/** A company of its own with roles and applicants, for the skills garden specs. */
export async function plantGarden(
  tag: string,
  people: { name: string; skills: string; outcome?: string; role: 0 | 1 | 2; stage?: string }[],
  roleCount = 2,
) {
  const { companies, companyMembers, jobs, profiles, users } = await import("@samepath/db");
  const { addBlock, updateProfile } = await import("@samepath/members");
  const { applyToJob, moveCandidate, postJob } = await import("@samepath/employers");
  const { eq } = await import("drizzle-orm");
  return withDb(async (db) => {
    const [c] = await db
      .insert(companies)
      .values({ name: `Greenhouse ${tag}`, domain: `greenhouse-${tag}.example` })
      .returning();
    const owner = `owner@greenhouse-${tag}.example`;
    const [o] = await db.insert(users).values({ email: owner, name: "Olive Park" }).returning();
    await db.insert(companyMembers).values({ companyId: c!.id, userId: o!.id, role: "owner" });
    const roles: string[] = [];
    for (const [title, must] of [
      ["Workforce planner", "SQL, Forecasting, Excel"],
      ["Support lead", "Coaching, Zendesk"],
      ["Data analyst", "SQL, Python, Tableau"],
    ].slice(0, roleCount) as [string, string][]) {
      const id = await postJob(db, c!.id, {
        title,
        location: "Remote",
        remoteType: "remote",
        employmentType: "full_time",
        salaryMin: "70000",
        salaryMax: "90000",
        salaryPeriod: "year",
        description:
          `${title} for a growing team. You will plan, coach and report every week. `.repeat(3),
        applyMethod: "samepath",
        mustHaveSkills: must,
      });
      await db
        .update(jobs)
        .set({ reviewStatus: "approved", postedAt: new Date() })
        .where(eq(jobs.id, id));
      roles.push(id);
    }
    for (const [i, p] of people.entries()) {
      const [u] = await db
        .insert(users)
        .values({
          email: `p${String(i)}-${tag}@example.com`,
          name: p.name,
          emailVerified: new Date(),
        })
        .returning();
      await updateProfile(db, u!.id, {
        headline: `${p.name.split(" ")[0]!} plans and grows teams`,
        salaryFloor: "",
        visibleToRecruiters: true,
        remotePref: "remote",
        locations: "Denver",
      });
      await db
        .update(profiles)
        .set({ displayName: p.name, isPublic: true, handle: `p${String(i)}-${tag}` })
        .where(eq(profiles.userId, u!.id));
      await addBlock(db, u!.id, {
        title: "Analyst",
        org: "Sage & Co",
        outcomes: p.outcome ?? "",
        skills: p.skills,
      });
      const jobId = roles[p.role]!;
      await applyToJob(db, { jobId, userId: u!.id });
      if (p.stage)
        await moveCandidate(db, {
          companyId: c!.id,
          jobId,
          userId: u!.id,
          stage: p.stage,
          actorId: o!.id,
        });
    }
    return { companyId: c!.id, owner };
  });
}
