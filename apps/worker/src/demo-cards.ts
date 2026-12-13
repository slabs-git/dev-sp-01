/**
 * Demo public cards for end-to-end tests and offline development: fictional people on example.com
 * addresses. They show that tiers follow completion and verification, not tenure: a career changer
 * with a career break reaches Evergreen, a long career with gaps in the profile sits at Bloom, and a
 * new graduate starts as a Seed.
 */
import { blockVerifications, users, type Db } from "@samepath/db";
import {
  addBlock,
  updateProfile,
  updatePublicSettings,
  type BlockType,
  type CardFinish,
  type FlairId,
} from "@samepath/members";
import { sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";

type Proof = { domain: string } | { vouch: string };

type DemoBlock = {
  type: BlockType;
  title: string;
  org: string;
  start?: string;
  end?: string;
  outcomes: string[];
  skills: string;
  proofs?: Proof[];
  credentialUrl?: string;
};

const CARDS: {
  handle: string;
  name: string;
  finish: CardFinish;
  indexable: boolean;
  headline: string;
  targets: string;
  locations: string;
  remote: "remote" | "hybrid" | "onsite" | "unknown";
  flair?: FlairId[];
  blocks: DemoBlock[];
}[] = [
  {
    handle: "demo-mae-lindqvist",
    name: "Mae Lindqvist",
    finish: "terracotta",
    indexable: true,
    headline: "Former teacher turned UX designer who makes forms people can finish",
    targets: "UX designer, Product designer",
    locations: "Chicago, IL",
    remote: "hybrid",
    flair: ["career-changer", "mentor"],
    blocks: [
      {
        type: "certification",
        title: "Accessibility Core Competencies",
        org: "Example Accessibility Association",
        start: "2024-05",
        outcomes: [],
        skills: "Accessibility",
        credentialUrl: "https://credentials.example.org/demo-mae-a11y",
      },
      {
        type: "volunteer",
        title: "Volunteer sign-up redesign",
        org: "Northside Food Bank",
        start: "2023-02",
        end: "2023-08",
        outcomes: [
          "Finished sign-ups went from 40% to 85%",
          "Cut no-shows by sending a reminder text",
        ],
        skills: "Figma, UX research, Prototyping",
        proofs: [{ vouch: "client" }],
      },
      {
        type: "education",
        title: "UX design certificate",
        org: "City College evening course",
        start: "2022-01",
        end: "2022-12",
        outcomes: ["Capstone: an accessible bus-times app tested with 12 riders"],
        skills: "Accessibility, Design systems, Figma",
        proofs: [{ vouch: "teacher" }],
      },
      {
        type: "break",
        title: "Caring for a parent",
        org: "",
        start: "2019-07",
        end: "2021-12",
        outcomes: [],
        skills: "",
      },
      {
        type: "experience",
        title: "Middle school science teacher",
        org: "Lakeview School",
        start: "2012-08",
        end: "2019-06",
        outcomes: ["Built a hands-on curriculum 300 students a year used"],
        skills: "Communication, Public speaking, Mentoring",
        proofs: [{ vouch: "colleague" }],
      },
    ],
  },
  {
    handle: "demo-ren-okafor",
    name: "Ren Okafor",
    finish: "fern",
    indexable: false,
    headline: "Data engineer who builds pipelines analysts actually trust",
    targets: "Staff data engineer",
    locations: "Denver, CO",
    remote: "remote",
    blocks: [
      {
        type: "experience",
        title: "Senior Data Engineer",
        org: "Ochre Analytics",
        start: "2016-03",
        outcomes: ["Cut warehouse spend 38% by moving hot tables to incremental models"],
        skills: "Python, SQL, dbt, Airflow, Snowflake",
        proofs: [{ domain: "ochre.example" }],
      },
      {
        type: "experience",
        title: "Data Engineer",
        org: "Sage Payments",
        start: "2009-01",
        end: "2016-02",
        outcomes: [],
        skills: "Python, Kafka, Spark",
      },
      {
        type: "education",
        title: "BS Computer Science",
        org: "State University",
        start: "2005-09",
        end: "2009-06",
        outcomes: [],
        skills: "Java",
      },
    ],
  },
  {
    handle: "demo-ash-patel",
    name: "Ash Patel",
    finish: "ochre",
    indexable: false,
    headline: "New graduate looking for a first support role",
    targets: "",
    locations: "",
    remote: "unknown",
    blocks: [
      {
        type: "education",
        title: "Associate degree in Business",
        org: "Riverside Community College",
        outcomes: [],
        skills: "Excel",
      },
    ],
  },
];

/** Reset and load the demo cards. Idempotent. Returns how many were loaded. */
export async function loadDemoCards(db: Db): Promise<number> {
  const emails = CARDS.map((c) => `${c.handle}@example.com`);
  await db.execute(sql`delete from users where email in ${emails}`);
  for (const c of CARDS) {
    const [u] = await db
      .insert(users)
      .values({
        email: `${c.handle}@example.com`,
        name: c.name,
        createdAt: new Date("2026-01-15T00:00:00Z"),
      })
      .returning({ id: users.id });
    if (!u) throw new Error(`demo card ${c.handle} has no user`);
    await updateProfile(db, u.id, {
      headline: c.headline,
      targetTitles: c.targets,
      salaryFloor: "150000",
      locations: c.locations,
      remotePref: c.remote,
      visibleToRecruiters: false,
    });
    for (const [i, b] of c.blocks.entries()) {
      const blockId = await addBlock(db, u.id, {
        type: b.type,
        title: b.title,
        org: b.org,
        start: b.start ?? "",
        end: b.end ?? "",
        outcomes: b.outcomes,
        skills: b.skills,
        credentialUrl: b.credentialUrl ?? "",
      });
      // Demo proofs are inserted as already confirmed; real ones arrive through emailed links.
      for (const [j, p] of (b.proofs ?? []).entries()) {
        await db.insert(blockVerifications).values({
          blockId,
          kind: "domain" in p ? "work_email" : "vouch",
          email: `demo-proof-${String(i)}-${String(j)}@${"domain" in p ? p.domain : "example.org"}`,
          domain: "domain" in p ? p.domain : null,
          relationship: "vouch" in p ? p.vouch : null,
          tokenHash: randomUUID(),
          expiresAt: new Date("2026-02-15T00:00:00Z"),
          confirmedAt: new Date("2026-01-20T00:00:00Z"),
        });
      }
    }
    const saved = await updatePublicSettings(db, u.id, {
      isPublic: true,
      handle: c.handle,
      displayName: c.name,
      isIndexable: c.indexable,
      cardFinish: c.finish,
      flair: c.flair ?? [],
    });
    if (!saved.ok) throw new Error(`demo card ${c.handle}: ${saved.message}`);
  }
  return CARDS.length;
}
