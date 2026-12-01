CREATE TYPE "public"."indent_line_type" AS ENUM('RAW', 'PREPARED');--> statement-breakpoint
ALTER TABLE "indent_lines" ALTER COLUMN "raw_material_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "indent_lines" ADD COLUMN "line_type" "indent_line_type" DEFAULT 'RAW' NOT NULL;--> statement-breakpoint
ALTER TABLE "indent_lines" ADD COLUMN "menu_item_id" text;--> statement-breakpoint
ALTER TABLE "semi_fg_transfers" ADD COLUMN "indent_line_id" text;--> statement-breakpoint
ALTER TABLE "indent_lines" ADD CONSTRAINT "indent_lines_menu_item_id_menu_items_id_fk" FOREIGN KEY ("menu_item_id") REFERENCES "public"."menu_items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "semi_fg_transfers" ADD CONSTRAINT "semi_fg_transfers_indent_line_id_indent_lines_id_fk" FOREIGN KEY ("indent_line_id") REFERENCES "public"."indent_lines"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "indent_lines" ADD CONSTRAINT "indent_lines_type_xor" CHECK (("indent_lines"."line_type" = 'RAW' and "indent_lines"."raw_material_id" is not null and "indent_lines"."menu_item_id" is null) or ("indent_lines"."line_type" = 'PREPARED' and "indent_lines"."menu_item_id" is not null and "indent_lines"."raw_material_id" is null));