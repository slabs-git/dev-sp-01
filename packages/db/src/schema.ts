/**
 * The samepath data model (see the build plan's "Core data model").
 * Conventions: UUID primary keys, timestamptz everywhere, soft-close for jobs (closed_at).
 * Postgres is the source of truth; search indexes and caches are rebuilt from it.
 */
import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  customType,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  type AnyPgColumn,
} from "drizzle-orm/pg-core";

const tsvector = customType<{ data: string }>({ dataType: () => "tsvector" });
const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => "bytea" });
const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });
const id = () => uuid("id").primaryKey().defaultRandom();
const createdAt = () => ts("created_at").notNull().defaultNow();

export const atsType = pgEnum("ats_type", [
  "greenhouse",
  "lever",
  "ashby",
  "smartrecruiters",
  "workable",
  "recruitee",
  "workday",
]);
export const sourceKind = pgEnum("source_kind", ["ats", "aggregator", "direct"]);
export const sourceStatus = pgEnum("source_status", ["active", "degraded", "failing", "disabled"]);
export const remoteType = pgEnum("remote_type", ["remote", "hybrid", "onsite", "unknown"]);
export const seniority = pgEnum("seniority", [
  "intern",
  "entry",
  "mid",
  "senior",
  "staff",
  "principal",
  "manager",
  "director",
  "executive",
  "unknown",
]);
export const employmentType = pgEnum("employment_type", [
  "full_time",
  "part_time",
  "contract",
  "internship",
  "temporary",
  "unknown",
]);
export const visaSponsorship = pgEnum("visa_sponsorship", ["yes", "no", "unknown"]);
/** Kind of work, from the title (JobCategory in @samepath/core). */
export const jobCategory = pgEnum("job_category", [
  "software",
  "data",
  "it",
  "design",
  "product",
  "engineering",
  "science",
  "healthcare",
  "sales",
  "marketing",
  "support",
  "finance",
  "people",
  "legal",
  "admin",
  "operations",
  "education",
  "retail",
  "hospitality",
  "logistics",
  "trades",
  "manufacturing",
  "other",
]);
/** A company's industry (Industry in @samepath/core). */
export const industry = pgEnum("industry", [
  "technology",
  "healthcare",
  "finance",
  "retail",
  "hospitality",
  "logistics",
  "manufacturing",
  "energy",
  "education",
  "government",
  "media",
  "professional_services",
  "consumer",
  "nonprofit",
]);
export const salaryPeriod = pgEnum("salary_period", ["year", "month", "week", "day", "hour"]);
export const skillImportance = pgEnum("skill_importance", ["required", "preferred"]);
export const userRole = pgEnum("user_role", ["seeker", "employer", "admin"]);
export const blockType = pgEnum("block_type", [
  "experience",
  "project",
  "education",
  "volunteer",
  "break",
  "certification",
]);
export const verificationKind = pgEnum("verification_kind", ["work_email", "vouch"]);
export const alertFrequency = pgEnum("alert_frequency", ["none", "daily", "weekly"]);
export const eventType = pgEnum("event_type", ["view", "save", "apply_click"]);
/** Where a person's own application stands. They set it; employers never see it. */
export const applicationStage = pgEnum("application_stage", [
  "applied",
  "interviewing",
  "offer",
  "hired",
  "rejected",
  "withdrawn",
]);
export const reviewStatus = pgEnum("review_status", ["pending", "approved", "rejected"]);
export const memberRole = pgEnum("member_role", [
  "owner",
  "recruiter",
  "hiring_manager",
  /** FP&A: budget, funding and analytics. */
  "finance",
  /** Workforce management: work forecasts. */
  "planner",
]);
/** Where a staffing need is: proposed by a forecast, then confirmed, funded, vetted, recruited, filled. */
export const needStatus = pgEnum("need_status", [
  "proposed",
  "confirmed",
  "funded",
  "vetted",
  "in_recruiting",
  "filled",
  "withdrawn",
]);
export const workType = pgEnum("work_type", [
  "contact_center",
  "back_office",
  "field",
  "project",
  "other",
]);
export const reportReason = pgEnum("report_reason", [
  "scam",
  "closed",
  "wrong_pay",
  "duplicate",
  "discriminatory",
  "other",
]);
export const reportStatus = pgEnum("report_status", ["open", "resolved", "dismissed"]);

export const companies = pgTable(
  "companies",
  {
    id: id(),
    name: text("name").notNull(),
    /** Dedupe key for employers. Stored lower-case without "www.". */
    domain: text("domain").notNull(),
    atsType: atsType("ats_type"),
    atsSlug: text("ats_slug"),
    logoUrl: text("logo_url"),
    /** From the seed list or the company itself; null until known. */
    industry: industry("industry"),
    /** A short public description the company writes for its samepath page. */
    about: text("about"),
    /** Headcount band, e.g. "1001-5000" (see COMPANY_SIZES in @samepath/core). */
    sizeBand: text("size_band"),
    /** Funding stage, e.g. "series_b", "public" (see COMPANY_STAGES in @samepath/core). */
    stage: text("stage"),
    /** Size of the latest priced funding round, in millions of US dollars. */
    lastRoundUsdM: integer("last_round_usd_m"),
    /** When the latest round was announced (first of the month when only the month is known). */
    lastRoundOn: date("last_round_on", { mode: "string" }),
    /** Where the size, stage and funding came from, and when they were last checked. */
    profileSourceUrl: text("profile_source_url"),
    profileCheckedOn: date("profile_checked_on", { mode: "string" }),
    verifiedAt: ts("verified_at"),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("companies_domain_key").on(t.domain),
    uniqueIndex("companies_ats_key").on(t.atsType, t.atsSlug),
  ],
);

