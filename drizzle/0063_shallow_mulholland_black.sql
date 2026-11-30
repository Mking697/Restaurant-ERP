CREATE TYPE "public"."base_kitchen_material_request_status" AS ENUM('PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'CONSUMED');--> statement-breakpoint
ALTER TYPE "public"."role" ADD VALUE 'BASE_KITCHEN_MGR' BEFORE 'BRANCH_MANAGER';--> statement-breakpoint
CREATE TABLE "base_kitchen_bom_recipes" (
	"id" text PRIMARY KEY NOT NULL,
	"base_kitchen_menu_item_id" text NOT NULL,
	"raw_material_id" text NOT NULL,
	"qty_per_unit" numeric(10, 3) NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "base_kitchen_bom_recipes_qty_positive" CHECK ("base_kitchen_bom_recipes"."qty_per_unit" > 0)
);
--> statement-breakpoint
CREATE TABLE "base_kitchen_material_requests" (
	"id" text PRIMARY KEY NOT NULL,
	"raw_material_id" text NOT NULL,
	"qty" numeric(12, 3) NOT NULL,
	"reason_note" text DEFAULT '' NOT NULL,
	"requested_by_id" text NOT NULL,
	"status" "base_kitchen_material_request_status" DEFAULT 'PENDING_APPROVAL' NOT NULL,
	"decided_by_id" text,
	"decided_at" timestamp with time zone,
	"decision_note" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "base_kitchen_menu_items" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"output_unit" text DEFAULT 'kg' NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "base_kitchen_menu_items_name_unique" UNIQUE("name")
);
--> statement-breakpoint
CREATE TABLE "base_kitchen_semi_fg_productions" (
	"id" text PRIMARY KEY NOT NULL,
	"warehouse_id" text NOT NULL,
	"base_kitchen_menu_item_id" text NOT NULL,
	"quantity" numeric(12, 3) NOT NULL,
	"idempotency_key" text NOT NULL,
	"snapshot" jsonb NOT NULL,
	"produced_by_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "base_kitchen_semi_fg_productions_positive" CHECK ("base_kitchen_semi_fg_productions"."quantity" > 0)
);
--> statement-breakpoint
CREATE TABLE "warehouse_semi_fg_stock" (
	"id" text PRIMARY KEY NOT NULL,
	"warehouse_id" text NOT NULL,
	"base_kitchen_menu_item_id" text NOT NULL,
	"qty_on_hand" numeric(12, 3) DEFAULT '0' NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "warehouse_semi_fg_stock_nonnegative" CHECK ("warehouse_semi_fg_stock"."qty_on_hand" >= 0)
);
--> statement-breakpoint
ALTER TABLE "semi_fg_transfers" DROP CONSTRAINT "semi_fg_transfers_branches_differ";--> statement-breakpoint
DROP INDEX "semi_fg_transfers_from_idx";--> statement-breakpoint
ALTER TABLE "semi_fg_transfers" ALTER COLUMN "from_branch_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "semi_fg_transfers" ALTER COLUMN "source_menu_item_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "semi_fg_transfers" ADD COLUMN "from_warehouse_id" text;--> statement-breakpoint
ALTER TABLE "semi_fg_transfers" ADD COLUMN "source_base_kitchen_menu_item_id" text;--> statement-breakpoint
ALTER TABLE "base_kitchen_bom_recipes" ADD CONSTRAINT "base_kitchen_bom_recipes_base_kitchen_menu_item_id_base_kitchen_menu_items_id_fk" FOREIGN KEY ("base_kitchen_menu_item_id") REFERENCES "public"."base_kitchen_menu_items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "base_kitchen_bom_recipes" ADD CONSTRAINT "base_kitchen_bom_recipes_raw_material_id_raw_materials_id_fk" FOREIGN KEY ("raw_material_id") REFERENCES "public"."raw_materials"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "base_kitchen_material_requests" ADD CONSTRAINT "base_kitchen_material_requests_raw_material_id_raw_materials_id_fk" FOREIGN KEY ("raw_material_id") REFERENCES "public"."raw_materials"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "base_kitchen_material_requests" ADD CONSTRAINT "base_kitchen_material_requests_requested_by_id_users_id_fk" FOREIGN KEY ("requested_by_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "base_kitchen_material_requests" ADD CONSTRAINT "base_kitchen_material_requests_decided_by_id_users_id_fk" FOREIGN KEY ("decided_by_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "base_kitchen_semi_fg_productions" ADD CONSTRAINT "base_kitchen_semi_fg_productions_warehouse_id_warehouses_id_fk" FOREIGN KEY ("warehouse_id") REFERENCES "public"."warehouses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "base_kitchen_semi_fg_productions" ADD CONSTRAINT "base_kitchen_semi_fg_productions_base_kitchen_menu_item_id_base_kitchen_menu_items_id_fk" FOREIGN KEY ("base_kitchen_menu_item_id") REFERENCES "public"."base_kitchen_menu_items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "base_kitchen_semi_fg_productions" ADD CONSTRAINT "base_kitchen_semi_fg_productions_produced_by_id_users_id_fk" FOREIGN KEY ("produced_by_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "warehouse_semi_fg_stock" ADD CONSTRAINT "warehouse_semi_fg_stock_warehouse_id_warehouses_id_fk" FOREIGN KEY ("warehouse_id") REFERENCES "public"."warehouses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "warehouse_semi_fg_stock" ADD CONSTRAINT "warehouse_semi_fg_stock_base_kitchen_menu_item_id_base_kitchen_menu_items_id_fk" FOREIGN KEY ("base_kitchen_menu_item_id") REFERENCES "public"."base_kitchen_menu_items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "base_kitchen_bom_recipes_item_material_unique" ON "base_kitchen_bom_recipes" USING btree ("base_kitchen_menu_item_id","raw_material_id");--> statement-breakpoint
CREATE INDEX "base_kitchen_bom_recipes_item_idx" ON "base_kitchen_bom_recipes" USING btree ("base_kitchen_menu_item_id");--> statement-breakpoint
CREATE UNIQUE INDEX "base_kitchen_semi_fg_productions_wh_key_unique" ON "base_kitchen_semi_fg_productions" USING btree ("warehouse_id","idempotency_key");--> statement-breakpoint
CREATE INDEX "base_kitchen_semi_fg_productions_wh_created_idx" ON "base_kitchen_semi_fg_productions" USING btree ("warehouse_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "warehouse_semi_fg_stock_wh_item_unique" ON "warehouse_semi_fg_stock" USING btree ("warehouse_id","base_kitchen_menu_item_id");--> statement-breakpoint
ALTER TABLE "semi_fg_transfers" ADD CONSTRAINT "semi_fg_transfers_from_warehouse_id_warehouses_id_fk" FOREIGN KEY ("from_warehouse_id") REFERENCES "public"."warehouses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "semi_fg_transfers" ADD CONSTRAINT "semi_fg_transfers_source_base_kitchen_menu_item_id_base_kitchen_menu_items_id_fk" FOREIGN KEY ("source_base_kitchen_menu_item_id") REFERENCES "public"."base_kitchen_menu_items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "semi_fg_transfers_from_branch_idx" ON "semi_fg_transfers" USING btree ("from_branch_id");--> statement-breakpoint
CREATE INDEX "semi_fg_transfers_from_warehouse_idx" ON "semi_fg_transfers" USING btree ("from_warehouse_id");--> statement-breakpoint
ALTER TABLE "semi_fg_transfers" ADD CONSTRAINT "semi_fg_transfers_source_xor" CHECK (("semi_fg_transfers"."from_branch_id" is not null and "semi_fg_transfers"."from_warehouse_id" is null and "semi_fg_transfers"."source_menu_item_id" is not null and "semi_fg_transfers"."source_base_kitchen_menu_item_id" is null) or ("semi_fg_transfers"."from_warehouse_id" is not null and "semi_fg_transfers"."from_branch_id" is null and "semi_fg_transfers"."source_base_kitchen_menu_item_id" is not null and "semi_fg_transfers"."source_menu_item_id" is null));--> statement-breakpoint
ALTER TABLE "semi_fg_transfers" ADD CONSTRAINT "semi_fg_transfers_branches_differ" CHECK ("semi_fg_transfers"."from_branch_id" is null or "semi_fg_transfers"."from_branch_id" <> "semi_fg_transfers"."to_branch_id");