CREATE TABLE "bus_legs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"school_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"route_id" uuid NOT NULL,
	"trip_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"from_lat" double precision NOT NULL,
	"from_lng" double precision NOT NULL,
	"to_lat" double precision NOT NULL,
	"to_lng" double precision NOT NULL,
	"seconds" integer NOT NULL,
	"est" integer,
	"road" boolean DEFAULT false NOT NULL,
	"wait" integer DEFAULT 0 NOT NULL,
	"metres" integer NOT NULL,
	"line" jsonb NOT NULL
);
--> statement-breakpoint
ALTER TABLE "bus_trips" ADD COLUMN "leg" jsonb;--> statement-breakpoint
ALTER TABLE "bus_legs" ADD CONSTRAINT "bus_legs_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bus_legs" ADD CONSTRAINT "bus_legs_route_id_routes_id_fk" FOREIGN KEY ("route_id") REFERENCES "public"."routes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bus_legs" ADD CONSTRAINT "bus_legs_trip_id_bus_trips_id_fk" FOREIGN KEY ("trip_id") REFERENCES "public"."bus_trips"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "bus_legs_route_idx" ON "bus_legs" USING btree ("school_id","route_id","kind","created_at");--> statement-breakpoint
ALTER TABLE "bus_legs" ENABLE ROW LEVEL SECURITY;