ALTER TYPE "public"."pos_attempt_action" ADD VALUE 'CHANGE_TABLE';--> statement-breakpoint
ALTER TYPE "public"."central_po_status" ADD VALUE 'PARTIALLY_RECEIVED' BEFORE 'RECEIVED';--> statement-breakpoint
CREATE TABLE "bom_recipe_history" (
	"id" text PRIMARY KEY NOT NULL,
	"branch_id" text NOT NULL,
	"menu_item_id" text NOT NULL,
	"components_snapshot" jsonb NOT NULL,
	"actor_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "menu_item_variants" (
	"id" text PRIMARY KEY NOT NULL,
	"branch_id" text NOT NULL,
	"menu_item_id" text NOT NULL,
	"label" text NOT NULL,
	"qty_multiplier" numeric(10, 3) DEFAULT '1.000' NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bank_reconciliations" (
	"id" text PRIMARY KEY NOT NULL,
	"branch_id" text NOT NULL,
	"statement_date" timestamp with time zone NOT NULL,
	"entered_balance_tsh" numeric(14, 2) NOT NULL,
	"computed_balance_tsh" numeric(14, 2) NOT NULL,
	"delta_tsh" numeric(14, 2) NOT NULL,
	"actor_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "employee_branch_transfers" (
	"id" text PRIMARY KEY NOT NULL,
	"employee_id" text NOT NULL,
	"from_branch_id" text NOT NULL,
	"to_branch_id" text NOT NULL,
	"effective_date" date NOT NULL,
	"actor_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
DROP INDEX "payroll_employee_month_unique";--> statement-breakpoint
ALTER TABLE "raw_materials" ADD COLUMN "is_active" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "pos_orders" ADD COLUMN "tip_amount" numeric(10, 2) DEFAULT '0' NOT NULL;--> statement-breakpoint
ALTER TABLE "bom_recipe_history" ADD CONSTRAINT "bom_recipe_history_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bom_recipe_history" ADD CONSTRAINT "bom_recipe_history_menu_item_id_menu_items_id_fk" FOREIGN KEY ("menu_item_id") REFERENCES "public"."menu_items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bom_recipe_history" ADD CONSTRAINT "bom_recipe_history_actor_id_users_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "menu_item_variants" ADD CONSTRAINT "menu_item_variants_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "menu_item_variants" ADD CONSTRAINT "menu_item_variants_menu_item_id_menu_items_id_fk" FOREIGN KEY ("menu_item_id") REFERENCES "public"."menu_items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bank_reconciliations" ADD CONSTRAINT "bank_reconciliations_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bank_reconciliations" ADD CONSTRAINT "bank_reconciliations_actor_id_users_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "employee_branch_transfers" ADD CONSTRAINT "employee_branch_transfers_employee_id_employees_id_fk" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "employee_branch_transfers" ADD CONSTRAINT "employee_branch_transfers_from_branch_id_branches_id_fk" FOREIGN KEY ("from_branch_id") REFERENCES "public"."branches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "employee_branch_transfers" ADD CONSTRAINT "employee_branch_transfers_to_branch_id_branches_id_fk" FOREIGN KEY ("to_branch_id") REFERENCES "public"."branches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "employee_branch_transfers" ADD CONSTRAINT "employee_branch_transfers_actor_id_users_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "bom_recipe_history_menu_item_id_idx" ON "bom_recipe_history" USING btree ("menu_item_id");--> statement-breakpoint
CREATE INDEX "bom_recipe_history_created_at_idx" ON "bom_recipe_history" USING btree ("created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "menu_item_variants_menu_item_label_unique" ON "menu_item_variants" USING btree ("menu_item_id","label");--> statement-breakpoint
CREATE INDEX "menu_item_variants_menu_item_id_idx" ON "menu_item_variants" USING btree ("menu_item_id");--> statement-breakpoint
CREATE INDEX "bank_reconciliations_branch_date_idx" ON "bank_reconciliations" USING btree ("branch_id","statement_date");--> statement-breakpoint
CREATE INDEX "employee_branch_transfers_employee_idx" ON "employee_branch_transfers" USING btree ("employee_id");--> statement-breakpoint
CREATE INDEX "employee_branch_transfers_effective_idx" ON "employee_branch_transfers" USING btree ("from_branch_id","to_branch_id","effective_date");--> statement-breakpoint
CREATE UNIQUE INDEX "payroll_employee_month_branch_unique" ON "payroll_snapshots" USING btree ("employee_id","month","branch_id");