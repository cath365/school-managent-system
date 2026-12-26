ALTER TABLE "payslips" ADD COLUMN "paye" numeric(14, 2) DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "payslips" ADD COLUMN "napsa" numeric(14, 2) DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "payslips" ADD COLUMN "nhima" numeric(14, 2) DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "payslips" ADD COLUMN "napsa_employer" numeric(14, 2) DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "payslips" ADD COLUMN "nhima_employer" numeric(14, 2) DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "platform_settings" ADD COLUMN "payroll_tax" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "schools" ADD COLUMN "payroll_tax" text DEFAULT 'auto' NOT NULL;--> statement-breakpoint
ALTER TABLE "staff" ADD COLUMN "nrc" text;--> statement-breakpoint
ALTER TABLE "staff" ADD COLUMN "tpin" text;--> statement-breakpoint
ALTER TABLE "staff" ADD COLUMN "napsa_no" text;--> statement-breakpoint
ALTER TABLE "staff" ADD COLUMN "nhima_no" text;--> statement-breakpoint
ALTER TABLE "staff" ADD COLUMN "pays_paye" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "staff" ADD COLUMN "pays_napsa" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "staff" ADD COLUMN "pays_nhima" boolean DEFAULT true NOT NULL;