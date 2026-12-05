CREATE TYPE "public"."verification_kind" AS ENUM('work_email', 'vouch');--> statement-breakpoint
ALTER TYPE "public"."block_type" ADD VALUE 'volunteer';--> statement-breakpoint
ALTER TYPE "public"."block_type" ADD VALUE 'break';--> statement-breakpoint
CREATE TABLE "block_verifications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"block_id" uuid NOT NULL,
	"kind" "verification_kind" NOT NULL,
	"email" text NOT NULL,
	"domain" text,
	"relationship" text,
	"token_hash" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"confirmed_at" timestamp with time zone,
	"declined_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "block_verifications" ADD CONSTRAINT "block_verifications_block_id_profile_blocks_id_fk" FOREIGN KEY ("block_id") REFERENCES "public"."profile_blocks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "block_verifications_block_idx" ON "block_verifications" USING btree ("block_id");--> statement-breakpoint
CREATE UNIQUE INDEX "block_verifications_token_key" ON "block_verifications" USING btree ("token_hash");