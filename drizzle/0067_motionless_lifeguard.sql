CREATE TABLE "journal_posting_failures" (
	"id" text PRIMARY KEY NOT NULL,
	"branch_id" text,
	"reference_type" text NOT NULL,
	"reference_id" text NOT NULL,
	"description" text NOT NULL,
	"error_message" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "journal_entries" ALTER COLUMN "branch_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "journal_posting_failures" ADD CONSTRAINT "journal_posting_failures_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "journal_posting_failures_created_idx" ON "journal_posting_failures" USING btree ("created_at");