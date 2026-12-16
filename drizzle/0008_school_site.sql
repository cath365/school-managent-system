ALTER TABLE "media" ADD COLUMN "on_site" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "schools" ADD COLUMN "site" jsonb DEFAULT '{}'::jsonb NOT NULL;