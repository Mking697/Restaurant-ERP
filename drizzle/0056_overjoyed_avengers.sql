ALTER TYPE "public"."indent_status" ADD VALUE 'FULFILLED';--> statement-breakpoint
ALTER TABLE "stock_transfers" ADD COLUMN "indent_id" text;--> statement-breakpoint
ALTER TABLE "stock_transfers" ADD COLUMN "indent_line_id" text;--> statement-breakpoint
ALTER TABLE "stock_transfers" ADD CONSTRAINT "stock_transfers_indent_id_indents_id_fk" FOREIGN KEY ("indent_id") REFERENCES "public"."indents"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_transfers" ADD CONSTRAINT "stock_transfers_indent_line_id_indent_lines_id_fk" FOREIGN KEY ("indent_line_id") REFERENCES "public"."indent_lines"("id") ON DELETE no action ON UPDATE no action;