ALTER TABLE "raw_materials" ADD COLUMN "description" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "raw_materials" ADD COLUMN "brand" text DEFAULT 'Generic' NOT NULL;--> statement-breakpoint
ALTER TABLE "raw_materials" ADD COLUMN "price" numeric(12, 2);--> statement-breakpoint
ALTER TABLE "vendors" ADD COLUMN "contact_person" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "vendors" ADD COLUMN "address" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "vendors" ADD COLUMN "vrn" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "vendors" ADD COLUMN "currency" text DEFAULT 'TZS' NOT NULL;--> statement-breakpoint
ALTER TABLE "vendors" ADD COLUMN "payment_terms" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "vendors" ADD COLUMN "bank_details" text DEFAULT '' NOT NULL;