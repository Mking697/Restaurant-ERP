CREATE TYPE "public"."central_vendor_claim_resolution_type" AS ENUM('CREDITED_NEXT_INVOICE', 'WRITTEN_OFF', 'OTHER');--> statement-breakpoint
ALTER TYPE "public"."central_po_status" ADD VALUE 'CANCELLED';--> statement-breakpoint
ALTER TYPE "public"."central_purchase_request_status" ADD VALUE 'CANCELLED';--> statement-breakpoint
ALTER TABLE "payroll_runs" ADD COLUMN "reversed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "payroll_runs" ADD COLUMN "reversed_by_id" text;--> statement-breakpoint
ALTER TABLE "central_vendor_claims" ADD COLUMN "resolution_type" "central_vendor_claim_resolution_type";--> statement-breakpoint
ALTER TABLE "payroll_runs" ADD CONSTRAINT "payroll_runs_reversed_by_id_users_id_fk" FOREIGN KEY ("reversed_by_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;