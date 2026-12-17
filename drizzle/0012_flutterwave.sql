ALTER TABLE "momo_accounts" ADD COLUMN "flw_key" text;--> statement-breakpoint
ALTER TABLE "momo_payments" ADD COLUMN "fee" numeric(14, 2) DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "momo_payments" ADD COLUMN "link" text;