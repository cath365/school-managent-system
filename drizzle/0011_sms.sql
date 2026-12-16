CREATE TABLE "sms_messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"school_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"to" text NOT NULL,
	"body" text NOT NULL,
	"parts" integer NOT NULL,
	"kind" text NOT NULL,
	"ref" text,
	"status" text NOT NULL,
	"outside_id" text,
	"error" text,
	"user_name" text
);
--> statement-breakpoint
ALTER TABLE "schools" ADD COLUMN "sms" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "sms_messages" ADD CONSTRAINT "sms_messages_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "sms_school_idx" ON "sms_messages" USING btree ("school_id","created_at");--> statement-breakpoint
CREATE INDEX "sms_ref_idx" ON "sms_messages" USING btree ("school_id","ref");