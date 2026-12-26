CREATE TABLE "bus_trips" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"school_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"route_id" uuid NOT NULL,
	"vehicle_id" uuid,
	"driver_user_id" uuid,
	"driver_name" text NOT NULL,
	"kind" text DEFAULT 'pickup' NOT NULL,
	"ended_at" timestamp with time zone,
	"lat" double precision,
	"lng" double precision,
	"accuracy" double precision,
	"speed" double precision,
	"at" timestamp with time zone,
	"trail" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"told" jsonb DEFAULT '[]'::jsonb NOT NULL
);
--> statement-breakpoint
ALTER TABLE "transport_allocations" ADD COLUMN "lat" double precision;--> statement-breakpoint
ALTER TABLE "transport_allocations" ADD COLUMN "lng" double precision;--> statement-breakpoint
ALTER TABLE "vehicles" ADD COLUMN "driver_id" uuid;--> statement-breakpoint
ALTER TABLE "bus_trips" ADD CONSTRAINT "bus_trips_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bus_trips" ADD CONSTRAINT "bus_trips_route_id_routes_id_fk" FOREIGN KEY ("route_id") REFERENCES "public"."routes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bus_trips" ADD CONSTRAINT "bus_trips_vehicle_id_vehicles_id_fk" FOREIGN KEY ("vehicle_id") REFERENCES "public"."vehicles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bus_trips" ADD CONSTRAINT "bus_trips_driver_user_id_users_id_fk" FOREIGN KEY ("driver_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "bus_trips_open_idx" ON "bus_trips" USING btree ("school_id","ended_at");--> statement-breakpoint
ALTER TABLE "vehicles" ADD CONSTRAINT "vehicles_driver_id_staff_id_fk" FOREIGN KEY ("driver_id") REFERENCES "public"."staff"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
-- Boarding (hostel) is a new kind of charge. An agreement that covered every kind keeps covering every kind.
UPDATE "commission_agreements" SET "types" = "types" || '["boarding"]'::jsonb WHERE "types" @> '["fees","registration","exam","transport","uniform","event","service","other"]'::jsonb AND NOT "types" @> '["boarding"]'::jsonb;