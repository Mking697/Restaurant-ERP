CREATE TABLE "prepared_batch_movements" (
	"id" text PRIMARY KEY NOT NULL,
	"batch_id" text NOT NULL,
	"qty_delta" numeric(12, 3) NOT NULL,
	"actor_id" text NOT NULL,
	"source_type" text NOT NULL,
	"source_id" text NOT NULL,
	"evidence" text DEFAULT '' NOT NULL,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prepared_batch_movements_nonzero" CHECK ("prepared_batch_movements"."qty_delta" <> 0)
);
--> statement-breakpoint
CREATE TABLE "prepared_batches" (
	"id" text PRIMARY KEY NOT NULL,
	"warehouse_id" text,
	"base_kitchen_menu_item_id" text,
	"branch_id" text,
	"menu_item_id" text,
	"batch_no" text NOT NULL,
	"expiry_date" date,
	"production_id" text,
	"origin_batch_id" text,
	"qty_received" numeric(12, 3) NOT NULL,
	"qty_remaining" numeric(12, 3) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prepared_batches_location_item_xor" CHECK (("prepared_batches"."warehouse_id" is not null and "prepared_batches"."base_kitchen_menu_item_id" is not null and "prepared_batches"."branch_id" is null and "prepared_batches"."menu_item_id" is null) or ("prepared_batches"."branch_id" is not null and "prepared_batches"."menu_item_id" is not null and "prepared_batches"."warehouse_id" is null and "prepared_batches"."base_kitchen_menu_item_id" is null)),
	CONSTRAINT "prepared_batches_qty_positive_bounded" CHECK ("prepared_batches"."qty_received" > 0 and "prepared_batches"."qty_remaining" >= 0 and "prepared_batches"."qty_remaining" <= "prepared_batches"."qty_received"),
	CONSTRAINT "prepared_batches_reference_required" CHECK (length(trim("prepared_batches"."batch_no")) > 0),
	CONSTRAINT "prepared_batches_manufactured_expiry_required" CHECK ("prepared_batches"."production_id" is null or "prepared_batches"."expiry_date" is not null)
);
--> statement-breakpoint
CREATE TABLE "semi_fg_transfer_batch_allocations" (
	"id" text PRIMARY KEY NOT NULL,
	"transfer_id" text NOT NULL,
	"source_batch_id" text NOT NULL,
	"batch_no" text NOT NULL,
	"expiry_date" date,
	"production_id" text,
	"origin_batch_id" text NOT NULL,
	"qty_dispatched" numeric(12, 3) NOT NULL,
	"qty_received" numeric(12, 3),
	CONSTRAINT "semi_fg_transfer_batch_allocations_positive" CHECK ("semi_fg_transfer_batch_allocations"."qty_dispatched" > 0),
	CONSTRAINT "semi_fg_transfer_batch_allocations_received_bounded" CHECK ("semi_fg_transfer_batch_allocations"."qty_received" is null or ("semi_fg_transfer_batch_allocations"."qty_received" >= 0 and "semi_fg_transfer_batch_allocations"."qty_received" <= "semi_fg_transfer_batch_allocations"."qty_dispatched"))
);
--> statement-breakpoint
ALTER TABLE "semi_fg_transfers" ADD COLUMN "idempotency_key" text;--> statement-breakpoint
ALTER TABLE "semi_fg_transfers" ADD COLUMN "dispatch_request" jsonb;--> statement-breakpoint
ALTER TABLE "prepared_batch_movements" ADD CONSTRAINT "prepared_batch_movements_batch_id_prepared_batches_id_fk" FOREIGN KEY ("batch_id") REFERENCES "public"."prepared_batches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prepared_batch_movements" ADD CONSTRAINT "prepared_batch_movements_actor_id_users_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prepared_batches" ADD CONSTRAINT "prepared_batches_warehouse_id_warehouses_id_fk" FOREIGN KEY ("warehouse_id") REFERENCES "public"."warehouses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prepared_batches" ADD CONSTRAINT "prepared_batches_base_kitchen_menu_item_id_base_kitchen_menu_items_id_fk" FOREIGN KEY ("base_kitchen_menu_item_id") REFERENCES "public"."base_kitchen_menu_items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prepared_batches" ADD CONSTRAINT "prepared_batches_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prepared_batches" ADD CONSTRAINT "prepared_batches_menu_item_id_menu_items_id_fk" FOREIGN KEY ("menu_item_id") REFERENCES "public"."menu_items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prepared_batches" ADD CONSTRAINT "prepared_batches_production_id_base_kitchen_semi_fg_productions_id_fk" FOREIGN KEY ("production_id") REFERENCES "public"."base_kitchen_semi_fg_productions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prepared_batches" ADD CONSTRAINT "prepared_batches_origin_batch_id_prepared_batches_id_fk" FOREIGN KEY ("origin_batch_id") REFERENCES "public"."prepared_batches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "semi_fg_transfer_batch_allocations" ADD CONSTRAINT "semi_fg_transfer_batch_allocations_transfer_id_semi_fg_transfers_id_fk" FOREIGN KEY ("transfer_id") REFERENCES "public"."semi_fg_transfers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "semi_fg_transfer_batch_allocations" ADD CONSTRAINT "semi_fg_transfer_batch_allocations_source_batch_id_prepared_batches_id_fk" FOREIGN KEY ("source_batch_id") REFERENCES "public"."prepared_batches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "semi_fg_transfer_batch_allocations" ADD CONSTRAINT "semi_fg_transfer_batch_allocations_production_id_base_kitchen_semi_fg_productions_id_fk" FOREIGN KEY ("production_id") REFERENCES "public"."base_kitchen_semi_fg_productions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "semi_fg_transfer_batch_allocations" ADD CONSTRAINT "semi_fg_transfer_batch_allocations_origin_batch_id_prepared_batches_id_fk" FOREIGN KEY ("origin_batch_id") REFERENCES "public"."prepared_batches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "prepared_batch_movements_batch_idx" ON "prepared_batch_movements" USING btree ("batch_id","created_at");--> statement-breakpoint
CREATE INDEX "prepared_batches_warehouse_fefo_idx" ON "prepared_batches" USING btree ("warehouse_id","base_kitchen_menu_item_id","expiry_date","id");--> statement-breakpoint
CREATE INDEX "prepared_batches_branch_fefo_idx" ON "prepared_batches" USING btree ("branch_id","menu_item_id","expiry_date","id");--> statement-breakpoint
CREATE UNIQUE INDEX "semi_fg_transfer_batch_allocations_transfer_batch_unique" ON "semi_fg_transfer_batch_allocations" USING btree ("transfer_id","source_batch_id");--> statement-breakpoint
CREATE UNIQUE INDEX "semi_fg_transfers_wh_intent_unique" ON "semi_fg_transfers" USING btree ("from_warehouse_id","idempotency_key");