export const sources = pgTable(
  "sources",
  {
    id: id(),
    kind: sourceKind("kind").notNull(),
    /** e.g. "greenhouse:airbnb", "adzuna", "direct". */
    name: text("name").notNull(),
    companyId: uuid("company_id").references(() => companies.id, { onDelete: "cascade" }),
    lastRunAt: ts("last_run_at"),
    status: sourceStatus("status").notNull().default("active"),
    errorCount: integer("error_count").notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("sources_name_key").on(t.name)],
);

export const jobs = pgTable(
  "jobs",
  {
    id: id(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id),
    sourceId: uuid("source_id")
      .notNull()
      .references(() => sources.id),
    externalId: text("external_id").notNull(),
    title: text("title").notNull(),
    normalizedTitle: text("normalized_title").notNull(),
    descriptionHtml: text("description_html").notNull(),
    /** Plain text used for search and tagging; never rendered. */
    descriptionText: text("description_text").notNull(),
    location: text("location"),
    remoteType: remoteType("remote_type").notNull().default("unknown"),
    salaryMin: integer("salary_min"),
    salaryMax: integer("salary_max"),
    salaryCurrency: text("salary_currency"),
    salaryPeriod: salaryPeriod("salary_period"),
    salaryFromText: boolean("salary_from_text").notNull().default(false),
    seniority: seniority("seniority").notNull().default("unknown"),
    employmentType: employmentType("employment_type").notNull().default("unknown"),
    /** What the description says about sponsoring work visas (detectVisaSponsorship). */
    visaSponsorship: visaSponsorship("visa_sponsorship").notNull().default("unknown"),
    category: jobCategory("category").notNull().default("other"),
    applyUrl: text("apply_url").notNull(),
    /** Direct posts only: people apply here, and applicants land in the role's pipeline. */
    applyOnSamepath: boolean("apply_on_samepath").notNull().default(false),
    /** Up to five skills the employer says the role cannot do without, as comparable skill keys. */
    mustHaveSkills: text("must_have_skills")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    /** The board leads with skills and proof; names and past employers wait on the candidate page. */
    skillsFirst: boolean("skills_first").notNull().default(false),
    postedAt: ts("posted_at"),
    firstSeenAt: ts("first_seen_at").notNull().defaultNow(),
    lastSeenAt: ts("last_seen_at").notNull().defaultNow(),
    closedAt: ts("closed_at"),
    /** Direct posts only: hidden from search until approved. Null for imported jobs. */
    reviewStatus: reviewStatus("review_status"),
    reviewNote: text("review_note"),
    /** A verified employer confirmed this imported listing is theirs and current. */
    employerConfirmedAt: ts("employer_confirmed_at"),
    /** Removed by the employer or an admin. Ingestion never clears it, unlike closed_at. */
    hiddenAt: ts("hidden_at"),
    hiddenReason: text("hidden_reason"),
    /** The staffing need this role was opened for (Samepath for employers). */
    needId: uuid("need_id").references((): AnyPgColumn => staffingNeeds.id, {
      onDelete: "set null",
    }),
    /** sha256(company domain + normalized title + location), used to dedupe across sources. */
    fingerprint: text("fingerprint").notNull(),
    searchVector: tsvector("search_vector").generatedAlwaysAs(
      sql`setweight(to_tsvector('english', coalesce(title, '')), 'A') || setweight(to_tsvector('english', coalesce(description_text, '')), 'C')`,
    ),
  },
  (t) => [
    uniqueIndex("jobs_source_external_key").on(t.sourceId, t.externalId),
    index("jobs_fingerprint_idx").on(t.fingerprint),
    index("jobs_company_idx").on(t.companyId),
    index("jobs_category_idx").on(t.category),
    index("jobs_open_posted_idx")
      .on(t.postedAt.desc())
      .where(sql`${t.closedAt} is null`),
    // The home feed's "new this week" queries.
    index("jobs_open_first_seen_idx")
      .on(t.firstSeenAt.desc())
      .where(sql`${t.closedAt} is null`),
    index("jobs_search_idx").using("gin", t.searchVector),
    index("jobs_title_trgm_idx").using("gin", sql`${t.normalizedTitle} gin_trgm_ops`),
    check("jobs_salary_range_chk", sql`${t.salaryMin} is null or ${t.salaryMax} >= ${t.salaryMin}`),
    check(
      "jobs_salary_complete_chk",
      sql`(${t.salaryMin} is null) = (${t.salaryCurrency} is null) and (${t.salaryMin} is null) = (${t.salaryPeriod} is null)`,
    ),
  ],
);

export const skills = pgTable(
  "skills",
  {
    id: id(),
    canonicalName: text("canonical_name").notNull(),
    category: text("category").notNull(),
    synonyms: text("synonyms")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
  },
  (t) => [
    uniqueIndex("skills_canonical_name_key").on(sql`lower(${t.canonicalName})`),
    index("skills_synonyms_idx").using("gin", t.synonyms),
  ],
);

