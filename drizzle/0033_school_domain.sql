ALTER TABLE "schools" ADD COLUMN "domain" text;--> statement-breakpoint
ALTER TABLE "schools" ADD COLUMN "domain_ok_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "schools" ADD CONSTRAINT "schools_domain_unique" UNIQUE("domain");