-- Owner follow-up: existing KOT/BOT tickets created before the ticket-number
-- fix (src/lib/server/pos-orders.ts) still carry their old
-- "KOT-<timestamp>-<uuid-suffix>" style number. This backfills every
-- existing pos_production_tickets row to the same simple, per-branch,
-- per-ticket-type sequential format ("KOT-0001", "BOT-0001"...), ordered
-- by creation time so earlier tickets keep lower numbers, then seeds
-- display_number_sequences so the next NEW ticket continues exactly where
-- this backfill ends — no collisions, no gaps.
update "pos_production_tickets"
set "ticket_number" = sub.new_number
from (
  select
    "id",
    (case when "station" = 'BAR' then 'BOT' else 'KOT' end)
      || '-' || lpad(
        (row_number() over (
          partition by "branch_id", (case when "station" = 'BAR' then 'BOT' else 'KOT' end)
          order by "created_at", "id"
        ))::text,
        4, '0'
      ) as new_number
  from "pos_production_tickets"
) sub
where "pos_production_tickets"."id" = sub."id";
--> statement-breakpoint
insert into "display_number_sequences" ("id", "branch_id", "sequence_type", "last_value")
select
  "branch_id" || ':' || (case when "station" = 'BAR' then 'BOT' else 'KOT' end),
  "branch_id",
  (case when "station" = 'BAR' then 'BOT' else 'KOT' end),
  count(*)
from "pos_production_tickets"
group by "branch_id", (case when "station" = 'BAR' then 'BOT' else 'KOT' end)
on conflict ("branch_id", "sequence_type")
do update set "last_value" = greatest(display_number_sequences."last_value", excluded."last_value");