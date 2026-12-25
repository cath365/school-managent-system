CREATE TABLE "budgets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"school_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"name" text NOT NULL,
	"category_id" uuid,
	"department_id" uuid,
	"starts_on" date NOT NULL,
	"ends_on" date NOT NULL,
	"amount" numeric(14, 2) NOT NULL,
	"notes" text,
	CONSTRAINT "budgets_amount_ck" CHECK ("budgets"."amount" >= 0),
	CONSTRAINT "budgets_dates_ck" CHECK ("budgets"."ends_on" >= "budgets"."starts_on")
);
--> statement-breakpoint
CREATE TABLE "expense_approvals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"school_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expense_id" uuid,
	"purchase_id" uuid,
	"reference" text NOT NULL,
	"decision" text NOT NULL,
	"level" integer,
	"amount" numeric(14, 2) NOT NULL,
	"currency" text NOT NULL,
	"user_id" uuid,
	"user_name" text NOT NULL,
	"role" text NOT NULL,
	"reason" text,
	CONSTRAINT "expense_approvals_subject_ck" CHECK (("expense_approvals"."expense_id" is not null) <> ("expense_approvals"."purchase_id" is not null))
);
--> statement-breakpoint
CREATE TABLE "finance_changes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"school_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"entity" text NOT NULL,
	"entity_id" uuid,
	"reference" text,
	"action" text NOT NULL,
	"amount" numeric(14, 2),
	"before" jsonb,
	"after" jsonb,
	"user_id" uuid,
	"user_name" text NOT NULL,
	"role" text NOT NULL,
	"note" text
);
--> statement-breakpoint
CREATE TABLE "finance_settings" (
	"school_id" uuid PRIMARY KEY NOT NULL,
	"approvals_on" boolean DEFAULT false NOT NULL,
	"accountant_limit" numeric(14, 2) DEFAULT 0 NOT NULL,
	"admin_limit" numeric(14, 2),
	"self_approval" boolean DEFAULT false NOT NULL,
	"large_expense" numeric(14, 2),
	"unusual_times" numeric(6, 2) DEFAULT 3,
	"overdue_percent" integer DEFAULT 25,
	"waiting_days" integer DEFAULT 3,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" text
);
--> statement-breakpoint
CREATE TABLE "purchase_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"school_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"number" text NOT NULL,
	"title" text NOT NULL,
	"description" text,
	"department_id" uuid,
	"category_id" uuid,
	"budget_id" uuid,
	"needed_by" date,
	"estimate" numeric(14, 2) DEFAULT 0 NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"level" integer,
	"chosen_quote_id" uuid,
	"expense_id" uuid,
	"requested_by" uuid,
	"requested_name" text,
	"submitted_at" timestamp with time zone,
	"decided_at" timestamp with time zone,
	"reason" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "quotations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"school_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"purchase_id" uuid NOT NULL,
	"supplier_id" uuid NOT NULL,
	"amount" numeric(14, 2) NOT NULL,
	"valid_until" date,
	"reference" text,
	"file_id" uuid,
	"notes" text,
	"added_by" text,
	CONSTRAINT "quotations_amount_ck" CHECK ("quotations"."amount" >= 0)
);
--> statement-breakpoint
CREATE TABLE "suppliers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"school_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"name" text NOT NULL,
	"contact" text,
	"phone" text,
	"email" text,
	"address" text,
	"supplies" text,
	"notes" text,
	"active" boolean DEFAULT true NOT NULL
);
--> statement-breakpoint
-- Expenses recorded before approvals existed were money already spent, so they start as paid. New ones start as drafts.
ALTER TABLE "expenses" ADD COLUMN "status" text DEFAULT 'paid' NOT NULL;--> statement-breakpoint
ALTER TABLE "expenses" ALTER COLUMN "status" SET DEFAULT 'draft';--> statement-breakpoint
ALTER TABLE "expenses" ADD COLUMN "level" integer;--> statement-breakpoint
ALTER TABLE "expenses" ADD COLUMN "department_id" uuid;--> statement-breakpoint
ALTER TABLE "expenses" ADD COLUMN "supplier_id" uuid;--> statement-breakpoint
ALTER TABLE "expenses" ADD COLUMN "purchase_id" uuid;--> statement-breakpoint
ALTER TABLE "expenses" ADD COLUMN "requested_by" uuid;--> statement-breakpoint
ALTER TABLE "expenses" ADD COLUMN "requested_name" text;--> statement-breakpoint
ALTER TABLE "expenses" ADD COLUMN "submitted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "expenses" ADD COLUMN "decided_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "expenses" ADD COLUMN "paid_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "expenses" ADD COLUMN "paid_by" text;--> statement-breakpoint
ALTER TABLE "expenses" ADD COLUMN "reversal_of" uuid;--> statement-breakpoint
ALTER TABLE "expenses" ADD COLUMN "reason" text;--> statement-breakpoint
ALTER TABLE "expenses" ADD COLUMN "updated_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "budgets" ADD CONSTRAINT "budgets_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "budgets" ADD CONSTRAINT "budgets_category_id_expense_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."expense_categories"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "budgets" ADD CONSTRAINT "budgets_department_id_departments_id_fk" FOREIGN KEY ("department_id") REFERENCES "public"."departments"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expense_approvals" ADD CONSTRAINT "expense_approvals_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expense_approvals" ADD CONSTRAINT "expense_approvals_expense_id_expenses_id_fk" FOREIGN KEY ("expense_id") REFERENCES "public"."expenses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expense_approvals" ADD CONSTRAINT "expense_approvals_purchase_id_purchase_requests_id_fk" FOREIGN KEY ("purchase_id") REFERENCES "public"."purchase_requests"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expense_approvals" ADD CONSTRAINT "expense_approvals_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finance_changes" ADD CONSTRAINT "finance_changes_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finance_changes" ADD CONSTRAINT "finance_changes_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finance_settings" ADD CONSTRAINT "finance_settings_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_requests" ADD CONSTRAINT "purchase_requests_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_requests" ADD CONSTRAINT "purchase_requests_department_id_departments_id_fk" FOREIGN KEY ("department_id") REFERENCES "public"."departments"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_requests" ADD CONSTRAINT "purchase_requests_category_id_expense_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."expense_categories"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_requests" ADD CONSTRAINT "purchase_requests_budget_id_budgets_id_fk" FOREIGN KEY ("budget_id") REFERENCES "public"."budgets"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_requests" ADD CONSTRAINT "purchase_requests_requested_by_users_id_fk" FOREIGN KEY ("requested_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quotations" ADD CONSTRAINT "quotations_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quotations" ADD CONSTRAINT "quotations_purchase_id_purchase_requests_id_fk" FOREIGN KEY ("purchase_id") REFERENCES "public"."purchase_requests"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quotations" ADD CONSTRAINT "quotations_supplier_id_suppliers_id_fk" FOREIGN KEY ("supplier_id") REFERENCES "public"."suppliers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "suppliers" ADD CONSTRAINT "suppliers_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "budgets_school_idx" ON "budgets" USING btree ("school_id");--> statement-breakpoint
CREATE INDEX "expense_approvals_expense_idx" ON "expense_approvals" USING btree ("expense_id");--> statement-breakpoint
CREATE INDEX "expense_approvals_purchase_idx" ON "expense_approvals" USING btree ("purchase_id");--> statement-breakpoint
CREATE INDEX "expense_approvals_school_idx" ON "expense_approvals" USING btree ("school_id","created_at");--> statement-breakpoint
CREATE INDEX "finance_changes_school_idx" ON "finance_changes" USING btree ("school_id","created_at");--> statement-breakpoint
CREATE INDEX "finance_changes_entity_idx" ON "finance_changes" USING btree ("entity_id");--> statement-breakpoint
CREATE UNIQUE INDEX "purchase_requests_no_uq" ON "purchase_requests" USING btree ("school_id","number");--> statement-breakpoint
CREATE INDEX "purchase_requests_status_idx" ON "purchase_requests" USING btree ("school_id","status");--> statement-breakpoint
CREATE INDEX "quotations_purchase_idx" ON "quotations" USING btree ("purchase_id");--> statement-breakpoint
CREATE INDEX "suppliers_school_idx" ON "suppliers" USING btree ("school_id");--> statement-breakpoint
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_department_id_departments_id_fk" FOREIGN KEY ("department_id") REFERENCES "public"."departments"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_supplier_id_suppliers_id_fk" FOREIGN KEY ("supplier_id") REFERENCES "public"."suppliers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_purchase_id_purchase_requests_id_fk" FOREIGN KEY ("purchase_id") REFERENCES "public"."purchase_requests"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_requested_by_users_id_fk" FOREIGN KEY ("requested_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_reversal_of_expenses_id_fk" FOREIGN KEY ("reversal_of") REFERENCES "public"."expenses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "expenses_status_idx" ON "expenses" USING btree ("school_id","status");--> statement-breakpoint
CREATE INDEX "expenses_day_idx" ON "expenses" USING btree ("school_id","spent_on");--> statement-breakpoint
CREATE UNIQUE INDEX "expenses_reversal_uq" ON "expenses" USING btree ("reversal_of");--> statement-breakpoint
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_amount_ck" CHECK ("expenses"."amount" >= 0 or "expenses"."reversal_of" is not null);--> statement-breakpoint
-- Their last change is when they were made, not when this migration ran.
UPDATE "expenses" SET "updated_at" = "created_at";--> statement-breakpoint
-- The money record history is only ever added to. A row can't be changed, and can't be removed while its school exists.
CREATE OR REPLACE FUNCTION "finance_changes_keep"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' AND NOT EXISTS (SELECT 1 FROM "schools" WHERE "id" = OLD."school_id") THEN RETURN OLD; END IF;
  RAISE EXCEPTION 'The money record history can not be changed or removed' USING ERRCODE = 'P0001';
END $$;--> statement-breakpoint
CREATE TRIGGER "finance_changes_keep" BEFORE UPDATE OR DELETE ON "finance_changes" FOR EACH ROW EXECUTE FUNCTION "finance_changes_keep"();--> statement-breakpoint
CREATE TRIGGER "expense_approvals_keep" BEFORE UPDATE OR DELETE ON "expense_approvals" FOR EACH ROW EXECUTE FUNCTION "finance_changes_keep"();