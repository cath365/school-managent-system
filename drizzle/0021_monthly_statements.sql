CREATE TABLE "commission_statements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"school_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"number" text NOT NULL,
	"month" text NOT NULL,
	"currency" text NOT NULL,
	"period_to" date NOT NULL,
	"issued_on" date NOT NULL,
	"due_on" date NOT NULL,
	"charges" numeric(14, 2) DEFAULT 0 NOT NULL,
	"adjustments" numeric(14, 2) DEFAULT 0 NOT NULL,
	"credit" numeric(14, 2) DEFAULT 0 NOT NULL,
	"total" numeric(14, 2) NOT NULL,
	"paid" numeric(14, 2) DEFAULT 0 NOT NULL,
	"payments" integer DEFAULT 0 NOT NULL,
	"status" text DEFAULT 'issued' NOT NULL,
	"settled_at" timestamp with time zone,
	"carried_to" uuid,
	"issued_by" text NOT NULL,
	"note" text,
	"cancelled_at" timestamp with time zone,
	"cancelled_by" text,
	"cancel_reason" text
);
--> statement-breakpoint
CREATE TABLE "statement_lines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"statement_id" uuid NOT NULL,
	"commission_id" uuid,
	"kind" text NOT NULL,
	"amount" numeric(14, 2) NOT NULL,
	"before" numeric(14, 2) DEFAULT 0 NOT NULL,
	"paid_on" date,
	"detail" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "statement_payments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"school_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"statement_id" uuid NOT NULL,
	"amount" numeric(14, 2) NOT NULL,
	"currency" text NOT NULL,
	"method" text NOT NULL,
	"reference" text,
	"paid_on" date NOT NULL,
	"source" text NOT NULL,
	"status" text DEFAULT 'approved' NOT NULL,
	"momo_payment_id" uuid,
	"user_name" text,
	"decided_by" text,
	"decided_at" timestamp with time zone,
	"note" text
);
--> statement-breakpoint
ALTER TABLE "momo_payments" ADD COLUMN "statement_id" uuid;--> statement-breakpoint
ALTER TABLE "platform_commissions" ADD COLUMN "statement_id" uuid;--> statement-breakpoint
ALTER TABLE "platform_commissions" ADD COLUMN "billed" numeric(14, 2) DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "platform_commissions" ADD COLUMN "settled_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "commission_statements" ADD CONSTRAINT "commission_statements_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "statement_lines" ADD CONSTRAINT "statement_lines_statement_id_commission_statements_id_fk" FOREIGN KEY ("statement_id") REFERENCES "public"."commission_statements"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "statement_lines" ADD CONSTRAINT "statement_lines_commission_id_platform_commissions_id_fk" FOREIGN KEY ("commission_id") REFERENCES "public"."platform_commissions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "statement_payments" ADD CONSTRAINT "statement_payments_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "statement_payments" ADD CONSTRAINT "statement_payments_statement_id_commission_statements_id_fk" FOREIGN KEY ("statement_id") REFERENCES "public"."commission_statements"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "commission_statements_no_uq" ON "commission_statements" USING btree ("school_id","number");--> statement-breakpoint
CREATE UNIQUE INDEX "commission_statements_month_uq" ON "commission_statements" USING btree ("school_id","month","currency") WHERE status <> 'cancelled';--> statement-breakpoint
CREATE INDEX "commission_statements_school_idx" ON "commission_statements" USING btree ("school_id","created_at");--> statement-breakpoint
CREATE INDEX "statement_lines_statement_idx" ON "statement_lines" USING btree ("statement_id");--> statement-breakpoint
CREATE INDEX "statement_lines_commission_idx" ON "statement_lines" USING btree ("commission_id");--> statement-breakpoint
CREATE INDEX "statement_payments_statement_idx" ON "statement_payments" USING btree ("statement_id");--> statement-breakpoint
CREATE INDEX "statement_payments_school_idx" ON "statement_payments" USING btree ("school_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "statement_payments_momo_uq" ON "statement_payments" USING btree ("momo_payment_id");--> statement-breakpoint
ALTER TABLE "momo_payments" ADD CONSTRAINT "momo_payments_statement_id_commission_statements_id_fk" FOREIGN KEY ("statement_id") REFERENCES "public"."commission_statements"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "platform_commissions" ADD CONSTRAINT "platform_commissions_statement_id_commission_statements_id_fk" FOREIGN KEY ("statement_id") REFERENCES "public"."commission_statements"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "platform_commissions_statement_idx" ON "platform_commissions" USING btree ("statement_id");