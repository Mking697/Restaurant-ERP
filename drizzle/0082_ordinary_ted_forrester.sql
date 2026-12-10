ALTER TYPE "public"."central_po_status" ADD VALUE 'PENDING_OWNER_APPROVAL' BEFORE 'RECEIVED';--> statement-breakpoint
ALTER TABLE "central_purchase_orders" ALTER COLUMN "request_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "central_purchase_requests" ALTER COLUMN "vendor_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "central_purchase_orders" ADD COLUMN "source_request_ids" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "central_purchase_orders" ADD COLUMN "value_tsh" numeric(14, 2) DEFAULT '0' NOT NULL;--> statement-breakpoint
ALTER TABLE "central_purchase_orders" ADD COLUMN "approved_by_id" text;--> statement-breakpoint
ALTER TABLE "central_purchase_orders" ADD COLUMN "approved_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "central_purchase_orders" ADD CONSTRAINT "central_purchase_orders_approved_by_id_users_id_fk" FOREIGN KEY ("approved_by_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;