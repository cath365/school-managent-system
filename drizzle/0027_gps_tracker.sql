ALTER TABLE "bus_trips" ADD COLUMN "source" text DEFAULT 'phone' NOT NULL;--> statement-breakpoint
ALTER TABLE "bus_trips" ADD COLUMN "rest_lat" double precision;--> statement-breakpoint
ALTER TABLE "bus_trips" ADD COLUMN "rest_lng" double precision;--> statement-breakpoint
ALTER TABLE "bus_trips" ADD COLUMN "moved_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "bus_trips" ADD COLUMN "roads" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "bus_trips" ADD COLUMN "roads_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "bus_trips" ADD COLUMN "plan" jsonb;--> statement-breakpoint
ALTER TABLE "routes" ADD COLUMN "start_lat" double precision;--> statement-breakpoint
ALTER TABLE "routes" ADD COLUMN "start_lng" double precision;--> statement-breakpoint
ALTER TABLE "vehicles" ADD COLUMN "tracker" text;--> statement-breakpoint
ALTER TABLE "vehicles" ADD COLUMN "seen_lat" double precision;--> statement-breakpoint
ALTER TABLE "vehicles" ADD COLUMN "seen_lng" double precision;--> statement-breakpoint
ALTER TABLE "vehicles" ADD COLUMN "seen_speed" double precision;--> statement-breakpoint
ALTER TABLE "vehicles" ADD COLUMN "seen_accuracy" double precision;--> statement-breakpoint
ALTER TABLE "vehicles" ADD COLUMN "seen_at" timestamp with time zone;--> statement-breakpoint
CREATE UNIQUE INDEX "vehicles_tracker_uq" ON "vehicles" USING btree ("tracker");