CREATE TABLE "bursaries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"school_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"student_id" uuid NOT NULL,
	"name" text NOT NULL,
	"sponsor" text,
	"kind" text DEFAULT 'percent' NOT NULL,
	"value" numeric(14, 2) NOT NULL,
	"covers" text DEFAULT 'fees' NOT NULL,
	"from_day" date NOT NULL,
	"until_day" date,
	"note" text
);
--> statement-breakpoint
CREATE TABLE "payment_plans" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"school_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"invoice_id" uuid NOT NULL,
	"paid_before" numeric(14, 2) DEFAULT 0 NOT NULL,
	"note" text,
	"made_by" text,
	"due_before" date
);
--> statement-breakpoint
CREATE TABLE "plan_parts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"school_id" uuid NOT NULL,
	"plan_id" uuid NOT NULL,
	"n" integer NOT NULL,
	"due_on" date NOT NULL,
	"amount" numeric(14, 2) NOT NULL,
	"told_before" date,
	"told_late" date
);
--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "discounts" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "schools" ADD COLUMN "fee_rules" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "schools" ADD COLUMN "reminders_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "bursaries" ADD CONSTRAINT "bursaries_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bursaries" ADD CONSTRAINT "bursaries_student_id_students_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."students"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_plans" ADD CONSTRAINT "payment_plans_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_plans" ADD CONSTRAINT "payment_plans_invoice_id_invoices_id_fk" FOREIGN KEY ("invoice_id") REFERENCES "public"."invoices"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "plan_parts" ADD CONSTRAINT "plan_parts_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "plan_parts" ADD CONSTRAINT "plan_parts_plan_id_payment_plans_id_fk" FOREIGN KEY ("plan_id") REFERENCES "public"."payment_plans"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "bursaries_student_idx" ON "bursaries" USING btree ("student_id");--> statement-breakpoint
CREATE INDEX "bursaries_school_idx" ON "bursaries" USING btree ("school_id");--> statement-breakpoint
CREATE UNIQUE INDEX "payment_plan_uq" ON "payment_plans" USING btree ("invoice_id");--> statement-breakpoint
CREATE INDEX "payment_plans_school_idx" ON "payment_plans" USING btree ("school_id");--> statement-breakpoint
CREATE UNIQUE INDEX "plan_part_uq" ON "plan_parts" USING btree ("plan_id","n");--> statement-breakpoint
CREATE INDEX "plan_parts_due_idx" ON "plan_parts" USING btree ("school_id","due_on");--> statement-breakpoint
UPDATE "invoices" SET "discounts" = jsonb_build_array(jsonb_build_object('kind', 'manual', 'amount', "discount")) WHERE "discount" > 0;