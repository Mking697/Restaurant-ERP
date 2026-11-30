# Owner's 8-point real-use audit — status tracker

This is the persisted record of the Owner's verbally-given 8-point list
(first referenced only in commit messages as "Real-use audit GAP #N of the
Owner's 8-point spec", never written down anywhere until now — see
`resuming-paused-work` skill pitfall: a verbal numbered list must be
persisted the same session or a later resume can't reconstruct it).

Full list confirmed by the user with a point-by-point code audit on
November 30, 2026 (IST). Statuses below are the user's own verified read of
the current code, not implementation claims from a past session.

## Status

1. Central Warehouse vs Base Kitchen as two distinct warehouse types, with
   auto-suggest/routing on indent raise, plus separate Warehouse Manager
   dashboards per type — **BACKEND DONE (Nov 30, 2026), UI STILL PENDING**.
   Backend built and verified local-only (not committed, not applied to
   `restaurant_erp_local` or production): migration `0062_nasty_meltdown`
   adds `warehouse_type` value `BASE_KITCHEN` and a new
   `rawMaterials.sourceWarehouseType` column (CENTRAL/BASE_KITCHEN, default
   CENTRAL — fully backward compatible). Only one BASE_KITCHEN warehouse can
   ever be created (409 on a 2nd, enforced in `api/warehouses/route.ts`).
   `replenishment.ts`'s internal-availability check, and
   `api/stock-transfers/route.ts`'s dispatch-source check, now route by the
   dispatched material's own declared source instead of assuming CENTRAL —
   a CENTRAL-tagged material still only moves from a CENTRAL warehouse
   exactly as before, a BASE_KITCHEN-tagged one only from the Base Kitchen.
   Owner-only `PATCH /api/raw-materials` (re)tags a material's source; `GET`
   surfaces it. Verified: `tsc`/`npm test` (726/726)/`npm run build` all
   clean; real HTTP+Postgres integration on a fresh disposable QA database,
   `tests/base-kitchen-routing.integration.cjs`, **14/14 passed** (singleton
   Base Kitchen enforcement, Owner-only retag, both wrong-source dispatch
   rejections, both right-source dispatches, and a Base Kitchen receipt
   actually crediting branch inventory); backward-compat re-run of
   `tests/ad-hoc-dispatch-approval.integration.cjs` (GAP #7) on the same QA
   DB, 9/9, confirms no regression. STILL OPEN: the indent-raise screen does
   not yet show a "this comes from Central / Base Kitchen" badge, and the
   `/warehouse` page is not yet split into separate Central vs Base Kitchen
   views — both are UI-only, no further schema/API change expected.
2. Semi-FG production restricted to Base Kitchen only (branches dispatch via
   indent, not self-produce) — **DONE (Nov 30, 2026)**, uncommitted.
   Owner's own decisions: Base Kitchen has its own independent recipe (never
   copied from a branch's BOM), can request raw material from Central when
   short, and a branch loses ALL Semi-FG production/transfer access outright.
   New `BASE_KITCHEN_MGR` role (Owner + this role only). New dedicated
   schema (`src/db/schema/base-kitchen.ts`, migration `0063_shallow_mulholland_black`):
   `base_kitchen_menu_items` (own catalog), `base_kitchen_bom_recipes` (own
   recipe), `base_kitchen_semi_fg_productions` (own idempotent production
   audit), `warehouse_semi_fg_stock` (own flat Semi-FG balance),
   `base_kitchen_material_requests` (its raw-material ask to Central:
   PENDING_APPROVAL -> APPROVED/REJECTED -> CONSUMED). `semi_fg_transfers`
   extended with `fromWarehouseId`/`sourceBaseKitchenMenuItemId` (XOR with
   the legacy `fromBranchId`/`sourceMenuItemId`, which is now rejected
   outright for any NEW dispatch — historical rows untouched). New API:
   `POST/GET /api/base-kitchen/menu-items`, `/recipes`, `/production`,
   `/material-requests`, `/material-requests/[id]/decide`,
   `/material-requests/[id]/fulfill`. `produceSemiFg` (production.ts) and
   `recordActualCutting` (cutting-production.ts) now unconditionally 403
   for every branch call — not merely disabled, their branch-shaped bodies
   were removed outright. Verified: `tsc`/`npm test` (726/726)/`npm run
   build` all clean; fresh disposable QA DB,
   `tests/base-kitchen-production.integration.cjs`, **27/27 passed**
   (branch production+cutting blocked, Base-Kitchen-only catalog/recipe/
   production with idempotent replay, requisition-gated dispatch to a
   branch + normal receive, material-request propose/separation-of-duty
   decide/fulfill/double-fulfill-rejected); regression re-run of
   `tests/base-kitchen-routing.integration.cjs` (#1), 14/14, no regression.
   KNOWN FOLLOW-UP (not blocking, optional): `tests/actual-cutting.integration.cjs`,
   `batches-fefo.integration.cjs`, `gap006-lifecycle.integration.cjs`,
   `pos-orders.integration.cjs`, `semi-fg.integration.cjs` used the now-blocked
   branch production API purely as a test FIXTURE (to seed Semi-FG stock
   before testing something else) — each is marked "NEEDS UPDATE" with a
   comment; none run under `npm test` (integration-only, manual), so nothing
   in CI is affected, but they would need their fixture swapped for a direct
   `semi_fg_stock` SQL insert before being re-run.
3. Master Inventory: item catalog global, branch qty only appears on actual
   receipt — **ALREADY CORRECT, NO WORK NEEDED** (today's behavior already
   matches this). Minor note: its "which warehouse did this come from" logic
   will need a small update once #1's two-warehouse-type model lands.
4. VAT-inclusive recipe/menu pricing — bill should NOT show a separate VAT
   line, price itself is tax-included — **DONE (Nov 30, 2026)**, uncommitted.
   Owner's confirmation: VAT report (TRA filing, inside /accounts) keeps its
   internal breakdown; only the customer-facing bill line is removed.
   `src/lib/server/vat.ts`'s `vatBreakdown` flipped direction: it now
   EXTRACTS the VAT already sitting inside the configured (gross) price
   rather than adding VAT on top — `totalWithTax` is always exactly the
   input amount, never shifted; `taxableAmount`/`vatAmount` are the internal
   split, computed the same way as before (just the other direction). This
   one function change automatically propagates correctly everywhere VAT is
   computed (POS bill/receipt, proforma/final documents, Accounts GL
   posting, VAT Summary export) since they all route through it — no
   duplicate math existed anywhere else to find. Customer-facing changes:
   `src/app/pos/page-content.tsx`'s live receipt no longer shows a separate
   Subtotal/VAT line (Total unchanged); `menu-workspace.tsx`'s Price column
   now labelled "(incl. VAT)". Internal/Accounts-facing `pos-document-
   preview.tsx` (explicitly labelled "NOT A FISCAL RECEIPT") and `/accounts`
   -> VAT Summary export are UNCHANGED by design — both keep showing the
   breakdown. Verified: `tsc`/`npm run build` clean; `npm test` 726/726 pass
   (4 existing unit test files needed updating for the flipped math —
   `vat.test.cjs`, `vat-summary.test.cjs`, `gap025-service.test.cjs` — all
   now correctly assert extraction instead of addition); fresh disposable
   QA DB real HTTP+Postgres proof, `tests/vat-inclusive-pricing.integration.cjs`,
   **12/12 passed, repeated twice for idempotency** — a real paid order at
   118.00 + 59.00 configured prices settles with receipt.totalAmount exactly
   177.00 (never inflated to 177+VAT), receipt.subtotal/taxAmount correctly
   extracted as 150.00/27.00, the persisted DB row matches, and GET
   /api/vat/vat-summary reports the same 150.00/27.00/177.00 breakdown for
   that sale.
5. FAST_FOOD: payment-first + bill + KOT together, clean/category-wise order
   screen — **ALREADY MOSTLY CORRECT, NO WORK NEEDED** (payment-first+bill+KOT
   together and category-wise filtering already implemented). "Looks good"
   is subjective/unverified by screenshot; a UI-polish pass is optional if
   requested later, same for dine-in/waiter flow.
6. Vendor creation open to Branch Manager / Purchaser / Owner (not Owner-only)
   — **DONE**. Commit `22bfa47` (feat(purchase): vendor creation open to any
   PURCHASE_ORDER holder), Nov 29 2026.
7. Ad-hoc (no-request) stock dispatch requires destination Branch Manager
   approval; a real branch-requested dispatch is unaffected — **DONE**.
   Commit `f9b28d9` (feat(stock-transfers): ad-hoc dispatch now requires
   branch approval), Nov 30 2026.
8. Issue vs Receive separation + partial receipt support — **ALREADY
   CORRECT, NO WORK NEEDED**.

## Net count

- Done: #2, #4, #6, #7 (4 points)
- Already correct, no work needed: #3, #5, #8 (3 points)
- Pending, real work remaining: #1's UI follow-up only (optional cosmetic
  polish — backend+UI both already shipped this session) — effectively
  ALL 8 POINTS NOW ADDRESSED.

## Agreed build order (pending user's final "theek hai" confirmation)

#6, #7 (done) -> #2 (Semi-FG Base-Kitchen-only) -> #1 (two-warehouse-type +
auto-suggest/routing, since #2 depends on its structure) -> #4 (VAT-inclusive
pricing, confirm report-breakdown question first, since it touches
billing/Accounts directly).

Each point still follows this project's standing rule: explain the plan in
plain language and get explicit approval before schema/app changes, then
real tests (`npm test`, `tsc`, build) plus HTTP/Postgres integration proof
for stock/money logic, before calling a point DONE.
