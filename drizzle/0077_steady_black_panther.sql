ALTER TABLE "warehouses" ADD COLUMN "address" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "central_purchase_order_lines" ADD COLUMN "vat_percent" numeric(5, 2) DEFAULT '18' NOT NULL;--> statement-breakpoint
ALTER TABLE "central_purchase_order_lines" ADD COLUMN "batch_no_hint" text DEFAULT '' NOT NULL;