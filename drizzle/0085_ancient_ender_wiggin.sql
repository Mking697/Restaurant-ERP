DROP INDEX "vendor_rates_vendor_raw_unique";--> statement-breakpoint
ALTER TABLE "stock_movements" ADD COLUMN "reason" text;--> statement-breakpoint
ALTER TABLE "stock_count_lines" ADD COLUMN "variance_reason" text;--> statement-breakpoint
CREATE UNIQUE INDEX "vendor_rates_vendor_raw_active_unique" ON "vendor_rates" USING btree ("vendor_id","raw_material_id") WHERE "vendor_rates"."is_active" = true;