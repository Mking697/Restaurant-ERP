ALTER TABLE "central_grn_lines" ADD COLUMN "expiry_date" date;--> statement-breakpoint
ALTER TABLE "central_grn_lines" ADD COLUMN "non_expiring" boolean DEFAULT false NOT NULL;