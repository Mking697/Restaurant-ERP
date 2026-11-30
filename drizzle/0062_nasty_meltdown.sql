CREATE TYPE "public"."raw_material_source" AS ENUM('CENTRAL', 'BASE_KITCHEN');--> statement-breakpoint
ALTER TYPE "public"."warehouse_type" ADD VALUE 'BASE_KITCHEN';--> statement-breakpoint
ALTER TABLE "raw_materials" ADD COLUMN "source_warehouse_type" "raw_material_source" DEFAULT 'CENTRAL' NOT NULL;