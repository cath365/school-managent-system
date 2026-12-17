CREATE TABLE "visits" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"day" date NOT NULL,
	"path" text NOT NULL,
	"school_id" uuid,
	"visitor" text NOT NULL,
	"country" text,
	"device" text NOT NULL,
	"source" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "visits" ADD CONSTRAINT "visits_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "visits_day_idx" ON "visits" USING btree ("day");--> statement-breakpoint
CREATE INDEX "visits_school_idx" ON "visits" USING btree ("school_id","day");--> statement-breakpoint
ALTER TABLE "visits" ENABLE ROW LEVEL SECURITY;