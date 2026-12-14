ALTER TABLE "certificates" ADD COLUMN "signatory2" text;--> statement-breakpoint
ALTER TABLE "certificates" ADD COLUMN "template" text DEFAULT 'classic' NOT NULL;--> statement-breakpoint
ALTER TABLE "certificates" ADD COLUMN "color" text DEFAULT 'green' NOT NULL;--> statement-breakpoint
ALTER TABLE "schools" ADD COLUMN "report_style" jsonb DEFAULT '{}'::jsonb NOT NULL;