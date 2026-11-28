/**
 * Demo public cards for end-to-end tests and offline development: fictional people on
 * example.com addresses, one per rarity band so every card style can be seen.
 */
import { users, type Db } from "@samepath/db";
import { addBlock, updateProfile, updatePublicSettings, type CardFinish } from "@samepath/members";
import { sql } from "drizzle-orm";

type DemoBlock = {
  type: "experience" | "project" | "education";
  title: string;
  org: string;
  start?: string;
  end?: string;
  outcomes: string[];
  skills: string;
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
  blocks: DemoBlock[];
}[] = [
  {
    handle: "demo-ren-okafor",
    name: "Ren Okafor",
    finish: "fern",
    indexable: true,
    headline: "Data engineer who builds pipelines analysts actually trust",
    targets: "Staff data engineer, Analytics engineering lead",
    locations: "Denver, CO",
    remote: "remote",
    blocks: [
      {
        type: "experience",
        title: "Senior Data Engineer",
        org: "Ochre Analytics",
        start: "2021-03",
        outcomes: [
          "Cut warehouse spend 38% by moving hot tables to incremental models",
          "Built the claims pipeline 60 analysts use every day",
          "Brought on-call pages from 25 a month to 3",
        ],
        skills: "Python, SQL, dbt, Airflow, Snowflake, Mentoring",
      },
      {
        type: "experience",
        title: "Data Engineer",
        org: "Sage Payments",
        start: "2016-01",
        end: "2021-02",
        outcomes: [
          "Moved fraud scoring from nightly batch to streaming: 12 hours to 2 minutes",
          "Wrote the data contracts every product team now ships with",
        ],
        skills: "Python, Kafka, Spark, SQL, AWS",
      },
      {
        type: "project",
        title: "Open-source dbt test package",
        org: "Side project",
        outcomes: ["1,400 GitHub stars and 30 contributors"],
        skills: "dbt, Python, Testing",
      },
      {
        type: "education",
        title: "BS Computer Science",
        org: "State University",
        start: "2011-09",
        end: "2015-06",
        outcomes: [],
        skills: "Java, Go, Statistics",
      },
    ],
  },
  {
    handle: "demo-mae-lindqvist",
    name: "Mae Lindqvist",
    finish: "terracotta",
    indexable: false,
    headline: "Product designer for complicated B2B tools",
    targets: "Senior product designer",
    locations: "Chicago, IL",
    remote: "hybrid",
    blocks: [
      {
        type: "experience",
        title: "Product Designer",
        org: "Terracotta Health",
        start: "2022-05",
        outcomes: [
          "Redesigned intake so nurses finish it in 4 minutes instead of 11",
          "Set up the design system the web and iOS apps share",
        ],
        skills: "Figma, Design systems, UX research, Accessibility",
      },
      {
        type: "experience",
        title: "UI Designer",
        org: "Fernwood Labs",
        start: "2020-01",
        end: "2022-04",
        outcomes: ["Shipped the onboarding flow"],
        skills: "Figma, Prototyping, CSS",
      },
    ],
  },
  {
    handle: "demo-ash-patel",
    name: "Ash Patel",
    finish: "ochre",
    indexable: false,
    headline: "Support lead",
    targets: "",
    locations: "",
    remote: "unknown",
    blocks: [
      {
        type: "experience",
        title: "Support Lead",
        org: "Sage Payments",
        outcomes: [],
        skills: "Zendesk",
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
    for (const b of c.blocks) {
      await addBlock(db, u.id, {
        type: b.type,
        title: b.title,
        org: b.org,
        start: b.start ?? "",
        end: b.end ?? "",
        outcomes: b.outcomes,
        skills: b.skills,
      });
    }
    const saved = await updatePublicSettings(db, u.id, {
      isPublic: true,
      handle: c.handle,
      displayName: c.name,
      isIndexable: c.indexable,
      cardFinish: c.finish,
    });
    if (!saved.ok) throw new Error(`demo card ${c.handle}: ${saved.message}`);
  }
  return CARDS.length;
}
