ALTER TABLE "system_resets" ADD COLUMN "scope" text DEFAULT 'FULL' NOT NULL;--> statement-breakpoint
ALTER TABLE "system_resets" ADD COLUMN "table_names" text[] DEFAULT '{}' NOT NULL;