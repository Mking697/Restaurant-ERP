CREATE TABLE "warehouse_valuation_snapshots" (
	"id" text PRIMARY KEY NOT NULL,
	"snapshot_date" text NOT NULL,
	"warehouse_type" text NOT NULL,
	"item_count" integer NOT NULL,
	"total_value" numeric(14, 2) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "warehouse_valuation_snapshots_date_type_unique" ON "warehouse_valuation_snapshots" USING btree ("snapshot_date","warehouse_type");