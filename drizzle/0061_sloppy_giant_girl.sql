CREATE TYPE "public"."ad_hoc_dispatch_status" AS ENUM('PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'CONSUMED');--> statement-breakpoint
CREATE TABLE "ad_hoc_dispatch_requests" (
	"id" text PRIMARY KEY NOT NULL,
	"branch_id" text NOT NULL,
	"raw_material_id" text NOT NULL,
	"qty" numeric(12, 3) NOT NULL,
	"reason_note" text DEFAULT '' NOT NULL,
	"requested_by_id" text NOT NULL,
	"status" "ad_hoc_dispatch_status" DEFAULT 'PENDING_APPROVAL' NOT NULL,
	"decided_by_id" text,
	"decided_at" timestamp with time zone,
	"decision_note" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "stock_transfers" ADD COLUMN "ad_hoc_request_id" text;--> statement-breakpoint
ALTER TABLE "ad_hoc_dispatch_requests" ADD CONSTRAINT "ad_hoc_dispatch_requests_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ad_hoc_dispatch_requests" ADD CONSTRAINT "ad_hoc_dispatch_requests_raw_material_id_raw_materials_id_fk" FOREIGN KEY ("raw_material_id") REFERENCES "public"."raw_materials"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ad_hoc_dispatch_requests" ADD CONSTRAINT "ad_hoc_dispatch_requests_requested_by_id_users_id_fk" FOREIGN KEY ("requested_by_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ad_hoc_dispatch_requests" ADD CONSTRAINT "ad_hoc_dispatch_requests_decided_by_id_users_id_fk" FOREIGN KEY ("decided_by_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ad_hoc_dispatch_requests_branch_id_idx" ON "ad_hoc_dispatch_requests" USING btree ("branch_id");--> statement-breakpoint
ALTER TABLE "stock_transfers" ADD CONSTRAINT "stock_transfers_ad_hoc_request_id_ad_hoc_dispatch_requests_id_fk" FOREIGN KEY ("ad_hoc_request_id") REFERENCES "public"."ad_hoc_dispatch_requests"("id") ON DELETE no action ON UPDATE no action;