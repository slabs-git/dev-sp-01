ALTER TYPE "public"."block_type" ADD VALUE 'certification';--> statement-breakpoint
ALTER TABLE "profile_blocks" ADD COLUMN "credential_url" text;--> statement-breakpoint
ALTER TABLE "profiles" ADD COLUMN "flair" text[] DEFAULT '{}'::text[] NOT NULL;