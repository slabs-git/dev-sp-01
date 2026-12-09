CREATE TYPE "public"."visa_sponsorship" AS ENUM('yes', 'no', 'unknown');--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "visa_sponsorship" "visa_sponsorship" DEFAULT 'unknown' NOT NULL;