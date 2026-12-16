ALTER TABLE "jobs" ADD COLUMN "must_have_skills" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "skills_first" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "profile_blocks" ADD COLUMN "sample_url" text;