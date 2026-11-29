CREATE TYPE "public"."vendor_scope" AS ENUM('CENTRAL', 'STORE');--> statement-breakpoint
ALTER TABLE "vendors" ADD COLUMN "scope" "vendor_scope" DEFAULT 'STORE' NOT NULL;