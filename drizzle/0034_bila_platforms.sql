ALTER TABLE "momo_payments" ADD COLUMN "merchant" text;--> statement-breakpoint
ALTER TABLE "momo_payments" ADD COLUMN "taken" numeric(14, 2) DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "platform_commissions" ADD COLUMN "collected" numeric(14, 2) DEFAULT 0 NOT NULL;