export const jobSkills = pgTable(
  "job_skills",
  {
    jobId: uuid("job_id")
      .notNull()
      .references(() => jobs.id, { onDelete: "cascade" }),
    skillId: uuid("skill_id")
      .notNull()
      .references(() => skills.id, { onDelete: "cascade" }),
    importance: skillImportance("importance").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.jobId, t.skillId] }),
    index("job_skills_skill_idx").on(t.skillId),
  ],
);

/** Users. name/email_verified/image are the columns the Auth.js Drizzle adapter expects. */
export const users = pgTable(
  "users",
  {
    id: id(),
    name: text("name"),
    email: text("email").notNull(),
    emailVerified: ts("email_verified"),
    image: text("image"),
    role: userRole("role").notNull().default("seeker"),
    createdAt: createdAt(),
    deletedAt: ts("deleted_at"),
  },
  (t) => [uniqueIndex("users_email_key").on(sql`lower(${t.email})`)],
);

// --- Auth.js adapter tables (magic link + Google). Shapes follow @auth/drizzle-adapter. ---
export const accounts = pgTable(
  "accounts",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    type: text("type").notNull(),
    provider: text("provider").notNull(),
    providerAccountId: text("provider_account_id").notNull(),
    refresh_token: text("refresh_token"),
    access_token: text("access_token"),
    expires_at: integer("expires_at"),
    token_type: text("token_type"),
    scope: text("scope"),
    id_token: text("id_token"),
    session_state: text("session_state"),
  },
  (t) => [
    primaryKey({ columns: [t.provider, t.providerAccountId] }),
    index("accounts_user_idx").on(t.userId),
  ],
);

