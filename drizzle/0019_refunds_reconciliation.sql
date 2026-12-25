CREATE TABLE "payment_checks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"school_id" uuid,
	"from_day" date NOT NULL,
	"to_day" date NOT NULL,
	"by" text NOT NULL,
	"looked" integer DEFAULT 0 NOT NULL,
	"asked" integer DEFAULT 0 NOT NULL,
	"matched" integer DEFAULT 0 NOT NULL,
	"found" integer DEFAULT 0 NOT NULL,
	"closed" integer DEFAULT 0 NOT NULL,
	"fixed" integer DEFAULT 0 NOT NULL,
	"errors" integer DEFAULT 0 NOT NULL,
	"status" text DEFAULT 'running' NOT NULL,
	"finished_at" timestamp with time zone,
	"note" text
);
--> statement-breakpoint
CREATE TABLE "payment_issues" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"school_id" uuid,
	"kind" text NOT NULL,
	"subject" text NOT NULL,
	"momo_payment_id" uuid,
	"payment_id" uuid,
	"invoice_id" uuid,
	"detail" text NOT NULL,
	"amount" numeric(14, 2),
	"currency" text,
	"seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"resolved_at" timestamp with time zone,
	"resolved_by" text,
	"resolution" text
);
--> statement-breakpoint
CREATE TABLE "refunds" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"school_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"payment_id" uuid NOT NULL,
	"invoice_id" uuid NOT NULL,
	"student_id" uuid NOT NULL,
	"number" text NOT NULL,
	"amount" numeric(14, 2) NOT NULL,
	"from_excess" numeric(14, 2) DEFAULT 0 NOT NULL,
	"method" text NOT NULL,
	"reference" text,
	"refunded_on" date NOT NULL,
	"reason" text NOT NULL,
	"commission" numeric(14, 2) DEFAULT 0 NOT NULL,
	"user_id" uuid,
	"user_name" text,
	"token" text NOT NULL,
	"voided" boolean DEFAULT false NOT NULL,
	"void_reason" text,
	"voided_at" timestamp with time zone,
	"voided_by" text
);
--> statement-breakpoint
ALTER TABLE "payments" ADD COLUMN "refunded" numeric(14, 2) DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "platform_commissions" ADD COLUMN "refunded" numeric(14, 2) DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "platform_commissions" ADD COLUMN "commission_refunded" numeric(14, 2) DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "payment_checks" ADD CONSTRAINT "payment_checks_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_issues" ADD CONSTRAINT "payment_issues_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_payment_id_payments_id_fk" FOREIGN KEY ("payment_id") REFERENCES "public"."payments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_invoice_id_invoices_id_fk" FOREIGN KEY ("invoice_id") REFERENCES "public"."invoices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "payment_checks_school_idx" ON "payment_checks" USING btree ("school_id","created_at");--> statement-breakpoint
CREATE INDEX "payment_checks_day_idx" ON "payment_checks" USING btree ("created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "payment_issues_open_uq" ON "payment_issues" USING btree ("kind","subject") WHERE status = 'open';--> statement-breakpoint
CREATE INDEX "payment_issues_school_idx" ON "payment_issues" USING btree ("school_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "refund_no_uq" ON "refunds" USING btree ("school_id","number");--> statement-breakpoint
CREATE UNIQUE INDEX "refund_token_uq" ON "refunds" USING btree ("school_id","token");--> statement-breakpoint
CREATE INDEX "refunds_payment_idx" ON "refunds" USING btree ("payment_id");--> statement-breakpoint
CREATE INDEX "refunds_day_idx" ON "refunds" USING btree ("school_id","refunded_on");