CREATE TABLE "commission_agreements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"school_id" uuid,
	"model" text NOT NULL,
	"percent" numeric(7, 4) DEFAULT 0 NOT NULL,
	"fixed" numeric(14, 2) DEFAULT 0 NOT NULL,
	"minimum" numeric(14, 2),
	"maximum" numeric(14, 2),
	"currency" text NOT NULL,
	"types" jsonb NOT NULL,
	"include_manual" boolean DEFAULT false NOT NULL,
	"starts_on" date NOT NULL,
	"ends_on" date,
	"note" text,
	"created_by" text
);
--> statement-breakpoint
CREATE TABLE "platform_commissions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"school_id" uuid NOT NULL,
	"payment_id" uuid NOT NULL,
	"momo_payment_id" uuid,
	"invoice_id" uuid NOT NULL,
	"paid_on" date NOT NULL,
	"currency" text NOT NULL,
	"online" boolean NOT NULL,
	"channel" text NOT NULL,
	"gross" numeric(14, 2) NOT NULL,
	"excess" numeric(14, 2) DEFAULT 0 NOT NULL,
	"provider_fee" numeric(14, 2) DEFAULT 0 NOT NULL,
	"fee_paid_by" text,
	"base" numeric(14, 2) NOT NULL,
	"commission" numeric(14, 2) NOT NULL,
	"school_net" numeric(14, 2) NOT NULL,
	"agreement_id" uuid,
	"rule" jsonb,
	"categories" jsonb NOT NULL,
	"test" boolean DEFAULT false NOT NULL,
	"status" text DEFAULT 'owed' NOT NULL,
	"reversed_at" timestamp with time zone,
	"reverse_reason" text,
	"source" text DEFAULT 'live' NOT NULL,
	"note" text
);
--> statement-breakpoint
ALTER TABLE "fee_types" ADD COLUMN "category" text DEFAULT 'fees' NOT NULL;--> statement-breakpoint
ALTER TABLE "invoice_items" ADD COLUMN "category" text DEFAULT 'fees' NOT NULL;--> statement-breakpoint
ALTER TABLE "commission_agreements" ADD CONSTRAINT "commission_agreements_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "platform_commissions" ADD CONSTRAINT "platform_commissions_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "platform_commissions" ADD CONSTRAINT "platform_commissions_payment_id_payments_id_fk" FOREIGN KEY ("payment_id") REFERENCES "public"."payments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "platform_commissions" ADD CONSTRAINT "platform_commissions_agreement_id_commission_agreements_id_fk" FOREIGN KEY ("agreement_id") REFERENCES "public"."commission_agreements"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "commission_agreements_school_idx" ON "commission_agreements" USING btree ("school_id","starts_on");--> statement-breakpoint
CREATE UNIQUE INDEX "platform_commissions_payment_uq" ON "platform_commissions" USING btree ("payment_id");--> statement-breakpoint
CREATE INDEX "platform_commissions_school_idx" ON "platform_commissions" USING btree ("school_id","paid_on");--> statement-breakpoint
CREATE INDEX "platform_commissions_day_idx" ON "platform_commissions" USING btree ("paid_on");--> statement-breakpoint
-- The 1% the owner page showed before agreements existed, carried over as the agreement for every school. The owner changes it on Platform > Commission.
INSERT INTO "commission_agreements" ("school_id", "model", "percent", "fixed", "currency", "types", "include_manual", "starts_on", "note", "created_by")
SELECT NULL, 'percent', 1, 0, COALESCE((SELECT "currency" FROM "platform_settings" WHERE "id" = 1), 'USD'), '["fees","registration","exam","transport","uniform","event","service","other"]'::jsonb, false, '2000-01-01', 'Carried over from the 1% shown before agreements existed. Change it here.', 'System'
WHERE NOT EXISTS (SELECT 1 FROM "commission_agreements");