export const sessions = pgTable("sessions", {
  sessionToken: text("session_token").primaryKey(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  expires: ts("expires").notNull(),
});

export const verificationTokens = pgTable(
  "verification_tokens",
  {
    identifier: text("identifier").notNull(),
    token: text("token").notNull(),
    expires: ts("expires").notNull(),
  },
  (t) => [primaryKey({ columns: [t.identifier, t.token] })],
);

/**
 * Username-and-password sign-in, kept apart from users so a password hash never rides along with
 * a user row. emailConfirmed is false when the password was set before anyone proved the email
 * address: a later email-link or Google/LinkedIn/X sign-in for that address removes such a
 * password, so nobody can claim someone else's address ahead of them and keep a way in.
 */
export const passwordLogins = pgTable(
  "password_logins",
  {
    userId: uuid("user_id")
      .primaryKey()
      .references(() => users.id, { onDelete: "cascade" }),
    /** Shown as typed; matched case-insensitively. */
    username: text("username").notNull(),
    /** scrypt$N$r$p$salt$hash, base64url parts. */
    passwordHash: text("password_hash").notNull(),
    emailConfirmed: boolean("email_confirmed").notNull().default(false),
    createdAt: createdAt(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("password_logins_username_key").on(sql`lower(${t.username})`)],
);

export const profiles = pgTable(
  "profiles",
  {
    userId: uuid("user_id")
      .primaryKey()
      .references(() => users.id, { onDelete: "cascade" }),
    headline: text("headline"),
    targetTitles: text("target_titles")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    salaryFloor: integer("salary_floor"),
    salaryCurrency: text("salary_currency").default("USD"),
    locations: text("locations")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    remotePref: remoteType("remote_pref").notNull().default("unknown"),
    /** Recruiter visibility is opt-in (quality bar: privacy). */
    visibleToRecruiters: boolean("visible_to_recruiters").notNull().default(false),
    /** Public profile card (opt-in). The handle is the /p/<handle> address, stored lower-case. */
    handle: text("handle"),
    displayName: text("display_name"),
    isPublic: boolean("is_public").notNull().default(false),
    /** Let search engines index the public page (separate opt-in; off by default). */
    isIndexable: boolean("is_indexable").notNull().default(false),
    /** Card finish the owner picks: fern, terracotta, ochre, sage or bark. */
    cardFinish: text("card_finish").notNull().default("fern"),
    /** Up to three flair ids the owner picks from a fixed list (members/src/flair.ts). */
    flair: text("flair")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    /** Set when an admin took the photo down; the owner sees the reason until they upload again. */
    photoRemovedAt: ts("photo_removed_at"),
    photoRemovedReason: text("photo_removed_reason"),
    /**
     * The owner's own answers to common application questions, keyed by question id
     * (members/src/answers.ts), so they can copy them into employer forms. Private to the owner.
     */
    applicationAnswers: jsonb("application_answers")
      .$type<Record<string, string>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("profiles_handle_key").on(sql`lower(${t.handle})`)],
);

/**
 * Optional headshot for the public card. Stored here (a 480 px square JPEG is ~40 KB) so there is no
 * extra storage service to run; served from a versioned, cacheable URL. Metadata is stripped on upload.
 */
export const profilePhotos = pgTable("profile_photos", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  image: bytea("image").notNull(),
  contentType: text("content_type").notNull(),
  /** Short content hash: the URL version, so a new photo is never served from a stale cache. */
  version: text("version").notNull(),
  updatedAt: ts("updated_at").notNull().defaultNow(),
  /** Set when an admin has looked at this photo; new uploads start unreviewed. */
  reviewedAt: ts("reviewed_at"),
});

export const profileBlocks = pgTable(
  "profile_blocks",
  {
    id: id(),
    profileId: uuid("profile_id")
      .notNull()
      .references(() => profiles.userId, { onDelete: "cascade" }),
    type: blockType("type").notNull(),
    title: text("title").notNull(),
    org: text("org"),
    startDate: date("start_date", { mode: "string" }),
    endDate: date("end_date", { mode: "string" }),
    outcomes: text("outcomes")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    /** Certification blocks only: the issuer's https page where anyone can check the credential. */
    credentialUrl: text("credential_url"),
    /** A public https link to the work itself: a report, a repository, a portfolio page. */
    sampleUrl: text("sample_url"),
    position: integer("position").notNull(),
  },
  (t) => [index("profile_blocks_profile_idx").on(t.profileId, t.position)],
);

/**
 * Proof behind a profile block: a confirmed work email on a company domain, or a vouch from
 * someone who knows the work. Emails stay private; only the domain or the relationship is shown.
 * Links carry a random token; only its SHA-256 hash is stored.
 */
export const blockVerifications = pgTable(
  "block_verifications",
  {
    id: id(),
    blockId: uuid("block_id")
      .notNull()
      .references(() => profileBlocks.id, { onDelete: "cascade" }),
    kind: verificationKind("kind").notNull(),
    /** Where the link went. Never shown on the public card. */
    email: text("email").notNull(),
    /** work_email: the domain shown on the card. */
    domain: text("domain"),
    /** vouch: how they know the person (colleague, manager, client, teacher, teammate, other). */
    relationship: text("relationship"),
    tokenHash: text("token_hash").notNull(),
    expiresAt: ts("expires_at").notNull(),
    confirmedAt: ts("confirmed_at"),
    declinedAt: ts("declined_at"),
    createdAt: createdAt(),
  },
  (t) => [
    index("block_verifications_block_idx").on(t.blockId),
    uniqueIndex("block_verifications_token_key").on(t.tokenHash),
  ],
);

/**
 * An employer inviting an open-to-work candidate to apply. The candidate gets an email through
 * samepath; the employer never sees their address. One invite per job and person.
 */
export const jobInvites = pgTable(
  "job_invites",
  {
    id: id(),
    jobId: uuid("job_id")
      .notNull()
      .references(() => jobs.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    invitedBy: uuid("invited_by").references(() => users.id, { onDelete: "set null" }),
    note: text("note"),
    /**
     * The candidate's reply: "interested" opens a conversation with the employer, "not_interested"
     * closes it. Applying itself still happens on the employer's own site.
     */
    response: text("response"),
    respondedAt: ts("responded_at"),
    /** Why they said no, if they chose to say: pay, location, timing, role, company or other. */
    declineReason: text("decline_reason"),
    /** First time the candidate opened the invitation on samepath. */
    viewedAt: ts("viewed_at"),
    /** The candidate chose to share their email address with this employer. */
    contactSharedAt: ts("contact_shared_at"),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("job_invites_job_user_key").on(t.jobId, t.userId),
    index("job_invites_user_idx").on(t.userId),
  ],
);

/**
 * In-app notifications: the bell in the header and /notifications. Also delivered as web push to
 * people who turned it on, for the types they haven't muted.
 */
/** Messages between a candidate and the employer, once the candidate has said they're interested. */
export const inviteMessages = pgTable(
  "invite_messages",
  {
    id: id(),
    inviteId: uuid("invite_id")
      .notNull()
      .references(() => jobInvites.id, { onDelete: "cascade" }),
    senderId: uuid("sender_id").references(() => users.id, { onDelete: "set null" }),
    fromCandidate: boolean("from_candidate").notNull(),
    body: text("body").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("invite_messages_invite_idx").on(t.inviteId, t.createdAt)],
);

/** Reusable invite notes a company's recruiters share. */
export const inviteTemplates = pgTable(
  "invite_templates",
  {
    id: id(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    body: text("body").notNull(),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [index("invite_templates_company_idx").on(t.companyId)],
);

/** A recruiter's saved search across everyone open to work. */
export const candidateSearches = pgTable(
  "candidate_searches",
  {
    id: id(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    /** The filters, as the search page's query string. */
    query: text("query").notNull(),
    lastViewedAt: ts("last_viewed_at").notNull().defaultNow(),
    createdAt: createdAt(),
  },
  (t) => [index("candidate_searches_user_idx").on(t.userId, t.companyId)],
);

/** How a role ended: filled through samepath, filled elsewhere, or not filled. */
export const jobOutcomes = pgTable("job_outcomes", {
  jobId: uuid("job_id")
    .primaryKey()
    .references(() => jobs.id, { onDelete: "cascade" }),
  companyId: uuid("company_id")
    .notNull()
    .references(() => companies.id, { onDelete: "cascade" }),
  /** samepath, elsewhere or not_filled. */
  outcome: text("outcome").notNull(),
  /** The samepath candidate hired, when the outcome is samepath. */
  hiredUserId: uuid("hired_user_id").references(() => users.id, { onDelete: "set null" }),
  recordedBy: uuid("recorded_by").references(() => users.id, { onDelete: "set null" }),
  recordedAt: ts("recorded_at").notNull().defaultNow(),
});

/** A candidate in a role's hiring pipeline. Private to the company. */
export const pipelineEntries = pgTable(
  "pipeline_entries",
  {
    id: id(),
    jobId: uuid("job_id")
      .notNull()
      .references(() => jobs.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    /** shortlisted, contacted, applied, screening, interviewing, offer, hired or passed. */
    stage: text("stage").notNull().default("shortlisted"),
    /** "sourced" when the team added them, "applied" when they applied on samepath. */
    source: text("source").notNull().default("sourced"),
    /** What the applicant wrote when applying. */
    applicationNote: text("application_note"),
    /** The applicant chose to share their email address with the company. */
    sharedEmail: boolean("shared_email").notNull().default(false),
    /** Why the team passed, when the stage is passed. */
    passReason: text("pass_reason"),
    addedBy: uuid("added_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    stageChangedAt: ts("stage_changed_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("pipeline_entries_job_user_key").on(t.jobId, t.userId),
    index("pipeline_entries_company_idx").on(t.companyId),
  ],
);

/** Every stage change in a pipeline, for the candidate's history and time-in-stage reports. */
export const pipelineEvents = pgTable(
  "pipeline_events",
  {
    id: id(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    jobId: uuid("job_id")
      .notNull()
      .references(() => jobs.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** Null when they entered the pipeline. */
    fromStage: text("from_stage"),
    toStage: text("to_stage").notNull(),
    /** The teammate who moved them; null when the candidate applied. */
    actorId: uuid("actor_id").references(() => users.id, { onDelete: "set null" }),
    at: ts("at").notNull().defaultNow(),
  },
  (t) => [index("pipeline_events_job_user_idx").on(t.jobId, t.userId, t.at)],
);

/** The hiring team's private notes on a candidate for a role. */
export const candidateNotes = pgTable(
  "candidate_notes",
  {
    id: id(),
    jobId: uuid("job_id")
      .notNull()
      .references(() => jobs.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    authorId: uuid("author_id").references(() => users.id, { onDelete: "set null" }),
    body: text("body").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("candidate_notes_job_user_idx").on(t.jobId, t.userId, t.createdAt)],
);

/** One teammate's thumbs up or down on a candidate for a role. */
export const candidateVotes = pgTable(
  "candidate_votes",
  {
    jobId: uuid("job_id")
      .notNull()
      .references(() => jobs.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    authorId: uuid("author_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    vote: text("vote").notNull(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.jobId, t.userId, t.authorId] })],
);

/** Matches the hiring team has already been told about, so "new matches" means new. */
export const jobMatchAlerts = pgTable(
  "job_match_alerts",
  {
    jobId: uuid("job_id")
      .notNull()
      .references(() => jobs.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.jobId, t.userId] })],
);

export const notifications = pgTable(
  "notifications",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    type: text("type").notNull(),
    title: text("title").notNull(),
    body: text("body"),
    /** Where tapping it goes (a path on this site). */
    url: text("url").notNull(),
    /** Collapses repeats: one unread notification per key (e.g. one "new matches" a day). */
    dedupeKey: text("dedupe_key"),
    createdAt: createdAt(),
    readAt: ts("read_at"),
  },
  (t) => [
    index("notifications_user_idx").on(t.userId, t.createdAt),
    uniqueIndex("notifications_dedupe_key").on(t.userId, t.dedupeKey),
  ],
);

/** Which notification types someone muted for push, and whether push is on at all. */
export const notificationPrefs = pgTable("notification_prefs", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  muted: text("muted")
    .array()
    .notNull()
    .default(sql`'{}'::text[]`),
  updatedAt: ts("updated_at").notNull().defaultNow(),
});

/** Browser push subscriptions (Web Push). One person can have several devices. */
export const pushSubscriptions = pgTable(
  "push_subscriptions",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    endpoint: text("endpoint").notNull(),
    p256dh: text("p256dh").notNull(),
    auth: text("auth").notNull(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("push_subscriptions_endpoint_key").on(t.endpoint)],
);

/**
 * A promoted slot in the home page carousel. Always labelled "Promoted" on the page; reviewed by an
 * admin before it runs, like direct posts.
 */
export const promotions = pgTable(
  "promotions",
  {
    id: id(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    jobId: uuid("job_id")
      .notNull()
      .references(() => jobs.id, { onDelete: "cascade" }),
    headline: text("headline").notNull(),
    pitch: text("pitch").notNull(),
    /** unpaid (waiting on checkout, when billing is on) → pending → approved (runs between startsAt and endsAt) or rejected; paused by the employer. */
    status: text("status").notNull().default("pending"),
    reviewNote: text("review_note"),
    startsAt: ts("starts_at").notNull(),
    endsAt: ts("ends_at").notNull(),
    impressions: integer("impressions").notNull().default(0),
    clicks: integer("clicks").notNull().default(0),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [index("promotions_live_idx").on(t.status, t.startsAt, t.endsAt)],
);

export const blockSkills = pgTable(
  "block_skills",
  {
    blockId: uuid("block_id")
      .notNull()
      .references(() => profileBlocks.id, { onDelete: "cascade" }),
    skillId: uuid("skill_id")
      .notNull()
      .references(() => skills.id, { onDelete: "cascade" }),
    level: integer("level"),
  },
  (t) => [primaryKey({ columns: [t.blockId, t.skillId] })],
);

export const savedJobs = pgTable(
  "saved_jobs",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    jobId: uuid("job_id")
      .notNull()
      .references(() => jobs.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.jobId] })],
);

/**
 * A person's own application tracker: jobs they say they applied to, and the stage each is at.
 * Private to the person; employers' apply stats still come from `events`.
 */
export const applications = pgTable(
  "applications",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    jobId: uuid("job_id")
      .notNull()
      .references(() => jobs.id, { onDelete: "cascade" }),
    stage: applicationStage("stage").notNull().default("applied"),
    note: text("note"),
    /** When the person's next interview is, if they noted one (a calendar day, no time). */
    interviewOn: date("interview_on", { mode: "string" }),
    appliedAt: ts("applied_at").notNull().defaultNow(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.jobId] }),
    index("applications_user_updated_idx").on(t.userId, t.updatedAt),
  ],
);

/**
 * Companies a member chose to leave out of their job searches. Private to the person; the
 * company's own page still lists its jobs.
 */
export const hiddenCompanies = pgTable(
  "hidden_companies",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.companyId] })],
);

/**
 * What a member chooses to show on the resume Samepath builds from their Milestones: a summary,
 * contact lines and links they type in (nothing is shown by default), and Milestones left off.
 */
export const resumeSettings = pgTable("resume_settings", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  /** The name at the top; empty means the card's display name or the account name. */
  name: text("name").notNull().default(""),
  summary: text("summary").notNull().default(""),
  email: text("email").notNull().default(""),
  phone: text("phone").notNull().default(""),
  location: text("location").notNull().default(""),
  /** Spoken languages as the member writes them: "English (native), Spanish (fluent)". */
  languages: text("languages").notNull().default(""),
  links: text("links")
    .array()
    .notNull()
    .default(sql`'{}'::text[]`),
  /** Milestone ids left off the resume. */
  hiddenBlockIds: text("hidden_block_ids")
    .array()
    .notNull()
    .default(sql`'{}'::text[]`),
  updatedAt: ts("updated_at").notNull().defaultNow(),
});

