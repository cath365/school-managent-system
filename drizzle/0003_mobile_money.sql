CREATE TABLE "momo_accounts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"school_id" uuid,
	"provider" text DEFAULT 'off' NOT NULL,
	"live" boolean DEFAULT false NOT NULL,
	"settings" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"numbers" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "momo_payments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"school_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"kind" text NOT NULL,
	"provider" text NOT NULL,
	"status" text DEFAULT 'waiting' NOT NULL,
	"phone" text NOT NULL,
	"amount" numeric(14, 2) NOT NULL,
	"currency" text NOT NULL,
	"invoice_id" uuid,
	"plan_id" uuid,
	"cycle" text,
	"outside_id" text,
	"receipt" text,
	"message" text,
	"token" text NOT NULL,
	"user_id" uuid,
	"user_name" text,
	"payment_id" uuid,
	"rent_payment_id" uuid,
	"done_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "momo_accounts" ADD CONSTRAINT "momo_accounts_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "momo_payments" ADD CONSTRAINT "momo_payments_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "momo_payments" ADD CONSTRAINT "momo_payments_invoice_id_invoices_id_fk" FOREIGN KEY ("invoice_id") REFERENCES "public"."invoices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "momo_payments" ADD CONSTRAINT "momo_payments_plan_id_plans_id_fk" FOREIGN KEY ("plan_id") REFERENCES "public"."plans"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "momo_accounts_school_uq" ON "momo_accounts" USING btree ("school_id");--> statement-breakpoint
CREATE INDEX "momo_payments_school_idx" ON "momo_payments" USING btree ("school_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "momo_payments_token_uq" ON "momo_payments" USING btree ("token");--> statement-breakpoint
CREATE INDEX "momo_payments_invoice_idx" ON "momo_payments" USING btree ("invoice_id");