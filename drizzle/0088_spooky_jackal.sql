CREATE TYPE "public"."staff_escalation_status" AS ENUM('OPEN', 'ACKNOWLEDGED', 'RESOLVED');--> statement-breakpoint
CREATE TABLE "staff_escalations" (
	"id" text PRIMARY KEY NOT NULL,
	"actor_id" text NOT NULL,
	"actor_name" text NOT NULL,
	"branch_id" text,
	"screen" text NOT NULL,
	"error_message" text NOT NULL,
	"context_note" text,
	"status" "staff_escalation_status" DEFAULT 'OPEN' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"resolved_at" timestamp with time zone,
	"resolved_by_id" text
);
--> statement-breakpoint
ALTER TABLE "staff_escalations" ADD CONSTRAINT "staff_escalations_actor_id_users_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_escalations" ADD CONSTRAINT "staff_escalations_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_escalations" ADD CONSTRAINT "staff_escalations_resolved_by_id_users_id_fk" FOREIGN KEY ("resolved_by_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "staff_escalations_status_idx" ON "staff_escalations" USING btree ("status");--> statement-breakpoint
CREATE INDEX "staff_escalations_created_at_idx" ON "staff_escalations" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "staff_escalations_branch_id_idx" ON "staff_escalations" USING btree ("branch_id");