/**
 * The resume a member downloaded for a job, kept as it was then so they can see what they sent
 * before an interview. One per job; a later download replaces it. Private to the member.
 */
export const tailoredResumes = pgTable(
  "tailored_resumes",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    jobId: uuid("job_id")
      .notNull()
      .references(() => jobs.id, { onDelete: "cascade" }),
    /** The resume as rendered (members/src/resume-builder.ts ResumeDoc). */
    snapshot: jsonb("snapshot").notNull(),
    hiddenBlockIds: text("hidden_block_ids")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    downloadedAt: ts("downloaded_at").notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.jobId] })],
);

export const savedSearches = pgTable(
  "saved_searches",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    queryJson: jsonb("query_json").notNull(),
    alertFrequency: alertFrequency("alert_frequency").notNull().default("weekly"),
    lastAlertedAt: ts("last_alerted_at"),
    createdAt: createdAt(),
  },
  (t) => [index("saved_searches_user_idx").on(t.userId)],
);

export const events = pgTable(
  "events",
  {
    id: id(),
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    jobId: uuid("job_id").references(() => jobs.id, { onDelete: "cascade" }),
    type: eventType("type").notNull(),
    at: ts("at").notNull().defaultNow(),
  },
  (t) => [
    index("events_job_type_idx").on(t.jobId, t.type, t.at),
    // Trending this week scans events by time across all jobs.
    index("events_at_idx").on(t.at),
    // The application tracker asks "which jobs did this person click Apply on lately?".
    index("events_user_apply_idx")
      .on(t.userId, t.at)
      .where(sql`${t.type} = 'apply_click'`),
    // "Recently viewed" on the home page asks which jobs this person opened lately.
    index("events_user_view_idx")
      .on(t.userId, t.at)
      .where(sql`${t.type} = 'view'`),
  ],
);

