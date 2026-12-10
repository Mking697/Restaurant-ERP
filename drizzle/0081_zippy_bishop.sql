CREATE TABLE "central_vendor_claims" (
	"id" text PRIMARY KEY NOT NULL,
	"po_id" text NOT NULL,
	"grn_id" text NOT NULL,
	"vendor_id" text NOT NULL,
	"raw_material_id" text NOT NULL,
	"qty_failed" numeric(12, 3) NOT NULL,
	"value_tsh" numeric(12, 2) NOT NULL,
	"reason" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"resolved_at" timestamp with time zone,
	"resolved_by_id" text,
	"resolution_note" text DEFAULT '' NOT NULL
);
--> statement-breakpoint
ALTER TABLE "central_vendor_claims" ADD CONSTRAINT "central_vendor_claims_po_id_central_purchase_orders_id_fk" FOREIGN KEY ("po_id") REFERENCES "public"."central_purchase_orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "central_vendor_claims" ADD CONSTRAINT "central_vendor_claims_grn_id_central_grns_id_fk" FOREIGN KEY ("grn_id") REFERENCES "public"."central_grns"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "central_vendor_claims" ADD CONSTRAINT "central_vendor_claims_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "central_vendor_claims" ADD CONSTRAINT "central_vendor_claims_raw_material_id_raw_materials_id_fk" FOREIGN KEY ("raw_material_id") REFERENCES "public"."raw_materials"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "central_vendor_claims" ADD CONSTRAINT "central_vendor_claims_resolved_by_id_users_id_fk" FOREIGN KEY ("resolved_by_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "central_vendor_claims_vendor_id_idx" ON "central_vendor_claims" USING btree ("vendor_id");