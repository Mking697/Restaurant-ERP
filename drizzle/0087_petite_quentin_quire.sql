CREATE TABLE "pos_dining_tables" (
	"id" text PRIMARY KEY NOT NULL,
	"branch_id" text NOT NULL,
	"table_no" text NOT NULL,
	"cleared_evidence" text DEFAULT '' NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "pos_table_actions" (
	"id" text PRIMARY KEY NOT NULL,
	"branch_id" text NOT NULL,
	"table_id" text NOT NULL,
	"actor_id" text NOT NULL,
	"action" text NOT NULL,
	"request_key" text NOT NULL,
	"request_json" jsonb NOT NULL,
	"response_json" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
DROP INDEX "payroll_employee_month_branch_unique";--> statement-breakpoint
DROP INDEX "payroll_branch_month_unique";--> statement-breakpoint
ALTER TABLE "menu_item_variants" ADD COLUMN "variant_menu_item_id" text;--> statement-breakpoint
ALTER TABLE "menu_items" ADD COLUMN "sold_out_on" date;--> statement-breakpoint
ALTER TABLE "central_grn_lines" ADD COLUMN "po_line_id" text;--> statement-breakpoint
ALTER TABLE "pos_dining_tables" ADD CONSTRAINT "pos_dining_tables_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pos_table_actions" ADD CONSTRAINT "pos_table_actions_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pos_table_actions" ADD CONSTRAINT "pos_table_actions_table_id_pos_dining_tables_id_fk" FOREIGN KEY ("table_id") REFERENCES "public"."pos_dining_tables"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pos_table_actions" ADD CONSTRAINT "pos_table_actions_actor_id_users_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "pos_dining_tables_branch_number_unique" ON "pos_dining_tables" USING btree ("branch_id","table_no");--> statement-breakpoint
CREATE UNIQUE INDEX "pos_table_actions_branch_key_unique" ON "pos_table_actions" USING btree ("branch_id","request_key");--> statement-breakpoint
ALTER TABLE "menu_item_variants" ADD CONSTRAINT "menu_item_variants_variant_menu_item_id_menu_items_id_fk" FOREIGN KEY ("variant_menu_item_id") REFERENCES "public"."menu_items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "central_grn_lines" ADD CONSTRAINT "central_grn_lines_po_line_id_central_purchase_order_lines_id_fk" FOREIGN KEY ("po_line_id") REFERENCES "public"."central_purchase_order_lines"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "menu_item_variants_dish_unique" ON "menu_item_variants" USING btree ("variant_menu_item_id");--> statement-breakpoint
CREATE UNIQUE INDEX "payroll_employee_run_unique" ON "payroll_snapshots" USING btree ("employee_id","run_id");--> statement-breakpoint
CREATE UNIQUE INDEX "payroll_branch_month_unique" ON "payroll_runs" USING btree ("branch_id","month") WHERE "payroll_runs"."reversed_at" is null;