/** People who can manage a company: verified by an email on the company's domain. */
export const companyMembers = pgTable(
  "company_members",
  {
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: memberRole("role").notNull().default("recruiter"),
    verifiedAt: ts("verified_at").notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.companyId, t.userId] }),
    index("company_members_user_idx").on(t.userId),
  ],
);

/** Reports about listings from job seekers (abuse, scams, wrong pay), worked through in /admin. */
/** Hiring managers see only the roles they're added to. */
export const jobCollaborators = pgTable(
  "job_collaborators",
  {
    jobId: uuid("job_id")
      .notNull()
      .references(() => jobs.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    addedBy: uuid("added_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.jobId, t.userId] }),
    index("job_collaborators_user_idx").on(t.userId),
  ],
);

/** An emailed invitation to join a company's hiring team. Only the token's hash is stored. */
export const teamInvites = pgTable(
  "team_invites",
  {
    id: id(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    role: memberRole("role").notNull(),
    /** The roles a hiring manager is being added to. */
    jobIds: uuid("job_ids")
      .array()
      .notNull()
      .default(sql`'{}'::uuid[]`),
    tokenHash: text("token_hash").notNull(),
    invitedBy: uuid("invited_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    expiresAt: ts("expires_at").notNull(),
    acceptedAt: ts("accepted_at"),
  },
  (t) => [
    uniqueIndex("team_invites_token_key").on(t.tokenHash),
    index("team_invites_company_idx").on(t.companyId),
  ],
);

export const reports = pgTable(
  "reports",
  {
    id: id(),
    jobId: uuid("job_id")
      .notNull()
      .references(() => jobs.id, { onDelete: "cascade" }),
    reporterId: uuid("reporter_id").references(() => users.id, { onDelete: "set null" }),
    reason: reportReason("reason").notNull(),
    details: text("details"),
    status: reportStatus("status").notNull().default("open"),
    createdAt: createdAt(),
    resolvedAt: ts("resolved_at"),
    resolvedBy: uuid("resolved_by").references(() => users.id, { onDelete: "set null" }),
  },
  (t) => [
    index("reports_status_idx").on(t.status, t.createdAt),
    index("reports_job_idx").on(t.jobId),
  ],
);

/** Fixed-window counters for rate limiting mutations (sign-in links, reports, posts). Pruned daily. */
export const rateLimits = pgTable(
  "rate_limits",
  {
    key: text("key").notNull(),
    windowStart: ts("window_start").notNull(),
    count: integer("count").notNull().default(1),
  },
  (t) => [primaryKey({ columns: [t.key, t.windowStart] })],
);

// --- Planning: Samepath for employers --------------------------------------------------------

const fte = (name: string) => numeric(name, { precision: 8, scale: 2, mode: "number" });

/** A team or org unit that owns work, a budget and hiring needs. */
export const teams = pgTable(
  "teams",
  {
    id: id(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    costCenter: text("cost_center"),
    parentId: uuid("parent_id").references((): AnyPgColumn => teams.id, { onDelete: "set null" }),
    location: text("location"),
    /** People on the team today, which forecasts compare against. */
    headcount: fte("headcount").notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("teams_company_name_key").on(t.companyId, sql`lower(${t.name})`)],
);

/** Who manages a team: they state and confirm its needs, and see only their teams' needs. */
export const teamManagers = pgTable(
  "team_managers",
  {
    teamId: uuid("team_id")
      .notNull()
      .references(() => teams.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
  },
  (t) => [
    primaryKey({ columns: [t.teamId, t.userId] }),
    index("team_managers_user_idx").on(t.userId, t.companyId),
  ],
);

/** FP&A's funded headcount for a team and month. */
export const budgetLines = pgTable(
  "budget_lines",
  {
    id: id(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    teamId: uuid("team_id")
      .notNull()
      .references(() => teams.id, { onDelete: "cascade" }),
    /** First day of the month. */
    month: date("month", { mode: "string" }).notNull(),
    fundedFte: fte("funded_fte").notNull(),
    /** Fully loaded annual cost of one FTE, in USD. */
    costPerFte: integer("cost_per_fte").notNull(),
    /** import or manual. */
    source: text("source").notNull().default("manual"),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("budget_lines_team_month_key").on(t.teamId, t.month)],
);

/** A WFM forecast of one kind of work for a team, by month. */
export const workForecasts = pgTable(
  "work_forecasts",
  {
    id: id(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    teamId: uuid("team_id")
      .notNull()
      .references(() => teams.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    workType: workType("work_type").notNull(),
    /** What is counted: calls, claims, site visits, story points. */
    driver: text("driver").notNull(),
    /** The role family the work needs, carried onto proposed needs. */
    roleFamily: text("role_family").notNull(),
    hoursPerUnit: numeric("hours_per_unit", { precision: 10, scale: 4, mode: "number" }).notNull(),
    /** Share of paid time not available for the work (PTO, training, meetings), 0 to 0.9. */
    shrinkage: numeric("shrinkage", { precision: 4, scale: 3, mode: "number" }).notNull(),
    /** Paid hours per FTE per month before shrinkage. */
    paidHours: integer("paid_hours").notNull().default(160),
    /** [{ month: "2027-01-01", volume: 1200, actualFte?: 9 }] */
    periods: jsonb("periods")
      .$type<{ month: string; volume: number; actualFte?: number | null }[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [index("work_forecasts_company_idx").on(t.companyId, t.teamId)],
);

/** A forecast or stated requirement for work that may become one or more hires. */
export const staffingNeeds = pgTable(
  "staffing_needs",
  {
    id: id(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    teamId: uuid("team_id")
      .notNull()
      .references(() => teams.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    roleFamily: text("role_family").notNull(),
    level: seniority("level").notNull().default("unknown"),
    skills: text("skills")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    fte: fte("fte").notNull(),
    neededBy: date("needed_by", { mode: "string" }).notNull(),
    location: text("location"),
    remoteType: remoteType("remote_type").notNull().default("unknown"),
    /** hire, contractor, overtime, internal_move or upskill. */
    closeWith: text("close_with").notNull().default("hire"),
    salaryMin: integer("salary_min"),
    salaryMax: integer("salary_max"),
    reason: text("reason"),
    forecastId: uuid("forecast_id").references(() => workForecasts.id, { onDelete: "set null" }),
    budgetLineId: uuid("budget_line_id").references(() => budgetLines.id, {
      onDelete: "set null",
    }),
    status: needStatus("status").notNull().default("proposed"),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
    confirmedAt: ts("confirmed_at"),
    fundedAt: ts("funded_at"),
    vettedAt: ts("vetted_at"),
    recruitingAt: ts("recruiting_at"),
    filledAt: ts("filled_at"),
    withdrawnAt: ts("withdrawn_at"),
  },
  (t) => [
    index("staffing_needs_company_idx").on(t.companyId, t.status),
    index("staffing_needs_team_idx").on(t.teamId),
    check(
      "staffing_needs_salary_chk",
      sql`${t.salaryMin} is null or ${t.salaryMax} is null or ${t.salaryMax} >= ${t.salaryMin}`,
    ),
  ],
);

/** Every change to a need, so all four groups see the same history. */
export const needEvents = pgTable(
  "need_events",
  {
    id: id(),
    needId: uuid("need_id")
      .notNull()
      .references(() => staffingNeeds.id, { onDelete: "cascade" }),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    actorId: uuid("actor_id").references(() => users.id, { onDelete: "set null" }),
    action: text("action").notNull(),
    fromStatus: needStatus("from_status"),
    toStatus: needStatus("to_status"),
    changes: jsonb("changes").$type<Record<string, { from: unknown; to: unknown }>>(),
    note: text("note"),
    createdAt: createdAt(),
  },
  (t) => [index("need_events_need_idx").on(t.needId, t.createdAt)],
);

// --- MCP / developer API ----------------------------------------------------------------------

/** What a key is sold as: sets its monthly call quota and which tools it can use. */
export const apiPlan = pgEnum("api_plan", ["free", "developer", "employer"]);

/**
 * Personal API keys for the Samepath MCP server. Only a SHA-256 hash of the secret is stored;
 * the prefix (first characters) is kept so people can tell their keys apart.
 */
export const apiKeys = pgTable(
  "api_keys",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    prefix: text("prefix").notNull(),
    keyHash: text("key_hash").notNull(),
    plan: apiPlan("plan").notNull().default("free"),
    /** Overrides the plan's monthly quota when set (a custom deal). */
    monthlyQuota: integer("monthly_quota"),
    createdAt: createdAt(),
    lastUsedAt: ts("last_used_at"),
    revokedAt: ts("revoked_at"),
  },
  (t) => [uniqueIndex("api_keys_hash_key").on(t.keyHash), index("api_keys_user_idx").on(t.userId)],
);

/** Metered MCP usage: calls per key (or anonymous IP bucket), tool and calendar month. */
export const apiUsage = pgTable(
  "api_usage",
  {
    /** An api_keys id, or "ip:<address>" for calls made without a key. */
    subject: text("subject").notNull(),
    month: date("month").notNull(),
    tool: text("tool").notNull(),
    calls: integer("calls").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.subject, t.month, t.tool] })],
);

// --- Billing ----------------------------------------------------------------------------------

/** Who a purchase belongs to: a person (Plus, Developer API) or a company (Hire, Workforce). */
export const billingOwner = pgEnum("billing_owner", ["user", "company"]);

/**
 * The Stripe customer behind a person or a company, so repeat purchases and the billing portal
 * land on one record.
 */
export const billingCustomers = pgTable(
  "billing_customers",
  {
    ownerType: billingOwner("owner_type").notNull(),
    ownerId: uuid("owner_id").notNull(),
    customerId: text("customer_id").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.ownerType, t.ownerId] }),
    uniqueIndex("billing_customers_customer_key").on(t.customerId),
  ],
);

/**
 * A recurring plan someone pays for. One row per Stripe subscription (or per fake checkout in
 * test mode); its status follows Stripe's, so "active" and "trialing" grant the plan.
 */
export const subscriptions = pgTable(
  "subscriptions",
  {
    id: id(),
    ownerType: billingOwner("owner_type").notNull(),
    ownerId: uuid("owner_id").notNull(),
    /** A plan key from @samepath/billing's catalog: plus, developer, hire, workforce. */
    plan: text("plan").notNull(),
    status: text("status").notNull(),
    /** Monthly price in cents when it was bought, for the revenue view. */
    amountCents: integer("amount_cents").notNull(),
    providerRef: text("provider_ref").notNull(),
    currentPeriodEnd: ts("current_period_end"),
    cancelAtPeriodEnd: boolean("cancel_at_period_end").notNull().default(false),
    createdAt: createdAt(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("subscriptions_provider_ref_key").on(t.providerRef),
    index("subscriptions_owner_idx").on(t.ownerType, t.ownerId),
  ],
);

/** One-off payments (promotions today). Refunded when the promotion isn't approved. */
export const payments = pgTable(
  "payments",
  {
    id: id(),
    ownerType: billingOwner("owner_type").notNull(),
    ownerId: uuid("owner_id").notNull(),
    /** What was bought, e.g. "promotion". */
    item: text("item").notNull(),
    /** The bought thing's id, e.g. a promotions id. */
    itemId: uuid("item_id").notNull(),
    amountCents: integer("amount_cents").notNull(),
    /** open (checkout started) → paid → refunded. */
    status: text("status").notNull().default("open"),
    /** The checkout session id; the payment intent id once paid (needed to refund). */
    checkoutRef: text("checkout_ref"),
    paymentRef: text("payment_ref"),
    paidAt: ts("paid_at"),
    refundedAt: ts("refunded_at"),
    createdAt: createdAt(),
  },
  (t) => [
    index("payments_item_idx").on(t.item, t.itemId),
    uniqueIndex("payments_checkout_ref_key").on(t.checkoutRef),
  ],
);
