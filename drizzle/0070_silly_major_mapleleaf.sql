CREATE TABLE "display_number_sequences" (
	"id" text PRIMARY KEY NOT NULL,
	"branch_id" text NOT NULL,
	"sequence_type" text NOT NULL,
	"last_value" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
ALTER TABLE "indents" ADD COLUMN "indent_number" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "display_number_sequences" ADD CONSTRAINT "display_number_sequences_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
-- Dec 2026 (Owner request: simple sequential Indent No./Order No., 0001
-- onward, per branch, never reset) — backfill existing rows BEFORE the
-- unique indexes below are created, so historical indents/orders get a
-- real number instead of staying blank/colliding, and the counter table
-- is seeded to continue exactly where the backfill left off.
UPDATE "indents" SET "indent_number" = lpad(sub.rn::text, 4, '0')
FROM (SELECT "id", row_number() OVER (PARTITION BY "branch_id" ORDER BY "created_at", "id") AS rn FROM "indents") sub
WHERE "indents"."id" = sub."id";--> statement-breakpoint
UPDATE "pos_orders" SET "order_number" = lpad(sub.rn::text, 4, '0')
FROM (SELECT "id", row_number() OVER (PARTITION BY "branch_id" ORDER BY "created_at", "id") AS rn FROM "pos_orders") sub
WHERE "pos_orders"."id" = sub."id";--> statement-breakpoint
INSERT INTO "display_number_sequences" ("id", "branch_id", "sequence_type", "last_value")
SELECT "branch_id" || ':INDENT', "branch_id", 'INDENT', count(*)::int FROM "indents" GROUP BY "branch_id";--> statement-breakpoint
INSERT INTO "display_number_sequences" ("id", "branch_id", "sequence_type", "last_value")
SELECT "branch_id" || ':ORDER', "branch_id", 'ORDER', count(*)::int FROM "pos_orders" GROUP BY "branch_id";--> statement-breakpoint
CREATE UNIQUE INDEX "display_number_sequences_scope_unique" ON "display_number_sequences" USING btree ("branch_id","sequence_type");--> statement-breakpoint
CREATE UNIQUE INDEX "indents_branch_number_unique" ON "indents" USING btree ("branch_id","indent_number");
