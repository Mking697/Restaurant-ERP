ALTER TABLE "display_number_sequences" DROP CONSTRAINT "display_number_sequences_branch_id_branches_id_fk";
--> statement-breakpoint
ALTER TABLE "stock_counts" ADD COLUMN "count_number" text DEFAULT '' NOT NULL;
--> statement-breakpoint
-- Owner request: simple sequential display numbers everywhere (0001 style).
-- Backfill existing stock counts per branch, ordered by start time.
update "stock_counts"
set "count_number" = sub.new_number
from (
  select "id", lpad((row_number() over (partition by "branch_id" order by "started_at", "id"))::text, 4, '0') as new_number
  from "stock_counts"
) sub
where "stock_counts"."id" = sub."id";
--> statement-breakpoint
insert into "display_number_sequences" ("id", "branch_id", "sequence_type", "last_value")
select "branch_id" || ':COUNT', "branch_id", 'COUNT', count(*)
from "stock_counts"
group by "branch_id"
on conflict ("branch_id", "sequence_type")
do update set "last_value" = greatest(display_number_sequences."last_value", excluded."last_value");
--> statement-breakpoint
-- Backfill existing POS receipts per branch, ordered by creation time.
update "pos_receipts"
set "receipt_number" = sub.new_number
from (
  select "id", 'RCP-' || lpad((row_number() over (partition by "branch_id" order by "created_at", "id"))::text, 4, '0') as new_number
  from "pos_receipts"
) sub
where "pos_receipts"."id" = sub."id";
--> statement-breakpoint
insert into "display_number_sequences" ("id", "branch_id", "sequence_type", "last_value")
select "branch_id" || ':RECEIPT', "branch_id", 'RECEIPT', count(*)
from "pos_receipts"
group by "branch_id"
on conflict ("branch_id", "sequence_type")
do update set "last_value" = greatest(display_number_sequences."last_value", excluded."last_value");
--> statement-breakpoint
-- Backfill existing central-purchase PO numbers with ONE global sequence
-- (poNumber must stay globally unique across every warehouse).
update "central_purchase_orders"
set "po_number" = sub.new_number
from (
  select "id", 'PO-' || lpad((row_number() over (order by "created_at", "id"))::text, 4, '0') as new_number
  from "central_purchase_orders"
) sub
where "central_purchase_orders"."id" = sub."id";
--> statement-breakpoint
insert into "display_number_sequences" ("id", "branch_id", "sequence_type", "last_value")
select 'GLOBAL:PO', 'GLOBAL', 'PO', count(*)
from "central_purchase_orders"
having count(*) > 0
on conflict ("branch_id", "sequence_type")
do update set "last_value" = greatest(display_number_sequences."last_value", excluded."last_value");