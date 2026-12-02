import type { ModuleKey } from "@/lib/moduleAccess";
export interface GuideModule {
  module: ModuleKey; route: string; icon: string;
  cat: "frontend" | "backend" | "finance" | "admin" | "whatsapp";
  status: "live" | "pending" | "mixed";
  title: string; short: string; what: string; how: string[]; example: string;
  /** Lookup key for GUIDE_EXAMPLES when two modules share the same route (e.g. Accounts tabs) — defaults to `route`. */
  exampleKey?: string;
}
interface BilingualGuideModule extends GuideModule { hinglish: Pick<GuideModule, "title" | "short" | "what" | "how" | "example">; }
// Eighteen bilingual chapters. "live" means database-backed functionality, not a production-deployment claim. Keep standalone guide in sync.
export const GUIDE_MODULES: BilingualGuideModule[] = [
  {
  "module": "POS_KITCHEN",
  "route": "/kitchen",
  "icon": "🍳",
  "cat": "frontend",
  "status": "live",
  "title": "Kitchen / Bar Queue",
  "short": "Colorful ticket cards for the kitchen/bar — Start, Mark ready, Serve, and a Snapshot/history print.",
  "what": "Every order sent from POS/Waiter shows up here as a card with the dish name, quantity, and a colored status pill: Sent to kitchen, Preparing, Ready to serve, Served, or Cancelled. Kitchen staff click Start preparation, then Mark ready; the Cashier/Waiter then clicks Serve once it's delivered to the table. This status is just about the FOOD — it is separate from payment: a Fast Food order can already be paid while its ticket is still cooking. Opening or printing a ticket never changes stock. Snapshot / history / print shows the exact original item/quantity list that was actually sent, even if the menu changed since — plus a full technical history (exact timestamps, who did what) under a collapsed \"Technical details\" section on each card for anyone who needs it, but day-to-day kitchen/bar staff only need the colored pill and the buttons.",
  "how": [
    "Open Kitchen / Bar Queue — you need POS_KITCHEN (or POS_CASHIER, which can also mark items served) access for your branch.",
    "Use the Kitchen/Bar filter at the top to see only your station's tickets. Click Start preparation on a new ticket, then Mark ready once the dish is done.",
    "The Cashier or Waiter clicks Serve once the food has actually reached the table — this step is separate from kitchen prep.",
    "Click Snapshot / history / print on any card to see the exact item list that was sent (even if the menu changed since) and to print a copy for the kitchen.",
    "If you're not sure whether a click actually went through (e.g. the screen froze), use Replay exact request instead of guessing — it safely repeats the same action without creating a duplicate ticket."
  ],
  "example": "Example: Table 5 orders a Chicken Burger. The ticket appears Sent to kitchen; kitchen clicks Start preparation (goes Preparing), then Mark ready. The Waiter sees Ready to serve, delivers it, and clicks Serve. If a drink is added separately, it gets its own Bar ticket. Printing or reopening the ticket never touches stock again.",
  "hinglish": {
    "title": "Kitchen / Bar Queue",
    "short": "Kitchen/bar ke liye colorful ticket cards — Start, Mark ready, Serve, aur Snapshot/history print.",
    "what": "POS/Waiter se bheja gaya har order yahan ek card ki tarah dikhta hai — dish ka naam, quantity, aur ek colored status pill: Sent to kitchen, Preparing, Ready to serve, Served, ya Cancelled. Kitchen staff Start preparation click karte hain, phir Mark ready; Cashier/Waiter table par deliver hone ke baad Serve click karta hai. Ye status sirf KHANE ke baare mein hai — payment se alag hai: Fast Food order paid ho sakta hai jabki uska ticket abhi bhi ban raha ho. Ticket kholna ya print karna kabhi stock nahi badalta. Poori technical history (exact time, kisne kya kiya) har card ke \"Technical details\" (collapsed) section mein milti hai, par roz-marra kitchen/bar staff ko sirf colored pill aur buttons chahiye.",
    "how": [
      "Kitchen / Bar Queue kholo — iske liye apni branch ka POS_KITCHEN (ya POS_CASHIER, jo served bhi mark kar sakta hai) access chahiye.",
      "Upar Kitchen/Bar filter se sirf apne station ke tickets dekho. Naye ticket par Start preparation click karo, dish taiyar hone par Mark ready karo.",
      "Khana table tak pahunchne ke baad Cashier ya Waiter Serve click karta hai — ye step kitchen prep se alag hai.",
      "Kisi bhi card par Snapshot / history / print click karo — exact wahi item list dikhegi jo bheji gayi thi (menu baad mein badla ho tab bhi), aur kitchen ke liye print bhi ho sakta hai.",
      "Agar pakka pata nahi ki click sahi gaya ya nahi (jaise screen atak gayi), to guess mat karo — Replay exact request use karo, isse wahi action safely dobara ho jaata hai, naya duplicate ticket nahi banta."
    ],
    "example": "Example: Table 5 ne Chicken Burger order kiya. Ticket Sent to kitchen dikhta hai; kitchen Start preparation click karta hai (Preparing ho jaata hai), phir Mark ready. Waiter ko Ready to serve dikhta hai, deliver karke Serve click karta hai. Agar alag se drink add ho to uska apna Bar ticket banta hai. Print ya reopen karne se stock dobara nahi katta."
  }
},
  {
  "module": "DASHBOARD_OWNER",
  "route": "/dashboard",
  "icon": "📊",
  "cat": "frontend",
  "status": "live",
  "title": "Owner Dashboard",
  "short": "Real branch KPIs, charts and saved MIS snapshots.",
  "what": "Reads completed POS sales, branch inventory, overdue tasks, saved MIS, actual closing variances, pilferage-flag counts (trailing 30 days) and a cross-module Recent activity feed (last 7 days). Inventory valuation excludes missing vendor rates. Food cost uses current recipes/rates: an estimate, not historical posted COGS. Prime Cost %, unmeasured MIS and cash variance all show a plain — (never N/A or zero). A separate My Performance card shows the logged-in user's own personal task-completion score, not the branch-level MIS. Owner also sees a first-run onboarding checklist until every setup step is real. Compiled food cost is an arithmetic mean of measured branch estimates, not a weighted chain ratio.",
  "how": [
    "Select a permitted branch or the Owner compiled view.",
    "Review Sales — Today, Inventory Value, Avg. Food Cost %, Overdue Tasks, MIS Score / Top MIS Branch and branch detail.",
    "Inspect missing-rate notes, saved MIS coverage, 14-day revenue trend and month-to-date channel mix; check Pilferage watch (trailing 30-day night-variance flags) and Recent activity (last 7 days, every row traces to a real module record). Viewing writes nothing."
  ],
  "example": "Example: a material without a vendor rate is excluded from value with a missing-rate warning. No saved MIS snapshot means —, not an invented score. Prime Cost % also shows — with a tooltip reason, never N/A.",
  "hinglish": {
    "title": "Owner Dashboard",
    "short": "Real branch KPIs, charts aur saved MIS snapshots.",
    "what": "Completed POS sales, branch inventory, overdue tasks, saved MIS, actual closing variance, pilferage-flag counts (trailing 30 days) aur cross-module Recent activity feed (last 7 days) padhta hai. Missing vendor rate wale material value se exclude hain. Food cost current recipes/rates ka estimate hai, historical posted COGS nahi. Prime Cost %, unmeasured MIS aur cash variance sab par plain — dikhta hai (kabhi N/A ya zero nahi). Ek alag My Performance card logged-in user ka apna personal task-completion score dikhata hai, branch-level MIS nahi. Owner ko first-run onboarding checklist bhi dikhta hai jab tak saare setup steps real na ho jaayen. Compiled food cost measured branch estimates ka arithmetic mean hai, weighted chain ratio nahi.",
    "how": [
      "Permitted branch ya Owner compiled view chuno.",
      "Sales — Today, Inventory Value, Avg. Food Cost %, Overdue Tasks, MIS Score / Top MIS Branch aur branch detail dekho.",
      "Missing-rate notes, saved MIS coverage, 14-day revenue trend aur month-to-date channel mix dekho; Pilferage watch (trailing 30-din night-variance flags) aur Recent activity (last 7 days, har row kisi real module record se trace hoti hai) check karo. Viewing se write nahi hota."
    ],
    "example": "Example: vendor rate na ho to material value se exclude aur warning aati hai. Saved MIS snapshot na ho to — dikhega, invented score nahi. Prime Cost % par bhi — dikhta hai tooltip reason ke saath, kabhi N/A nahi."
  }
},
  {
  "module": "REPORTS",
  "route": "/reports",
  "icon": "📑",
  "cat": "frontend",
  "status": "live",
  "title": "Reports",
  "short": "Seven database-backed reports, each gated by its own module grant, with scoped rows and CSV exports.",
  "what": "Seven database-backed reports, each gated by its own underlying module grant (not REPORTS alone): Sales Trend and Food Cost need REPORTS; MIS Scorecard needs MIS_PERFORMANCE; Inventory Variance and End-of-Day Stock & Reorder need INVENTORY; Aggregator Reconciliation needs AGGREGATOR_RECON. Sales Trend reads POS sales; MIS reads saved branch snapshots; Food Cost estimates sold-item recipe cost at current vendor rates (not historical posted COGS) and also shows a separate Actual (Posted) COGS/food-cost% column captured at sale time — shown only when every completed order in the period priced completely, otherwise withheld (null), never understated or zero. Inventory Variance reads recorded counts, Cash Reconciliation actual shift closings, Aggregator Reconciliation saved settlement orders, and End-of-Day Stock & Reorder a generated/regenerated RAW+Prepared snapshot per branch/date that can be submitted to HO. Missing recipes/rates are disclosed; incomplete cost totals stay unavailable. Reports estimates do not connect Accounts P&L revenue/COGS; prime cost is unavailable.",
  "how": [
    "Open a report card — four cards (Inventory Variance, End-of-Day Stock & Reorder, MIS Scorecard, Aggregator Reconciliation) need their own specific module grant, not just REPORTS. Select a permitted branch.",
    "Set Days, Month (EAT), or From/To as offered; review rows, coverage and exclusion reasons.",
    "On Food Cost, compare EstimatedFoodCostPercent (current rates) against ActualPostedFoodCostPercent — blank with a reason if even one completed order that period wasn't fully costed at sale time, never 0%.",
    "Export CSV downloads displayed real rows; Food Cost also offers branch-summary export; End-of-Day Stock & Reorder can be Generated/Regenerated and Submitted to HO."
  ],
  "example": "Example: Food Cost shows sold quantities and current BOM cost where available, plus a separate Actual (Posted) COGS column captured at sale time; missing recipe/rate reasons prevent silently understated branch cost. A user with only REPORTS (no INVENTORY/MIS_PERFORMANCE/AGGREGATOR_RECON) sees 'Requires X access' on the other four report cards.",
  "hinglish": {
    "title": "Reports",
    "short": "Saat DB-backed reports, har ek apna module grant maangta hai, scoped rows aur CSV exports.",
    "what": "Saat DB-backed reports hain, har ek apna module grant maangta hai (sirf REPORTS kaafi nahi): Sales Trend aur Food Cost ko REPORTS; MIS Scorecard ko MIS_PERFORMANCE; Inventory Variance aur End-of-Day Stock & Reorder ko INVENTORY; Aggregator Reconciliation ko AGGREGATOR_RECON chahiye. Sales Trend real POS sales, MIS saved branch snapshots padhta hai. Food Cost sold items ka current recipe/vendor-rate estimate dikhata hai (historical posted COGS nahi) aur ek alag Actual (Posted) COGS/food-cost% column bhi dikhata hai jo sale time par capture hua tha — sirf tab dikhta hai jab period ke har completed order ki costing poori ho, warna withheld (null), kabhi understate ya zero nahi. Inventory Variance recorded counts, Cash Reconciliation actual shift closings, Aggregator Reconciliation saved settlement orders, aur End-of-Day Stock & Reorder har branch/date ka generate/regenerate hone wala RAW+Prepared snapshot padhta hai jo HO ko submit ho sakta hai. Missing recipe/rate disclose hain; incomplete cost total unavailable hai. Reports estimate se Accounts P&L revenue/COGS connect nahi hote; prime cost unavailable hai.",
    "how": [
      "Report card kholo — 4 cards (Inventory Variance, End-of-Day Stock & Reorder, MIS Scorecard, Aggregator Reconciliation) ko apna specific module grant chahiye, sirf REPORTS kaafi nahi. Permitted branch chuno.",
      "Diye gaye Days, Month (EAT), ya From/To set karo; rows, coverage aur exclusion reason padho.",
      "Food Cost mein EstimatedFoodCostPercent (current rates) ko ActualPostedFoodCostPercent se compare karo — agar us period ka ek bhi completed order fully cost nahi hua tha sale time par, blank with reason dikhega, 0% kabhi nahi.",
      "Export CSV displayed real rows deta hai; Food Cost ka branch-summary export bhi hai; End-of-Day Stock & Reorder ko Generate/Regenerate aur Submit to HO kiya ja sakta hai."
    ],
    "example": "Example: Food Cost sold qty aur current BOM estimate dikhata hai, ek alag Actual (Posted) COGS column sale time ki capture ke saath; missing recipe/rate reason aata hai, cost silently kam nahi hoti. Jis user ke paas sirf REPORTS ho (INVENTORY/MIS_PERFORMANCE/AGGREGATOR_RECON nahi), use baaki 4 report cards par 'Requires X access' dikhega."
  }
},
  {
  "module": "MIS_PERFORMANCE",
  "route": "/performance",
  "icon": "🏆",
  "cat": "frontend",
  "status": "live",
  "title": "MIS Leaderboard",
  "short": "Saved branch-level MIS rankings and measured-component coverage.",
  "what": "Manual Compute MIS uses real recurring tasks, one-time delegation, night variance and closed shifts with base weights 40/30/20/10. Missing components are excluded; remaining weights re-normalize to 100%. Components used preserves snapshot coverage. Branches without measurable data are skipped. These persisted branch/period snapshots are not employee scores, payroll results or cron updates.",
  "how": [
    "Set Period start and Period end for a window of at most 31 days.",
    "Owner or CENTRAL_STORE_MGR clicks Compute MIS to save/recompute; other permitted readers view saved scores.",
    "Compare branch On Time, Delay, Not Done and Components used before ranking; Export CSV exports visible scores."
  ],
  "example": "Example: only recurring/delegation data exists: weights become 40/70 and 30/70. Missing variance/cashier is not scored zero.",
  "hinglish": {
    "title": "MIS Leaderboard",
    "short": "Saved branch-level MIS rank aur measured-component coverage.",
    "what": "Manual Compute MIS real recurring tasks, one-time delegation, night variance aur closed shifts par 40/30/20/10 base weights lagata hai. Missing components exclude karke baaki weights 100% par re-normalize hote hain. Components used snapshot coverage rakhta hai. Data na ho to branch skip; saved branch/period snapshots employee scores, payroll ya cron updates nahi hain.",
    "how": [
      "Period start aur Period end mein maximum 31-day window chuno.",
      "Owner ya CENTRAL_STORE_MGR Compute MIS se save/recompute kare; doosre permitted readers saved scores dekhein.",
      "Rank se pehle branch On Time, Delay, Not Done aur Components used dekho; Export CSV visible scores deta hai."
    ],
    "example": "Example: sirf recurring/delegation data ho to weights 40/70 aur 30/70 hain. Missing variance/cashier ko zero nahi milta."
  }
},
  {
  "module": "TASKS_DELEGATION",
  "route": "/tasks",
  "icon": "✅",
  "cat": "frontend",
  "status": "live",
  "title": "Tasks & Checklists",
  "short": "Persisted recurring definitions, one-time delegation and completion.",
  "what": "Definitions and delegated completion save to PostgreSQL. Select an existing same-branch doer from the branch-scoped dropdown; task grants do not grant user administration or reveal private user fields. Pause/Resume changes definitions, not generated occurrences. Marking a ONE_TIME delegated task Done now REQUIRES a real camera photo (capture=\"environment\"): the browser blocks submission without one, the server validates the real file signature (PNG/JPEG/WebP, max 8 MB, rejects corrupt/animated files) and stores the original bytes on this app's own private VPS disk storage — this is a true file upload, not a text reference. Location is captured best-effort for a real Haversine-distance geofence check against the branch's configured coordinates; denied/unavailable GPS or an unconfigured branch never blocks completion and is recorded as \"not available,\" never a fabricated pass/fail. A real authenticated cron endpoint (POST/GET /api/cron/tasks, bearer-secret only, never session/cookie) generates each recurring definition's due occurrence, escalates anything over 30 minutes overdue to OVERDUE, AND sends real WhatsApp messages: a due-task reminder to the assigned doer, and an escalation notice to branch managers/Owner — both gated by a settings toggle and sent only to Active users with a phone on file; it is bounded/idempotent. Evidence for older completions may still show a plain text/URL reference (pre-upload legacy rows), kept read-only.",
  "how": [
    "Practice only in a QA branch: New Recurring / Checklist saves title, a doer selected from the dropdown, frequency, anchor assign date and shift time.",
    "Delegate Task saves a one-time task with a same-branch doer selected by name, priority and due time.",
    "Mark Done on a ONE_TIME delegated task stays disabled until you attach a real camera photo — the server re-validates the file signature and stores the original bytes privately. Location is captured best-effort for a geofence check; a denied/unavailable location never blocks completion.",
    "A real authenticated cron endpoint (bearer-secret only) generates each recurring occurrence and flips anything overdue to OVERDUE — nothing in this UI does either directly. The same cron run also sends real WhatsApp due-reminder and escalation messages, gated by a settings toggle, only to Active users with a phone on file."
  ],
  "example": "Example: delegate Clean fridge to an existing QA doer selected by name. Mark Done requires attaching a real photo — the button stays disabled without one; a denied location is recorded as unavailable but never blocks completion. DONE persists after reload with the uploaded photo viewable via View evidence. A DAILY recurring definition's cron-generated occurrence appears on this page once the cron endpoint runs, flips to OVERDUE 30+ minutes past due if still pending, and (if the setting is on) sends the doer a real WhatsApp reminder.",
  "hinglish": {
    "title": "Tasks & Checklists",
    "short": "Recurring definitions, one-time delegation aur completion persist hote hain.",
    "what": "Definitions aur delegated completion PostgreSQL mein save hain. Branch-scoped dropdown se existing same-branch doer chuno; task grants se user administration ya private user fields nahi milte. Pause/Resume definitions badalta hai, generated occurrences nahi. Ab ONE_TIME delegated task ko Done mark karne ke liye REAL camera photo ZAROORI hai (capture=\"environment\"): browser photo ke bina submit nahi hone deta, server real file signature check karta hai (PNG/JPEG/WebP, max 8MB, corrupt/animated files reject), aur original bytes app ke apne private VPS disk storage par save hote hain — yeh asli file upload hai, text reference nahi. Location best-effort capture hoti hai real Haversine-distance geofence check ke liye branch ki configured coordinates se; GPS deny/unavailable ho ya branch unconfigured ho to completion kabhi block nahi hota, status \"not available\" record hota hai, fabricated pass/fail kabhi nahi. Real authenticated cron endpoint (POST/GET /api/cron/tasks, sirf bearer-secret, session/cookie nahi) har recurring definition ka due occurrence banata hai, 30+ minute overdue ko OVERDUE karta hai, AUR real WhatsApp messages bhejta hai: assigned doer ko due-task reminder, aur branch managers/Owner ko escalation notice — dono settings toggle se gated hain aur sirf Active, phone-wale users ko jaate hain; yeh bounded/idempotent hai. Purane completions mein kabhi plain text/URL reference bhi dikh sakta hai (legacy rows, upload se pehle ke), read-only rakha gaya hai.",
    "how": [
      "Sirf QA branch mein New Recurring / Checklist se title, dropdown se doer, frequency, anchor assign date aur shift time save karo.",
      "Delegate Task mein dropdown se same-branch doer, priority aur due time se one-time task save karo.",
      "ONE_TIME delegated task ka Mark Done tab tak disabled rahega jab tak real camera photo attach na ho — server file signature re-validate karke bytes privately store karta hai. Location best-effort capture hoti hai geofence check ke liye; deny/unavailable location completion kabhi block nahi karti.",
      "Real authenticated cron endpoint (sirf bearer-secret) har recurring occurrence banata hai aur overdue ko OVERDUE kar deta hai — yeh UI khud kabhi nahi karti. Wahi cron run real WhatsApp due-reminder aur escalation messages bhi bhejta hai, settings toggle se gated, sirf Active aur phone-wale users ko."
    ],
    "example": "Example: dropdown se existing QA doer chun kar Clean fridge do. Mark Done ke liye real photo attach karna zaroori hai — bina photo button disabled rahega; deny ki hui location unavailable record hoti hai par completion block nahi karti. DONE reload ke baad bhi rehta hai aur uploaded photo View evidence se dikhti hai. Ek DAILY recurring definition ka cron-generated occurrence is page par cron endpoint chalne ke baad dikhta hai, 30+ minute overdue ho to OVERDUE ho jata hai, aur (setting on ho to) doer ko real WhatsApp reminder jaata hai."
  }
},
  {
    "module": "INVENTORY",
    "route": "/inventory",
    "icon": "📦",
    "cat": "backend",
    "status": "live",
    "title": "Inventory",
    "short": "Real branch stock, units, minimum/maximum levels and alerts.",
    "what": "Stock records are saved in PostgreSQL. Material names share a common catalog, but quantities and alert levels belong to individual branches. Owner can view all branches; permitted branch staff operate within their own branch. Add Item also captures a real opening batch — a supplier batch reference and expiry date (or, Owner-only, a non-expiring flag with required evidence) — which is correctly parsed and credited to a real stock-batch row; it is never silently discarded. The page separately shows an Expiry batches panel and a per-material Next Expiry column. This screen does not create purchase indents.",
    "how": [
      "Choose a permitted branch and review stock.",
      "Add Item: enter name, branch, unit, opening quantity, minimum/maximum levels, and an opening batch reference + expiry date (or, Owner-only, mark it non-expiring with evidence).",
      "An existing catalog name reuses its material/unit. Below minimum shows Low stock; above a positive maximum shows Overstock. Expiry batches and Next Expiry are shown below the main table.",
      "This screen does not create purchase indents."
    ],
    "example": "Illustration: Chicken at 9 kg against a 20 kg minimum shows Low stock for that branch. Adding stock does not change another branch’s record.",
    "hinglish": {
      "title": "Inventory",
      "short": "Real branch stock, units, min/max levels aur alerts.",
      "what": "Stock PostgreSQL mein save hota hai. Material catalog common hai, par quantity aur alert levels har branch ke alag hain. Owner sab branches dekh sakta hai; permitted branch staff sirf apni branch mein kaam karte hain. Add Item ek real opening batch bhi leta hai — supplier batch reference aur expiry date (ya, Owner-only, non-expiring flag required evidence ke saath) — jo sahi se parse hokar real stock-batch row mein credit hota hai; silently discard nahi hota. Page par alag se Expiry batches panel aur har material ka Next Expiry column dikhta hai. Is screen se purchase indent nahi banti.",
      "how": [
        "Permitted branch chuno aur stock dekho.",
        "Add Item mein naam, branch, unit, opening qty, min/max aur ek opening batch reference + expiry date bharo (ya, Owner-only, non-expiring mark karo evidence ke saath).",
        "Existing catalog naam par wahi material/unit use hoti hai. Minimum se kam par Low stock; positive maximum se zyada par Overstock aata hai. Expiry batches aur Next Expiry neeche main table ke baad dikhte hain.",
        "Is screen se purchase indent nahi banti."
      ],
      "example": "Example: Chicken 9 kg aur minimum 20 kg ho to us branch mein Low stock dikhta hai. Doosri branch ka stock nahi badalta."
    }
  },
  {
  "module": "PURCHASE_ORDER",
  "route": "/purchase",
  "icon": "🛒",
  "cat": "backend",
  "status": "live",
  "title": "Purchase & GRN",
  "short": "Raise/approve branch Indents only — real vendor PO/GRN/quality/payment now live under Warehouse & Transfers.",
  "what": "This screen only raises an Indent — a branch's 'I need this material' demand — and tracks its approval/fulfillment. Branch-level vendor Purchase Orders, GRN, Quality Check, vendor returns, vendor invoices and 3-way match are RETIRED (410 Gone); their historical rows were deleted. All real vendor purchasing now happens via Central Warehouse / Base Kitchen Purchase, under Warehouse & Transfers (see that chapter). Raise Indent creates a DRAFT; Submit for Approval moves it to PENDING_APPROVAL; Owner (or a real rolling-average spike/value-threshold check that routes it to Owner) approves/rejects — a routed-to-owner indent also sends a best-effort WhatsApp ping to the Owner and any branch user holding PURCHASE_INDENT. An APPROVED indent is then fulfilled by Central Warehouse or Base Kitchen dispatching a real stock transfer against it — this page only shows read-only fulfillment progress (lines received / in transit / short) once APPROVED; it never creates a PO, bill, GRN or vendor claim itself.",
  "how": [
    "Raise Indent: pick branch, add 1-50 lines (each a raw material OR a Semi-FG/PREPARED item), submit. Submit for Approval moves DRAFT→PENDING_APPROVAL. Owner Approves/Rejects (a real rolling-average spike or Owner-set value threshold can force PENDING_APPROVAL even for a routine request).",
    "Once APPROVED, click the fulfillment row to expand per-line progress (qty received / in transit / short) — this is read-only; dispatching happens from Warehouse & Transfers (Central or Base Kitchen), which is where real vendor purchasing, GRN, quality and payment now live."
  ],
  "example": "Example: a branch raises an Indent for 20 kg Rice. It spikes 40% over the 30-day rolling average, so it needs Owner approval even though the branch manager already approved other lines. Once Owner approves, Central Warehouse dispatches 20 kg against it from Warehouse & Transfers — this page shows '20/20 kg received' once that dispatch is received at the branch. No vendor, PO, bill or GRN is ever created from this page.",
  "hinglish": {
    "title": "Purchase & GRN",
    "short": "Saved GRN quality, ek baar stock aur expected vendor refund/credit claims.",
    "what": "Yeh screen sirf Indent raise karti hai — branch ki 'mujhe yeh material chahiye' demand — aur uski approval/fulfillment track karti hai. Branch-level vendor Purchase Order, GRN, Quality Check, vendor returns, vendor invoice aur 3-way match RETIRED (410 Gone) hain; unke purane rows delete ho gaye. Ab saari real vendor purchasing Central Warehouse / Base Kitchen Purchase se hoti hai, Warehouse & Transfers ke andar (wahi chapter dekhein). Raise Indent se DRAFT banta hai; Submit for Approval se PENDING_APPROVAL; Owner (ya real rolling-average spike/value-threshold check Owner ko route karta hai) approve/reject karta hai — owner ko route hone wali indent par Owner aur PURCHASE_INDENT wale branch user ko best-effort WhatsApp ping bhi jaata hai. APPROVED indent ke against Central Warehouse ya Base Kitchen real stock transfer dispatch karta hai — yeh page sirf read-only fulfillment progress dikhati hai (lines received/in transit/short), PO/bill/GRN/vendor claim khud nahi banati.",
    "how": [
      "Raise Indent mein branch chuno, 1-50 lines add karo (har ek raw material YA Semi-FG/PREPARED item), submit karo. Submit for Approval se DRAFT→PENDING_APPROVAL. Owner Approve/Reject karta hai (real rolling-average spike ya Owner-set value threshold routine request ko bhi PENDING_APPROVAL kar sakta hai).",
      "APPROVED hone ke baad, fulfillment row click karke per-line progress dekho (qty received/in transit/short) — yeh read-only hai; dispatch Warehouse & Transfers (Central ya Base Kitchen) se hota hai, jahan ab real vendor purchasing, GRN, quality aur payment hoti hai."
    ],
    "example": "Example: branch 20 kg Rice ka Indent raise karti hai. Yeh 30-din rolling average se 40% zyada hai, isliye Owner approval chahiye, branch manager ke approve karne ke bawajood. Owner approve karte hi Central Warehouse Warehouse & Transfers se uske against 20 kg dispatch karta hai — yeh page '20/20 kg received' dikhati hai jab branch receive kare. Is page se kabhi vendor, PO, bill ya GRN nahi banta.",
  }
},
  {
    "module": "POS_CASHIER",
    "route": "/pos",
    "icon": "💳",
    "cat": "frontend",
    "status": "live",
    "title": "POS / Cashier",
    "short": "Real billing: BOM-driven KOT + VAT invoice + 2 counters + multi-currency + WhatsApp Thank You.",
    "what": "Confirming an order checks and atomically deducts its direct raw-material stock plus any already-PRODUCED Semi-FG stock (never a Semi-FG's own embedded raw ingredients) in real branch inventory — insufficient stock, or a Semi-FG that hasn't been produced yet, rejects the whole order, never a partial sale. Owner-approved GAP-023 flow: FAST_FOOD and non-dine-in orders are payment-first; CONVENTIONAL dine-in dispatches separate Kitchen KOT / Bar BOT (item + qty, no price) and remains OPEN until Settle order creates the receipt. Add items dispatches only new lines and posts their stock/cost once; settlement never deducts stock or reprices captured cost again. New collection belongs to the settling shift and Tanzania settlement day; overnight OPEN orders remain listed. GAP-023/024 are production-released. GAP-025 internal-document flow (production release is verified separately): POS_CASHIER can issue an immutable PROFORMA from a persisted DRAFT or unpaid ACTIVE/OPEN order; existing full payment automatically creates one FINAL linked to its receipt and applicable proforma. PF-/INV- branch-labelled EAT-year numbers use a permanent sequence and are never reused. INTERNAL SALES DOCUMENT — NOT A FISCAL RECEIPT. Seller TIN/VRN are null/unverified; no TRA/EFD compliance claim. Issue/read/reprint adds no payment, stock, COGS, tickets or revenue. Stored line/seller/tax/FX snapshots survive master changes; uncaptured legacy names/codes remain unavailable rather than invented. Unknown outcomes require the exact original replay and keep all mutations locked. Each branch supports 2 billing counters. An optional foreign payment currency locks its exchange rate at sale time (VAT invoice total stays in the base currency). Existing Thank You sending is limited to newly paid payment-first orders; conventional settlement adds no provider send. Operational confidentiality only: only Owner can set or restore Owner-only visibility, with a 3-500 character reason and audit history. All non-Owner operational users, including an accountant with official-report access, see filtered orders and visible totals only. Owner sees actual, visible and private totals for the selected scope. Visibility never cancels a sale, reverses stock or removes official records: authorized OFFICIAL_SALES_REPORTS exports remain actual. Existing printouts/downloads cannot be revoked; Dashboard/Reports now use database-backed permission-scoped data, not mock demos; official exports remain separate actual-record disclosure. At settlement (or at Confirm Order for a payment-first sale) the Cashier may apply a discount — a percentage or a fixed amount, always with a mandatory 1-200 character reason — scaled pre-tax so subtotal/tax/total stay internally consistent; a discount over 15% raises a HIGH_DISCOUNT alert. A dine-in bill can also be split into 2-6 payment portions (each its own tender type and amount), only at Settle order, local currency only, and only when the portions sum to exactly the bill total. Any order that captures a real customer phone number auto-registers the customer and earns Rewards points on that exact settled amount — on both a payment-first sale and a conventional settlement, not only via Waiter. A separate Offer Alert action sends a WhatsApp promotional message to every distinct customer WhatsApp number captured on a past order in the current scope — this is a marketing broadcast, distinct from and in addition to the automatic post-sale Thank You message.",
    "how": [
      "In a QA test branch/account with POS_CASHIER, first Start Shift if shifts are configured but no run is open. Review and Accept Handover if PENDING: sales are blocked until acceptance. Unconfigured branches retain legacy POS but cannot real-close until shifts are configured. New Order writes real orders and stock; choose channel, counter (1 or 2), items and tender.",
      "For a Conventional dine-in table, Confirm Order posts direct raw + produced Semi-FG stock/cost and displays KOT/BOT without a paid receipt. Use Add items for extra dispatches, then Settle order for payment and receipt with no repeat stock deduction. Fast Food remains payment-first. A shortage or expired required raw lot rejects the whole dispatch.",
      "In Proforma / Final document history, select the saved source and revision, then Issue proforma once. View / print document reauthorizes the immutable financial snapshot and uses invoice-only browser printing, separate from no-price KOT/BOT. Saved effective VAT is authoritative for captured lines; a legacy receipt is not a verified internal document. No physical-printer/device delivery or new tax rule is implied.",
      "Pick a non-base-currency payment currency (configured via the Owner-only Currency Rates panel) to also show the payable amount in that currency alongside the invoice total.",
      "Tables & Service (Conventional dine-in) shows every draft and open order as a card — table number or channel, status and a Ready for billing badge when a Waiter has flagged it — instead of a plain list; click a card's buttons to view history, add items or settle.",
      "Settling a bill never blocks on the kitchen — but if any of that table's kitchen/bar tickets are still Sent/Preparing/Ready (not yet Served or Cancelled) when you settle, you get a clear warning so you know the bill and the kitchen status disagree; settling anyway is allowed (e.g. a guest pays before dessert arrives).",
      "A pickup/call-out number (T-1, T-2, ...) is issued for every counter-service order — Takeaway, or Fast Food's Dine-in channel — so the counter can call it out when ready; a Conventional dine-in table never gets one since its table number already identifies it.",
      "Settle order (or Confirm Order for a payment-first sale) offers an optional Discount (percent or amount, with a required reason) and, at Settle order only, an optional 2-6 portion Bill-Split that must sum exactly to the total. Offer Alert (separate from Thank You) sends a WhatsApp promo to every distinct customer number captured on a past order in scope — review Target customers before sending."
    ],
    "example": "Example: 2 plates of Butter Chicken on Counter 2, paid in USD. Receipt shows TSh354.00 (invoice total, incl. 18% VAT on a TSh300.00 subtotal) and Payable in USD: $4.30 (rate locked at the configured FX rate). Real direct raw material (chicken) + already-produced Semi-FG gravy stock both deduct from that branch's inventory — the gravy's own raw ingredients were already consumed when it was produced, not again at sale.",
    "hinglish": {
      "title": "POS / Cashier",
      "short": "Real billing: BOM-driven KOT + VAT invoice + 2 counters + multi-currency + WhatsApp Thank You.",
      "what": "Order confirm karte hi uska direct raw-material stock aur jo bhi Semi-FG pehle se PRODUCE ho chuka hai uska stock check+deduct hota hai (Semi-FG ke apne embedded raw ingredients kabhi dobara nahi) — stock kam ho, ya koi Semi-FG abhi produce nahi hua, to poora order reject hota hai, kabhi partial sale nahi. Owner-approved GAP-023 flow: FAST_FOOD aur non-dine-in mein payment pehle; CONVENTIONAL dine-in mein Kitchen KOT / Bar BOT (item+qty, price nahi) pehle aur bill OPEN rehta hai. Add items sirf naye items ka stock/cost ek baar post karta hai. Settle order payment aur receipt banata hai; stock dobara nahi kat-ta aur captured cost dobara calculate nahi hoti. Collection settling shift aur Tanzania settlement day mein count hoti hai; overnight OPEN orders list mein rehte hain. GAP-023/024 production par released hain. GAP-025 internal-document flow (production release alag se verify hoti hai): POS_CASHIER saved DRAFT ya unpaid ACTIVE/OPEN order se immutable PROFORMA issue karta hai; existing full payment par ek FINAL receipt aur applicable proforma se link hota hai. PF-/INV- branch/EAT-year number permanent sequence se milta hai aur dobara use nahi hota. INTERNAL SALES DOCUMENT — NOT A FISCAL RECEIPT. Seller TIN/VRN null/unverified hain; TRA/EFD compliance ka claim nahi. Issue/read/reprint se payment, stock, COGS, ticket ya revenue dobara post nahi hota. Saved line/seller/tax/FX snapshot master change ke baad bhi wahi rehta hai; uncaptured legacy name/code invent nahi hote. Unknown response par exact original request replay karo; baaki writes locked rehti hain. Har branch mein 2 billing counters hain. Optional foreign payment currency sale time par apna FX rate lock kar leti hai (VAT invoice total base currency mein rehta hai). Existing Thank You send sirf naye paid payment-first orders par hai; conventional settlement se koi naya provider send nahi hota. Yeh sirf operational confidentiality hai: sirf Owner, 3-500 character reason aur audit history ke saath, Owner-only visibility set ya restore kar sakta hai. Har non-Owner, official-report access wala accountant bhi, operational POS mein filtered orders aur visible totals hi dekhega. Owner selected scope ke actual, visible aur private totals dekhta hai. Visibility se sale cancel, stock reverse ya official records remove nahi hote: authorized OFFICIAL_SALES_REPORTS exports actual rehte hain. Existing printouts/downloads revoke nahi hote; Dashboard/Reports ab DB-backed permission-scoped data hain, mock demo nahi; official exports alag actual-record disclosure hain. Settle order ke time (ya payment-first sale mein Confirm Order ke time) Cashier discount laga sakta hai — percentage ya fixed amount, hamesha 1-200 character ka mandatory reason ke saath — pre-tax scale hota hai taaki subtotal/tax/total consistent rahe; 15% se zyada discount par HIGH_DISCOUNT alert aata hai. Dine-in bill 2-6 payment portions mein split bhi ho sakta hai (har portion apna tender type/amount), sirf Settle order par, sirf local currency mein, aur sirf tab jab portions ka sum exactly bill total ke barabar ho. Jis bhi order mein real customer phone capture hota hai, wahan customer auto-register hota hai aur settled amount par Rewards points milte hain — payment-first sale aur conventional settlement dono mein, sirf Waiter se nahi. Ek alag Offer Alert action current scope ke har distinct customer WhatsApp number ko (jo kisi past order mein capture hua ho) promotional WhatsApp message bhejta hai — yeh marketing broadcast hai, automatic post-sale Thank You message se alag aur uske upar hai.",
      "how": [
        "POS_CASHIER wale QA test branch/account mein configured shifts par run open na ho to Start Shift karo. PENDING handover check karke Accept Handover karo: acceptance tak sale blocked hai. Unconfigured branch ka legacy POS chalta hai par config ke bina real-close nahi. New Order real orders/stock likhta hai; channel, counter (1 ya 2), items aur tender chuno.",
        "Conventional dine-in table par Confirm Order direct raw + produced Semi-FG stock/cost post karke KOT/BOT dikhata hai, paid receipt nahi. Extra dispatch ke liye Add items, phir payment/receipt ke liye Settle order; stock dobara nahi katega. Fast Food mein payment pehle rahega. Required raw stock kam ya expired ho to poora dispatch reject hota hai.",
        "Proforma / Final document history mein saved source/revision chuno aur Issue proforma ek baar karo. View / print document saved financial snapshot ko dobara authorize karke invoice-only browser print kholta hai; no-price KOT/BOT alag hain. Captured line ka saved effective VAT authoritative hai; legacy receipt verified internal document nahi hai. Physical-printer delivery ya naya tax rule imply nahi hota.",
        "Non-base-currency payment currency chuno (Owner-only Currency Rates panel se configured) to invoice total ke saath us currency mein payable amount bhi dikhta hai.",
        "Tables & Service (Conventional dine-in) har draft aur open order ko ek card ki tarah dikhata hai — table number ya channel, status aur Waiter ne flag kiya ho to Ready for billing badge — plain list ki jagah; card ke buttons se history dekho, items add karo ya settle karo.",
        "Bill settle karne mein kitchen kabhi block nahi karta — lekin agar settle karte waqt table ke kitchen/bar tickets abhi Sent/Preparing/Ready hain (Served ya Cancelled nahi), to clear warning milta hai taaki pata chale bill aur kitchen status match nahi karte; settle karna phir bhi allowed hai (jaise guest dessert se pehle pay kar de).",
        "Har counter-service order — Takeaway, ya Fast Food ka Dine-in channel — ke liye pickup/call-out number (T-1, T-2, ...) milta hai taaki ready hone par counter se call out ho sake; Conventional dine-in table ko nahi milta kyunki uska table number hi usse identify karta hai.",
        "Settle order (ya payment-first sale mein Confirm Order) optional Discount deta hai (percent ya amount, reason required) aur sirf Settle order par optional 2-6 portion Bill-Split, jo exactly total tak sum ho. Offer Alert (Thank You se alag) scope ke har distinct customer number ko (jo past order mein capture hua ho) WhatsApp promo bhejta hai — bhejne se pehle Target customers dekh lo."
      ],
      "example": "Example: 2 plate Butter Chicken Counter 2 par, USD mein payment. Receipt TSh354.00 (invoice total, TSh300.00 subtotal par 18% VAT samet) aur Payable in USD: $4.30 (configured FX rate lock) dikhati hai. Real direct raw material (chicken) + pehle se produced Semi-FG gravy dono stock us branch ki inventory se minus hote hain — gravy ka apna raw ingredient production ke time hi consume ho chuka tha, sale par dobara nahi."
    }
  },
  {
    "module": "POS_WAITER",
    "route": "/waiter",
    "icon": "🧑‍🍳",
    "cat": "frontend",
    "status": "live",
    "title": "Waiter — Take Order",
    "short": "Table-side ordering for Conventional (dine-in/bar) branches: assign table, order, serve, send for billing.",
    "what": "This screen is only for Conventional (dine-in + bar) branches — a Fast Food (counter service) branch shows a notice instead, since orders there are taken directly at POS/Cashier. A Waiter picks or opens a table, adds menu items as touch tiles, and sends the order straight to the kitchen/bar — this never takes payment. The live Table status board below shows every open table's ticket status (Sent to kitchen/Preparing/Ready to serve/Served) with a Mark served action, and a Send for Billing button that just raises a flag for the Cashier — it does not create a bill or collect money itself. Closing the table, collecting payment, applying a discount and cancelling an order remain Cashier-only, even for a Waiter account. Customer name and mobile number are optional when opening a new table — if a real mobile number is captured, the customer is automatically registered for Rewards points once the Cashier later settles the bill.",
    "how": [
      "Open Waiter — Take Order; you need POS_WAITER (or POS_CASHIER, which can also use this screen) access for a Conventional branch.",
      "Pick — New table — and enter a table number (plus optional customer name/mobile), or pick an already-open table from the dropdown to add more items to it.",
      "Add items as touch tiles (dish photos show here if uploaded in Menu & BOM) and click Send to Kitchen. This posts stock/cost once and creates the kitchen/bar ticket(s); it never takes payment.",
      "In the Table status board, click Mark served once food has actually reached the table, and Send for Billing when the guest is ready to pay — the Cashier sees this as a \"Ready for billing\" flag and settles the bill at POS/Cashier.",
      "If a table orders more food after Send for Billing, the flag automatically clears — it only reappears once the Waiter sends it again."
    ],
    "example": "Example: Waiter opens Table 5, adds 2× Chicken Biryani, sends to kitchen. The ticket shows Sent to kitchen → Preparing → Ready to serve on the status board. Waiter clicks Mark served after delivering it, then Send for Billing once the guests ask for the check. The Cashier sees Table 5 flagged Ready for billing on the POS Tables & Service screen and settles the bill — the Waiter never touches payment.",
    "hinglish": {
      "title": "Waiter — Order Lo",
      "short": "Conventional (dine-in/bar) branch ke liye table-side ordering: table assign, order, serve, billing ke liye bhejo.",
      "what": "Ye screen sirf Conventional (dine-in + bar) branches ke liye hai — Fast Food (counter service) branch par iski jagah ek notice dikhta hai, kyunki wahan order seedha POS/Cashier par liya jaata hai. Waiter table chunta ya kholta hai, menu items touch tiles se add karta hai, aur order seedha kitchen/bar ko bhej deta hai — isse kabhi payment nahi hoti. Neeche wala live Table status board har khule table ka ticket status dikhata hai (Sent to kitchen/Preparing/Ready to serve/Served) Mark served action ke saath, aur Send for Billing button sirf Cashier ke liye ek flag uthata hai — khud se bill nahi banta ya paisa nahi collect hota. Table close karna, payment lena, discount dena aur order cancel karna Cashier-only hi rehta hai, Waiter account se bhi nahi hota. Naya table kholte waqt customer ka naam aur mobile number optional hai — agar real mobile number diya jaaye to Cashier jab bill settle karega tab customer automatically Rewards ke liye register ho jaata hai.",
      "how": [
        "Waiter — Take Order kholo; iske liye Conventional branch ka POS_WAITER (ya POS_CASHIER, jo ye screen bhi use kar sakta hai) access chahiye.",
        "— New table — chuno aur table number (plus optional customer naam/mobile) bharo, ya dropdown se already-open table chuno usme aur items add karne ke liye.",
        "Items touch tiles se add karo (Menu & BOM mein photo upload ki ho to yahan dikhegi) aur Send to Kitchen click karo. Isse stock/cost ek baar post hota hai aur kitchen/bar ticket banta hai; payment kabhi nahi hoti.",
        "Table status board mein, khana table tak pahunchne ke baad Mark served click karo, aur guest bill maangein to Send for Billing karo — Cashier ko ye ek \"Ready for billing\" flag ki tarah dikhta hai aur wo POS/Cashier par bill settle karta hai.",
        "Send for Billing ke baad agar table mein aur order aaye to flag automatically clear ho jaata hai — Waiter dobara bheje tabhi wapas aayega."
      ],
      "example": "Example: Waiter Table 5 kholta hai, 2× Chicken Biryani add karke kitchen ko bhejta hai. Status board par ticket Sent to kitchen → Preparing → Ready to serve dikhta hai. Deliver karne ke baad Waiter Mark served click karta hai, phir guests bill maangein to Send for Billing. Cashier ko POS ke Tables & Service screen par Table 5 'Ready for billing' flagged dikhta hai aur wo bill settle karta hai — Waiter kabhi payment nahi chhuta."
    }
  },
  {
    "module": "CASH_DROP",
    "route": "/cash-drop",
    "icon": "🔒",
    "cat": "frontend",
    "status": "live",
    "title": "Blind Cash Drop",
    "short": "Locally implemented real database closing: blind count, End Shift & Handover, then acceptance.",
    "what": "With CASH_DROP access, count physical notes and coins without seeing expected cash before submission. End Shift & Handover saves a real PostgreSQL cash-drop record, ends the current run and opens the next run with a PENDING handover. Expected cash equals the run's opening cash float (if a Branch Manager/Owner recorded one when starting a branch's very first shift) or the previous run's accepted incoming physical cash, plus this run's completed CASH sales; shortage/excess is counted minus expected. Card/Mobile Money/Other are this run's receipts only, never carried-forward drawer balances or real bank/payment transfers. The next run cannot sell or close until its handover is accepted. Branches without configured shifts retain legacy POS, but cannot real-close until configured. Separately, a Branch Manager/Owner can record an optional opening cash float (amount + source/reference) only on a branch's very first-ever shift, so drawer cash isn't mistaken for unexplained excess at close. For the branch's actual final shift of the business day, a Branch Manager/Owner may instead click Dispatch to Head Office: this counts cash the same way, optionally retains a stated amount as tomorrow's float, sends the rest to Head Office, ends the run WITHOUT opening a next run, and requires a separate Owner-only acceptance (recording any counted-vs-received discrepancy) before that cash is considered settled. This is local implementation status, not a production-live claim. Owner-only orders still count in actual cash and every tender receipt summary; reconciliation is unaffected by POS visibility. Closing and handover indirect totals can disclose true cash custody intentionally: custody accuracy takes priority over operational privacy.",
    "how": [
      "Use a QA test branch/account with CASH_DROP. Ask Owner or an authorized Branch Admin to configure shift windows; click Start Shift if none is open. Accept any pending incoming handover first.",
      "Enter whole, non-negative counts of TSh10,000/TSh5,000/TSh2,000/TSh1,000/TSh500 notes and the total coin value in shillings, not the number of coins. Count all physical cash including accepted incoming cash.",
      "Click End Shift & Handover once. Only after submission does the result reveal expected cash and shortage/excess; the server calculates Card/Mobile Money/Other from this run's orders.",
      "The next cashier checks the displayed handover and clicks Accept Handover on POS or Cash Drop before selling or closing. For an unconfirmed write, ask an administrator to verify saved records; do not blindly resubmit.",
      "A Branch Manager or Owner starting a branch's very first shift may optionally record an Opening cash float (amount + source) — leave it blank for every later shift.",
      "On the branch's actual final shift of the day, a Branch Manager/Owner can click Dispatch to Head Office instead of End Shift & Handover: it counts the same denominations, optionally keeps a stated amount as tomorrow's float, and sends the rest toward Head Office — no next run opens. Owner/SUPER_ADMIN later reviews and Accepts it from the Head Office panel, recording any discrepancy between dispatched and received."
    ],
    "example": "QA example: accepted incoming cash TSh6,000 plus current CASH sales TSh550 gives expected TSh6,550. Count TSh6,550: variance is zero. Only that counted physical cash carries forward; this run's Card/Mobile Money/Other receipts are recorded separately, not transferred. No safe withdrawal is modeled (an optional opening float is supported only on a branch's first-ever shift, not used in this example). Practice writes persist after reload.",
    "hinglish": {
      "title": "Blind Cash Drop",
      "short": "Locally implemented real DB closing: blind count, End Shift & Handover, phir acceptance.",
      "what": "CASH_DROP access se physical notes/coins gino; submit se pehle expected cash hidden hai. End Shift & Handover real PostgreSQL cash-drop record save karta hai, current run end karke next run aur PENDING handover kholta hai. Expected cash = is run ka opening cash float (agar Branch Manager/Owner ne branch ki pehli-hi shift start karte waqt record kiya ho) ya previous run ka accepted incoming physical cash, plus is run ki completed CASH sales; shortage/excess = counted minus expected. Card/Mobile Money/Other sirf is run ki receipts hain, carry-forward drawer balance ya real bank/payment transfer nahi. Next run handover accept hone tak sale ya close nahi kar sakta. Unconfigured branches ka legacy POS chalta hai, par config ke bina real-close nahi. Alag se, Branch Manager/Owner sirf branch ki pehli-hi shift par optional opening cash float (amount + source/reference) record kar sakta hai, taaki drawer cash close hone par galat excess na lage. Branch ki business day ki aakhri shift ke liye, Branch Manager/Owner End Shift ke bajaye Dispatch to Head Office click kar sakta hai: yeh cash wahi tarah count karta hai, optional amount kal ke float ke liye retain karta hai, baaki Head Office ko bhejta hai, run end karta hai BUT koi naya run nahi khulta, aur us cash ko settled maana jaane se pehle alag Owner-only acceptance (counted-vs-received discrepancy record karte hue) chahiye. Yeh local implementation hai, production-live claim nahi. Owner-only orders actual cash aur har tender receipt summary mein count hote hain; POS visibility se reconciliation nahi badalti. Closing/handover ke indirect totals true cash custody disclose kar sakte hain; yeh intentional hai, custody accuracy ko operational privacy se pehle rakha gaya hai.",
      "how": [
        "CASH_DROP wala QA test branch/account use karo. Owner ya authorized Branch Admin se shift windows configure karwao; run open na ho to Start Shift dabao. Pending incoming handover pehle accept karo.",
        "TSh10,000/TSh5,000/TSh2,000/TSh1,000/TSh500 notes ki whole non-negative ginti aur coins ki total shilling value bharo, coin count nahi. Accepted incoming cash samet saara physical cash gino.",
        "End Shift & Handover ek baar dabao. Submit ke baad hi expected cash aur shortage/excess dikhenge; server Card/Mobile Money/Other is run ke orders se calculate karta hai.",
        "Next cashier POS ya Cash Drop par handover amounts check karke Accept Handover kare, tab sale ya close chalega. Write ka result unconfirmed ho to admin se saved records verify karwao; blindly resubmit mat karo.",
        "Branch ki bilkul pehli shift start karte waqt Branch Manager ya Owner optional Opening cash float (amount + source) record kar sakta hai — baaki har shift mein blank chhodo.",
        "Branch ki asli aakhri shift ke din, End Shift & Handover ke bajaye Branch Manager/Owner Dispatch to Head Office click kar sakta hai: yeh wahi denominations count karta hai, optional amount kal ke float ke liye rakhta hai, baaki Head Office ko bhejta hai — koi naya run nahi khulta. Owner/SUPER_ADMIN baad mein Head Office panel se accept karta hai aur dispatched vs received ka discrepancy record karta hai."
      ],
      "example": "QA example: accepted incoming cash TSh6,000 + current CASH sales TSh550 = expected TSh6,550. TSh6,550 count par variance zero. Sirf counted physical cash aage carry hota hai; Card/Mobile Money/Other is run ki alag receipts hain, transfer nahi. safe withdrawal modeled nahi hai (optional opening float sirf branch ki pehli shift par supported hai, is example mein use nahi hua). Practice writes reload ke baad bhi rehti hain."
    }
  },
  {
  "module": "ACCOUNTS_EXPENSES",
  "route": "/accounts",
  "icon": "💰",
  "cat": "finance",
  "status": "live",
  "title": "Accounts",
  "short": "Real expenses, payroll costs, petty cash, settlements and journal-based balances.",
  "what": "Expenses persist with void history; posted expenses/payroll/petty cash/aggregator settlements each post a real double-entry journal leg against the approved chart of accounts (idempotent — a retried/replayed source event is a safe no-op, never a duplicate posting). P&L's revenue is a real sum of completed POS sales; its COGS is the real sum of each completed order's own ingredient cost, captured once at order-confirm time at the vendor rate in force at that moment (never a current-rate estimate) — gross/net profit are shown only when every completed order in that branch/month priced completely; if even one order couldn't be fully priced (a Semi-FG with no saved recipe, or a raw material with no vendor rate ever locked), COGS/gross profit are withheld for the whole period rather than understated. Petty Cash stores IN/OUT and rejects negative balance; Aggregator Recon stores manual settlements with server-computed net payout — both post their journal leg the same way. Balance Sheet aggregates shared HQ accounts plus branch journals, showing real zeros/unseeded state until Owner explicitly seeds the chart. VENDOR_REFUNDS grants read-only access to branch-scoped expected vendor return/refund claims (amount claimed at saved PO rates, not money received or physical-dispatch proof) — these are now legacy/historical only, since the branch-level Purchase & GRN flow that created new claims is retired; no new claim is created anywhere today. ACCOUNTS_EXPENSES can separately mark a claim Settled (amount/date/note) once — still not a bank transfer. No other Accounts or Purchase grant is automatically assigned.",
  "how": [
    "Choose a QA branch/month and add an expense with category, date, amount, description and reference; save and reload — it posts a real journal leg immediately.",
    "Void mistakes with a reason; never duplicate finalized payroll as operating expense. Open P&L: revenue and (when every order that month priced completely) COGS/gross/net profit are real, never fabricated.",
    "With the relevant grants, log Petty Cash IN/OUT or Aggregator settlement values — each posts its own journal leg — and inspect Balance Sheet; chart seeding creates accounts, not transactions or balances.",
    "With VENDOR_REFUNDS, open Vendor refunds and compare PO/vendor/failed quantity/expected claim amount; reconciliation-required rows are not confirmed claims. ACCOUNTS_EXPENSES can separately Mark a claim as Settled once it's actually paid out.",
    "Central/Base Kitchen vendor payments now post a real journal too: goods-received recognizes a real HQ-level liability the moment GRN quality is accepted, and Mark Paid (now asking for a payment method) clears it with a real Cash/Bank credit — so money leaving HQ for a central purchase always has a ledger trace, even before any branch requests that stock.",
    "A real stock wastage write-off or a physical-count shortage now shows as its own 'Wastage/Shrinkage' line on the P&L (reclassified out of Purchases/COGS, not a new expense) — so an Owner can see how much of total cost was genuinely sold versus wasted/lost.",
    "If a journal posting ever silently fails (e.g. a chart-of-accounts account is missing), the underlying sale/GRN/payment still completes — but the failure itself is now durably recorded (not just a server log) so it can be found and reconciled later."
  ],
  "example": "Example: TSh5,000 Rent raises real expense cost and posts its own journal leg. A TSh124 dish sale's real ingredient cost (captured at sale time) reduces that month's gross profit — not a current-recipe estimate.",
  "hinglish": {
    "title": "Accounts",
    "short": "Real expenses, payroll costs, petty cash, settlements aur journal-based balances.",
    "what": "Expenses void history ke saath persist; posted expenses/payroll/petty cash/aggregator settlement har ek apna real double-entry journal leg approved chart of accounts pe post karta hai (idempotent — retry/replay safe no-op hai, dobara post nahi hota). P&L ka revenue real completed POS sales ka sum hai; COGS har completed order ke apne ingredient cost ka real sum hai, jo order-confirm time pe us waqt wale vendor rate se ek baar capture hota hai (kabhi current-rate estimate nahi) — gross/net profit tabhi dikhta hai jab us branch/month ke SAARE completed orders complete priced hue ho; agar ek bhi order fully priceable nahi tha (Semi-FG ka recipe missing, ya raw material ka vendor rate kabhi locked nahi hua), to pure period ke liye COGS/gross profit withhold hota hai, kam number dikhane se behtar. Petty Cash real IN/OUT aur negative balance rejection deta hai; Aggregator manual settlement ka net payout server nikalta hai — dono apna journal leg post karte hain. Balance Sheet shared HQ accounts aur branch journals padhta hai; Owner explicitly chart seed kare tab tak real zeros/unseeded state. VENDOR_REFUNDS se branch-scoped expected vendor return/refund claims ka read-only view milta hai (saved PO rate ka claim, paisa received ya dispatch-proof nahi) — yeh ab legacy/historical hi hain, kyunki branch-level Purchase & GRN flow jo naye claim banata tha wo retired hai; aaj kahin se naya claim nahi banta. ACCOUNTS_EXPENSES alag se claim ko ek baar Settled mark kar sakta hai (amount/date/note) — yeh bhi bank transfer nahi. Doosre Accounts/Purchase grants auto assign nahi hote.",
    "how": [
      "QA branch/month mein category, date, amount, description aur reference se expense save karke reload karo — real journal leg turant post hota hai.",
      "Galti reason se Void karo; finalized payroll ko operating expense dobara mat daalo. P&L kholo: revenue aur (agar us month ke saare orders complete priced the) COGS/gross/net profit real hain, kabhi fabricated nahi.",
      "Relevant grants se Petty Cash IN/OUT ya Aggregator settlement daalo — har ek apna journal leg post karta hai — aur Balance Sheet dekho; chart seeding accounts banati hai, transactions/balances nahi.",
      "VENDOR_REFUNDS ke saath Vendor refunds kholo; PO/vendor/failed qty/expected claim dekho. Reconciliation-required row confirmed claim nahi. ACCOUNTS_EXPENSES claim ko alag se ek baar Settled mark kar sakta hai jab asal mein paisa diya ja chuka ho.",
      "Central/Base Kitchen vendor payment ab real journal post karta hai: GRN quality accept hote hi real HQ-level liability recognize hoti hai, aur Mark Paid (ab payment method bhi poochta hai) use real Cash/Bank credit se clear karta hai — isliye HQ se nikalne wala paisa kabhi bhi ledger mein trace ho jaata hai, branch ne stock mangwaya ho ya na ho.",
      "Real stock wastage write-off ya physical-count shortage ab P&L mein apni alag 'Wastage/Shrinkage' line mein dikhta hai (Purchases/COGS se reclassify hota hai, naya expense nahi) — isse Owner ko pata chalta hai kitna cost genuinely becha gaya aur kitna waste/loss hua.",
      "Agar koi journal posting silently fail ho jaaye (jaise chart-of-accounts ka account missing ho), to asli sale/GRN/payment phir bhi complete hota hai — lekin ab wo failure durably record hoti hai (sirf server log nahi), taaki baad mein dhoondh ke reconcile ki ja sake."
    ],
    "example": "Example: TSh5,000 Rent se real expense badhta hai aur apna journal leg post karta hai. TSh124 ki dish sale ka real ingredient cost (sale time pe capture hua) us month ka gross profit kam karta hai — current-recipe estimate nahi."
  }
},
{
  "module": "PAYROLL",
  "route": "/workforce",
  "icon": "👥",
  "cat": "finance",
  "status": "live",
  "title": "Staff, Attendance & Payroll",
  "short": "Real employee rates, daily attendance, approved leave and monthly salary snapshots.",
  "what": "Set ON_ROLL monthly salary or OFF_ROLL daily wages once. There is no Weekly Off status. Present is one unit, Half Day is half, Absent is zero. Employees apply leave; an authorized manager other than the applicant approves or rejects. Only approved paid ON_ROLL leave contributes paid units. OFF_ROLL leave is unpaid. ON_ROLL uses the actual calendar days in each month, including leap years. Missing attendance blocks finalization. Final payroll is immutable and does not transfer money. After ANY leave history (PENDING/APPROVED/REJECTED), the employee login link cannot be assigned, replaced or cleared, even by Owner. Keeping the existing link and other safe edits are allowed.",
  "how": [
    "With PAYROLL access, create an employee in a test branch, set employment type/rate/join date and optionally link their same-branch login for self-service leave.",
    "With ATTENDANCE access, mark each eligible day Present, Half Day or Absent. Approved leave is shown separately and cannot be double marked.",
    "Employee applies leave with dates/reason. A different authorized reviewer selects Approved or Rejected; paid/unpaid is explicit for on-roll, off-roll leave stays unpaid.",
    "Preview a completed month, resolve missing dates and finalize a single branch. Final payroll feeds P&L labor cost once; future rate changes take effect from an explicit future month boundary."
  ],
  "example": "Example: September has 30 days. A TSh300,000 monthly employee with 29 Present days and one approved Paid Leave earns TSh300,000. A TSh8,000 daily-wage employee with 20 full days and one half-day earns TSh164,000; all other eligible dates must be marked/covered before finalizing.",
  "hinglish": {
    "title": "Staff, Attendance aur Salary",
    "short": "Real employee rates, daily attendance, approved leave aur monthly salary snapshots.",
    "what": "ON_ROLL ki monthly salary ya OFF_ROLL ki daily wage ek baar set karo. Weekly Off status nahi hai. Present 1, Half Day 0.5, Absent 0 units. Employee leave apply karta hai; applicant se alag authorized manager approve/reject karta hai. Sirf approved paid ON_ROLL leave paid units mein aati hai. OFF_ROLL leave unpaid hai. ON_ROLL calculation actual 28/29/30/31 calendar days se hoti hai. Missing attendance par finalization blocked; final payroll immutable hai, paisa transfer nahi hota. Koi bhi leave history (PENDING/APPROVED/REJECTED) hone ke baad employee login link assign, replace ya clear nahi kar sakte, Owner bhi nahi. Existing link rakhna aur doosre safe edits allowed hain.",
    "how": [
      "PAYROLL access se test branch mein employee banao; employment type/rate/join date set karo aur self-service leave ke liye same-branch login optionally link karo.",
      "ATTENDANCE access se har eligible din Present, Half Day ya Absent mark karo. Approved leave alag dikhti hai aur double attendance mark nahi hoti.",
      "Employee dates/reason se leave apply kare. Doosra authorized reviewer Approved/Rejected chune; on-roll par paid/unpaid explicit, off-roll leave unpaid rahegi.",
      "Completed month preview karo, missing dates resolve karke single branch finalize karo. Salary cost P&L mein ek baar aati hai; rate change explicit future month se hota hai."
    ],
    "example": "Example: September mein 30 din hain. TSh300,000 monthly employee ke 29 Present aur 1 approved Paid Leave par TSh300,000 bante hain. TSh8,000 daily wage ke 20 full aur 1 half-day par TSh164,000. Finalize se pehle baaki eligible dates bhi marked/covered honi chahiye."
  }
},
  {
    "module": "USER_ADMIN",
    "route": "/admin/users",
    "icon": "👥",
    "cat": "admin",
    "status": "live",
    "title": "Users & Access",
    "short": "Create real users with roles, branch assignment and module grants.",
    "what": "Owner manages all branches and HQ roles. Branch Admin manages only own-branch users and cannot grant more access than they hold, edit themselves or create HQ roles. Server-side permissions govern real records. Email is the required sign-in identifier; the 9-digit mobile number (without +255) is optional and used only as a WhatsApp reminder target, not for login.",
    "how": [
      "New User: enter name, a unique email (used to sign in), optionally a 9-digit mobile number (without +255, WhatsApp reminders only — not login), a password of at least 12 characters, role and branch.",
      "Select allowed module grants and save. Branch Admin sees only delegable grants.",
      "Edit a user to change access/status/password. Saved changes revoke the user’s existing sessions; blank password retains the existing password."
    ],
    "example": "Illustration: give a cashier only POS and Cash Drop grants. Other modules remain inaccessible; grants do not make demo modules database-backed.",
    "hinglish": {
      "title": "Users & Access",
      "short": "Real users banao: role, branch aur module grants ke saath.",
      "what": "Owner sab branches aur HQ roles manage karta hai. Branch Admin sirf apni branch ke users manage karta hai; apne se zyada grants nahi de sakta, khud ko edit ya HQ role create nahi kar sakta. Server permissions real records par lagti hain. Email hi required sign-in identifier hai; 9-digit mobile number (without +255) optional hai aur sirf WhatsApp reminders ke liye use hota hai, login ke liye nahi.",
      "how": [
        "New User mein naam, unique email (sign-in ke liye), optional 9-digit mobile number (without +255, sirf WhatsApp reminders — login nahi), kam se kam 12-character password, role aur branch bharo.",
        "Allowed module grants chuno aur save karo. Branch Admin ko sirf delegable grants dikhte hain.",
        "Edit se access/status/password badlo. Save par purane sessions revoke hote hain; blank password par purana password rehta hai."
      ],
      "example": "Example: cashier ko sirf POS aur Cash Drop grants do. Doosre modules accessible nahi honge; grants demo modules ko DB-backed nahi banate."
    }
  },
  {
    "module": "BRANCH_ADMIN",
    "route": "/admin/branches",
    "icon": "🏢",
    "cat": "admin",
    "status": "live",
    "title": "Branches",
    "short": "Real branch records; only Owner creates branches.",
    "what": "Owner can create and edit branches. Branch Admin sees and maintains only their own branch. Creating a branch does not clone menus, recipes, checklists or stock by itself. Clone Branch copies menu items, BOM recipes (HQ-lock preserved) and that branch's own checklist templates from an existing branch into a brand-new one; stock, vendor rates, users, recurring tasks and historical/transactional data are never copied. Owner can also set an optional per-branch VAT rate override, operating concept (Fast food vs. Conventional dine-in), and an optional brand name/logo override. Owner can permanently Delete a branch directly from the Edit dialog, but only after a deletion-readiness check reports no linked records; the server re-verifies before actually deleting.",
    "how": [
      "Owner: New Branch, then enter code, name, address, coordinates, geofence radius and operating concept (Fast food or Conventional); VAT rate override and brand name/logo override are optional.",
      "Owner: Clone Branch, pick an existing source branch, then enter the new branch's own code/name/address/geofence/operating concept. On success the new branch appears with the copied menu-item/recipe/checklist counts.",
      "Edit a permitted row and save. The screen reads the saved record back from PostgreSQL.",
      "New branches start empty. Owner can Edit a saved branch and use Check deletion readiness for linked-record counts (read-only snapshot; linked data blocks API deletion, and the server rechecks every delete). If the check reports no linked records, Owner can click Delete branch directly in the same dialog — the server still re-verifies before deleting."
    ],
    "example": "Illustration: Owner clones B1 into B7 — Vasant Kunj. B7 gets B1's menu items and recipes with HQ-lock state intact; stock, users and past orders start at zero.",
    "hinglish": {
      "title": "Branches",
      "short": "Real branch records; sirf Owner nayi branch banata hai.",
      "what": "Owner branches create/edit kar sakta hai. Branch Admin sirf apni branch dekhta aur maintain karta hai. Branch banane se khud se menu, recipes, checklist ya stock clone nahi hote. Clone Branch ek existing branch se menu items, BOM recipes (HQ-lock preserved) aur us branch ke khud ke checklist templates ek nayi branch mein copy karta hai; stock, vendor rates, users, recurring tasks aur historical data kabhi copy nahi hote. Owner optional per-branch VAT rate override, operating concept (Fast food vs. Conventional dine-in), aur optional brand name/logo override bhi set kar sakta hai. Owner Edit dialog se directly branch permanently Delete kar sakta hai, lekin sirf deletion-readiness check mein koi linked record na mile tab; server delete se pehle dobara verify karta hai.",
      "how": [
        "Owner: New Branch mein code, naam, address, coordinates, geofence radius aur operating concept (Fast food ya Conventional) bharo; VAT rate override aur brand name/logo override optional hain.",
        "Owner: Clone Branch mein ek existing source branch chuno, fir nayi branch ka apna code/naam/address/geofence/operating concept bharo. Success par nayi branch copied menu-item/recipe/checklist counts ke saath dikhti hai.",
        "Permitted row Edit karke save karo. Screen PostgreSQL se saved record dobara padhti hai.",
        "Nayi branch khali shuru hoti hai. Owner saved branch Edit karke Deletion readiness check karein se linked-record counts dekh sakta hai (read-only snapshot; linked data par API deletion blocked, har delete par server dobara check karta hai). Agar check mein koi linked record na mile, to Owner wahi dialog mein Delete branch dabake branch delete kar sakta hai — server delete se pehle dobara verify karta hai."
      ],
      "example": "Example: Owner B7 — Vasant Kunj banata hai. User administration mein real branch option aata hai; menu ya stock copy nahi hota."
    }
  },
  {
    "module": "SHIFT_MANAGEMENT",
    "route": "/admin/settings/shifts",
    "icon": "🕒",
    "cat": "admin",
    "status": "live",
    "title": "Shift Management",
    "short": "Locally implemented branch shift windows, manual runs and accepted cash handovers.",
    "what": "Owner can configure a selected branch; a Branch Admin (BRANCH_MANAGER) with SHIFT_MANAGEMENT can configure only their own branch. Save 1-12 ordered windows covering a full 24h in EAT with no gaps or overlaps: each end meets the next start and the last wraps to the first. A single window with identical start/end covers 24h. Start Shift is manual and selects the current window; scheduled end is a reminder, never an automatic cutoff. Cash Drop's manual End Shift & Handover ends the current run and opens the next cycle run, even for a single-shift setup. PENDING acceptance blocks POS sales and further closing. Replacing windows preserves historical definition rows and recorded run times; it does not rewrite past runs. Unconfigured branches retain legacy POS but cannot real-close without configuration. Local database functionality does not mean production deployment.",
    "how": [
      "Use a QA test branch/account. Owner selects one branch; Branch Admin needs SHIFT_MANAGEMENT and is restricted to their own branch. English is default; Hinglish is optional in preferences.",
      "In Shift windows, set Shift A 00:00-12:00 and Shift B 12:00-00:00 with Add Shift, then Save Shifts. Use 24h HH:MM; for one daily shift use 00:00-00:00.",
      "Click Start Shift when no run is open, then Reload saved status. Times do not auto-start/end runs. With CASH_DROP, manually End Shift & Handover after counting physical cash.",
      "On POS or Cash Drop, review the incoming amounts and Accept Handover before the next run sells or closes. Editing windows affects future cycle selection, not historical rows. These actions are real writes; do not use business branches for practice."
    ],
    "example": "QA example: one 00:00-00:00 shift can cycle repeatedly. A manual close preserves the ended run, opens a new run with the same label and creates a PENDING handover. Accept it before the next sale. Card/Mobile Money/Other are per-run receipts, not money transfers. An optional Branch Manager/Owner-recorded opening float on a branch's first run, and an Owner-only Dispatch to Head Office (ends the run without opening a next one, splitting counted cash into a retained branch float plus a PENDING HQ dispatch awaiting Owner acceptance), are both real, modeled flows — distinct from the normal same-branch handover.",
    "hinglish": {
      "title": "Shift Management",
      "short": "Locally implemented branch shift windows, manual runs aur accepted cash handovers.",
      "what": "Owner selected branch configure kar sakta hai; SHIFT_MANAGEMENT wala Branch Admin (BRANCH_MANAGER) sirf apni branch configure karega. 1-12 ordered windows EAT mein pura 24h cover karein, gap/overlap nahi: har end agle start se mile aur last first se jude. Single window ka same start/end matlab 24h. Start Shift manual hai aur current window chunta hai; scheduled end sirf reminder hai, automatic cutoff nahi. Cash Drop ka manual End Shift & Handover current run end karke next cycle run kholta hai, single-shift setup mein bhi. PENDING acceptance par POS sale aur next closing blocked hain. Windows replace karne se historical definition rows aur recorded run times preserve rehte hain, past runs rewrite nahi hote. Unconfigured branch ka legacy POS chalta hai par config ke bina real-close nahi. Local DB functionality ka matlab production deployment nahi.",
      "how": [
        "QA test branch/account use karo. Owner ek branch chune; Branch Admin ko SHIFT_MANAGEMENT chahiye aur sirf apni branch milegi. English default hai; preferences mein Hinglish optional hai.",
        "Shift windows mein Shift A 00:00-12:00 aur Add Shift se Shift B 12:00-00:00 set karke Save Shifts dabao. 24h HH:MM use karo; single daily shift ke liye 00:00-00:00.",
        "Run open na ho to Start Shift, phir Reload saved status dabao. Time se runs auto-start/end nahi hote. CASH_DROP se physical cash ginkar manually End Shift & Handover karo.",
        "POS ya Cash Drop par incoming amounts check karke Accept Handover karo, tab next run sale/close kar sakega. Windows edit future cycle selection badalta hai, historical rows nahi. Yeh real writes hain; practice business branch mein mat karo."
      ],
      "example": "QA example: ek 00:00-00:00 shift baar-baar cycle kar sakti hai. Manual close ended run preserve karta hai, same label ka naya run aur PENDING handover kholta hai. Next sale se pehle accept karo. Card/Mobile Money/Other per-run receipts hain, money transfer nahi. Branch ke pehle run par Branch Manager/Owner ka optional opening float record, aur Owner-only Dispatch to Head Office (run end karta hai bina naya run khole, counted cash ko retained branch float + PENDING HQ dispatch mein split karta hai jisey Owner accept kare) — dono real, modeled flows hain, normal same-branch handover se alag."
    }
  },
  {
    "module": "WHATSAPP_LOGS",
    "route": "/admin/settings/whatsapp",
    "icon": "📲",
    "cat": "whatsapp",
    "status": "live",
    "title": "WhatsApp Settings (ChatXFlow)",
    "short": "Owner-only provider configuration saved in the real database.",
    "what": "Connect a number in ChatXFlow, then save the provider token, phone, WhatsApp Community link, app public URL (opt-out link) and pinned base URL here — Owner only (this page ignores the WHATSAPP_LOGS module grant; only SUPER_ADMIN can open it). Saving credentials and these optional links does NOT itself send a message. Separately, this page's 'Automated WhatsApp messages' section has 5 real toggles — task reminders, overdue task escalation, the ~8AM daily summary, indent-approval pings, and customer order thank-you messages — all of which are LIVE and default ON; turning one off stops it, leaving it alone does not. Inbound WhatsApp webhooks are not implemented.",
    "how": [
      "Owner: connect the WhatsApp number using ChatXFlow's own QR flow.",
      "Paste the Developer API Token, set the WhatsApp phone number, and optionally set a Community link and the app's public URL (used to build the customer opt-out link).",
      "Save Settings. Leave the token blank to retain an existing saved token. Custom hosts are not allowed.",
      "In 'Automated WhatsApp messages', toggle off any of the 5 automations (task reminders, overdue escalation, daily summary, indent approval, customer thank-you) you don't want — they run automatically unless switched off, even if you've never visited this page."
    ],
    "example": "Illustration: Owner saves provider settings. Saving credentials alone proves configuration storage, not a sent message — but the 5 automated triggers below it are already live and default-on, and keep sending unless explicitly toggled off here.",
    "hinglish": {
      "title": "WhatsApp Settings (ChatXFlow)",
      "short": "Owner-only provider configuration real database mein save hoti hai.",
      "what": "ChatXFlow mein number connect karo, phir provider token, phone, WhatsApp Community link, app public URL (opt-out link ke liye) aur fixed base URL yahan save karo — sirf Owner (yeh page WHATSAPP_LOGS module grant ignore karta hai; sirf SUPER_ADMIN khol sakta hai). Credentials aur yeh optional links save karne se khud kabhi message send nahi hota. Isi page ke 'Automated WhatsApp messages' section mein 5 real toggles hain — task reminders, overdue task escalation, ~8AM daily summary, indent-approval pings, aur customer order thank-you messages — yeh sab LIVE hain aur default ON hain; off karne par wo band hoga, chhedo mat to chalta rahega. Inbound WhatsApp webhooks implement nahi hain.",
      "how": [
        "Owner: ChatXFlow ke apne QR flow se WhatsApp number connect karo.",
        "Developer API Token paste karo, WhatsApp phone number set karo, aur optional Community link aur app ka public URL (customer opt-out link banane ke liye) set karo.",
        "Save Settings dabao. Existing token rakhne ke liye token blank chhodo. Custom hosts allowed nahi hain.",
        "'Automated WhatsApp messages' mein jo 5 automations (task reminders, overdue escalation, daily summary, indent approval, customer thank-you) nahi chahiye unhe off karo — yeh default automatically chalte hain, chhedo mat to chalte rahenge."
      ],
      "example": "Example: Owner provider settings save karta hai. Sirf credentials save karne se message send nahi hota — lekin neeche ke 5 automated triggers already live aur default-on hain, aur yahan explicit off kiye bina chalte rahenge."
    }
  },
  {
    "module": "MENU_BOM",
    "route": "/menu",
    "icon": "🍲",
    "cat": "backend",
    "status": "live",
    "title": "Menu & BOM",
    "short": "Real dish recipes with explicit units, live stock preview, and real Semi-FG production stock.",
    "what": "Create menu items (sellable dishes, or Semi-FG bases like gravy/marinade that are not directly orderable) with an explicit output unit (portion/kg/g/ltr/ml/pcs). Recipe Builder saves the whole recipe — multiple ingredient rows, each a raw material OR an existing same-branch Semi-FG, normalized per one output unit — in one atomic save; saving a recipe never touches stock. A cycle (A needs B needs A) is rejected at save time. A Semi-FG only gets real branch stock after Owner/Base Kitchen Manager manufactures it in Warehouse & Transfers > Base Kitchen > Catalog & Production, dispatches it against the branch's approved PREPARED Indent, and the branch confirms receipt in this page's incoming-stock panel. Branch manufacture and Actual Cutting are forbidden. Base Kitchen uses its own RAW-only BOM and inventory, requires a real batch reference/expiry, and stores the prepared stock until dispatch. Branch stock/history here are read-only except receipt and Owner evidence-based lot maintenance. Selling a dish then consumes its direct raw materials plus any produced Semi-FG stock directly — never the Semi-FG's embedded raw ingredients a second time. Preview stock & cost shows the theoretical raw-cost rollup (planning estimate) alongside what will ACTUALLY be consumed (direct raw + direct Semi-FG, with required/available/shortage) — it is a preview only, never a reservation. A dish's photo (shown as a touch tile on POS/Waiter) can be uploaded, replaced or removed from the Edit recipe dialog at any time. Editing an existing dish also lets you correct its price, category, output unit, VAT rate and product code — only name/branch/item-type are frozen after creation. Only the Owner can permanently Delete a dish; it is blocked automatically if that dish was ever actually sold or used in a recipe/production record (use the Active/Sellable checkboxes instead to retire a dish with real history).",
    "how": [
      "Recipe Builder: enter the dish/Semi-FG name, branch, price (for sellable dishes), output unit and batch yield, then add ingredient rows (search, pick raw material or Semi-FG, enter batch quantity) — one Save writes the dish and its whole recipe together.",
      "Preview stock & cost on a saved recipe: shows the theoretical raw-material rollup/cost estimate, and separately the direct raw + Semi-FG stock this item will actually consume, with any shortage.",
      "Semi-FG stock/history is read-only here. Manufacture with Record production under Warehouse & Transfers > Base Kitchen > Catalog & Production, using a real batch and expiry. Raise an approved PREPARED Indent, dispatch the exact matching name/unit from Base Kitchen, then confirm incoming receipt here; count every lot explicitly for short multi-lot receipts.",
      "POS then requires both direct raw stock and verified unexpired prepared lots received by the branch. Legacy unbatched/unknown-expiry or expired prepared stock stays held until appropriate Owner evidence reconciliation/verification; no embedded raw substitution is allowed.",
      "Edit recipe (on an existing dish) also lets you upload/replace/remove its photo, and correct price/category/output unit/VAT rate/product code. Owner can additionally toggle Active (shown on menu) and Sellable (shown in POS/Waiter), or permanently Delete it from the item list if it has no sale/recipe history.",
      "Deleting a single ingredient row inside a saved recipe is blocked if it is the LAST remaining row — a dish must always keep at least one ingredient; replace it with a different one instead of deleting down to zero."
    ],
    "example": "Example: Butter Chicken needs 0.1kg Gravy (Semi-FG) + 0.25kg Chicken per portion. Gravy's own recipe needs Tomato + Butter. Producing 1kg of Gravy consumes that Tomato/Butter directly and credits 1kg to Gravy's Semi-FG stock; selling 10 plates of Butter Chicken then consumes 1kg of that Gravy stock plus 2.5kg Chicken — never the Gravy's Tomato/Butter again. If the price was entered wrong, Edit recipe can fix it directly — no need to delete and recreate the dish.",
    "hinglish": {
      "title": "Menu aur BOM",
      "short": "Real dish recipes explicit units ke saath, live stock preview, aur real Semi-FG production stock.",
      "what": "Menu items banao (sellable dish, ya Semi-FG base jaise gravy/marinade jo directly order nahi hoti) explicit output unit (portion/kg/g/ltr/ml/pcs) ke saath. Recipe Builder poori recipe ek saath save karta hai — multiple ingredient rows, har ek raw material YA existing isi-branch ka Semi-FG, 1 output unit ke hisaab se normalized — ek atomic save mein; recipe save karne se stock kabhi nahi badalta. Cycle (A ko B chahiye, B ko A chahiye) save time par reject hota hai. Semi-FG ka real branch stock tab aata hai jab Owner/Base Kitchen Manager Warehouse & Transfers > Base Kitchen > Catalog & Production mein use banaye, branch ke approved PREPARED Indent par dispatch kare, aur branch isi page ke incoming-stock panel mein receipt confirm kare. Branch manufacture aur Actual Cutting forbidden hain. Base Kitchen apni RAW-only BOM aur inventory consume karti hai, asli batch reference/expiry leti hai aur stock dispatch tak store karti hai. Yahan stock/history read-only hain; receipt aur Owner evidence-based lot maintenance alag actions hain. Dish bechne par uska direct raw material + jo bhi produced Semi-FG stock available hai, wahi directly consume hota hai — Semi-FG ke embedded raw ingredients dobara kabhi nahi. Preview stock & cost theoretical raw-cost rollup (planning estimate) ke saath yeh bhi dikhata hai ki ACTUALLY kya consume hoga (direct raw + direct Semi-FG, required/available/shortage ke saath) — yeh sirf preview hai, reservation nahi. Dish ki photo (POS/Waiter par touch tile ki tarah dikhti hai) Edit recipe dialog se kabhi bhi upload, replace ya remove ho sakti hai. Existing dish edit karte waqt price, category, output unit, VAT rate aur product code bhi correct kar sakte ho — sirf naam/branch/item-type creation ke baad fix rehte hain. Sirf Owner hi ek dish permanently Delete kar sakta hai; agar wo dish kabhi actually sell hui ya kisi recipe/production record mein use hui to delete khud-ba-khud block ho jaata hai (real history wali dish retire karne ke liye Active/Sellable checkboxes use karo).",
      "how": [
        "Recipe Builder: dish/Semi-FG naam, branch, price (sellable dish ke liye), output unit aur batch yield bharo, phir ingredient rows add karo (search karo, raw material ya Semi-FG chuno, batch quantity daalo) — ek Save se dish aur poori recipe ek saath save hoti hai.",
        "Saved recipe par Preview stock & cost: theoretical raw-material rollup/cost estimate aur alag se direct raw + Semi-FG stock dikhata hai jo yeh item actually consume karega, shortage samet.",
        "Yahan Semi-FG stock/history read-only hai. Warehouse & Transfers > Base Kitchen > Catalog & Production mein asli batch/expiry ke saath Record production karein. Approved PREPARED Indent par exact matching naam/unit ka stock Base Kitchen se dispatch karein, phir yahan incoming receipt confirm karein; short multi-lot receipt mein har lot ki actual ginti dein.",
        "POS ko direct RAW stock aur branch mein received verified unexpired prepared lots chahiye. Legacy unbatched/unknown-expiry ya expired prepared stock held rehta hai; sahi Owner evidence reconciliation/verification zaroori hai. Embedded raw ka substitution allowed nahi.",
        "Existing dish ka Edit recipe uski photo bhi upload/replace/remove karne deta hai, aur price/category/output unit/VAT rate/product code correct kar sakte ho. Owner Active (menu par dikhegi) aur Sellable (POS/Waiter mein dikhegi) toggle bhi kar sakta hai, ya agar koi sale/recipe history nahi hai to item list se permanently Delete kar sakta hai.",
        "Saved recipe ke ek single ingredient row delete karna block ho jaata hai agar wo LAST remaining row hai — dish mein hamesha kam se kam ek ingredient rehna chahiye; zero tak delete karne ke bajaye use dusre se replace karo."
      ],
      "example": "Example: Butter Chicken ko per portion 0.1kg Gravy (Semi-FG) + 0.25kg Chicken chahiye. Gravy ki apni recipe mein Tomato + Butter chahiye. 1kg Gravy produce karne se wahi Tomato/Butter directly consume hota hai aur Gravy ke Semi-FG stock mein 1kg credit hota hai; 10 plate Butter Chicken bechne se us 1kg Gravy stock + 2.5kg Chicken consume hota hai — Gravy ka Tomato/Butter dobara kabhi nahi. Price galat bhari ho to Edit recipe se seedha theek kar sakte ho — dish delete karke dobara banani ki zaroorat nahi."
    }
    },
  {
    "module": "INVENTORY",
    "route": "/warehouse",
    "icon": "🏭",
    "cat": "backend",
    "status": "live",
    "title": "Warehouse & Transfers",
    "short": "Real FEFO-tracked Central/Base Kitchen stock, dispatch debits source immediately, branch confirms receipt + real vendor Purchase pipeline.",
    "what": "Owner creates CENTRAL and BASE_KITCHEN warehouses (each a real tracked FEFO stock ledger) plus one BRANCH warehouse per branch (no live ledger — same as branch inventory_stock). Dispatching a stock transfer (Central/Base Kitchen → Branch only) is now a REAL atomic stock movement at the source: it FEFO-allocates real expiry-dated lots (blocking expired/unknown-expiry stock) and immediately debits that warehouse's tracked balance — insufficient stock rejects the whole dispatch. The destination branch's own inventory_stock is unaffected until Receive; any shortfall between dispatched and received quantity is recorded as transit variance. All real vendor purchasing (vendor onboarding/approval, Purchase Request→PO→Bill→Receive→Quality→Invoice→3-way match→Payment) now happens from this page's Purchase tab, per warehouse type, not from /purchase.",
    "how": [
      "Owner: New Warehouse creates CENTRAL / BASE_KITCHEN and branch warehouses. In Base Kitchen > Catalog & Production, create the independent item and RAW-only BOM, preview the required own usable RAW, then Record production with quantity, real batch reference and expiry. CENTRAL shortages recommend an explicit Kitchen RAW Request; BASE_KITCHEN shortages link to Purchase. Nothing is purchased automatically.",
      "Dispatch Transfer (Stock Transfer sub-tab): pick material, source, destination branch, quantity — this immediately FEFO-allocates and debits the source warehouse's real stock; insufficient or expired stock rejects it outright.",
      "RAW Receive credits branch inventory_stock. Prepared Dispatch is separate: select the branch's approved PREPARED Indent first and the exact matching Base Kitchen name/unit. FEFO dispatch debits kitchen lots/aggregate; Menu & BOM incoming receipt credits branch prepared lots/aggregate. Short multi-lot receipt requires every actual lot count. Shortfall needs a new approved Indent, not reopened old authorization. Prepared Lots & Expiry shows usable/held/unbatched stock; only Owner can reconcile exact legacy balances or verify unknown expiry from real evidence.",
      "Each warehouse type's Purchase sub-tab runs the real vendor pipeline: add/approve a vendor, submit a Purchase Request (Owner value-threshold gates it), create the PO, upload the bill, Receive Material, record PASS/FAIL/PARTIAL quality (PASS/PARTIAL credit real stock for the accepted portion; FAIL credits nothing), record the vendor invoice, and Accounts approves/marks paid with a payment method — this is where real vendor money/goods now flow. A FAIL/PARTIAL quality result here does not create any vendor refund/credit claim (unlike the old retired branch-level GRN flow) — it is purely a stock/payment-amount decision."
    ],
    "example": "Example: Central dispatches 50 kg Rice to Branch B2. The moment it's dispatched, Central's own tracked stock drops by 50 kg (FEFO-allocated from real dated lots) — Branch B2's inventory does NOT change yet. B2 receives 48 kg — now B2's real inventory gets +48 kg, and a 2 kg shortfall is recorded against that transfer; the 2 kg is gone from Central's stock regardless, not refunded automatically.",
    "hinglish": {
      "title": "Warehouse aur Transfer",
      "short": "Real FEFO-tracked Central/Base Kitchen stock, dispatch source par turant debit, branch receipt confirm karti hai + real vendor Purchase pipeline.",
      "what": "Owner CENTRAL aur BASE_KITCHEN warehouses banata hai (dono real tracked FEFO stock ledger) aur har branch ka ek BRANCH warehouse (live ledger nahi — branch inventory_stock jaisa). Stock transfer dispatch (sirf Central/Base Kitchen → Branch) ab ek REAL atomic stock movement hai source par: real expiry-dated lots FEFO-allocate hote hain (expired/unknown-expiry stock block hota hai) aur turant us warehouse ka tracked balance debit hota hai — stock kam ho to poora dispatch reject hota hai. Destination branch ki apni inventory_stock Receive tak nahi badalti; dispatched aur received quantity ke beech kami transit variance ki tarah record hoti hai. Saari real vendor purchasing (vendor onboarding/approval, Purchase Request→PO→Bill→Receive→Quality→Invoice→3-way match→Payment) ab is page ke Purchase tab se hoti hai, har warehouse type ke liye, /purchase se nahi.",
      "how": [
        "Owner: New Warehouse se CENTRAL / BASE_KITCHEN aur branch warehouses banao. Base Kitchen > Catalog & Production mein independent item aur RAW-only BOM banao, apna usable RAW preview karo, phir quantity, asli batch reference aur expiry ke saath Record production karo. CENTRAL kami par explicit Kitchen RAW Request; BASE_KITCHEN kami par Purchase link milta hai. Automatic purchase nahi hota.",
        "Dispatch Transfer (Stock Transfer sub-tab): material, source, destination branch aur quantity chuno — yeh turant source warehouse ka real stock FEFO-allocate aur debit karta hai; stock kam ya expired ho to poora reject hota hai.",
        "RAW Receive branch inventory_stock credit karta hai. Prepared Dispatch alag hai: pehle branch ka approved PREPARED Indent aur exact matching Base Kitchen naam/unit chuno. FEFO dispatch kitchen lots/aggregate debit karta hai; Menu & BOM incoming receipt branch prepared lots/aggregate credit karti hai. Short multi-lot receipt mein har actual lot count dein. Kami ke liye naya approved Indent chahiye, purani authorization dobara nahi khulti. Prepared Lots & Expiry mein usable/held/unbatched stock dikhta hai; sirf Owner asli evidence se exact legacy balance reconcile ya unknown expiry verify kar sakta hai.",
        "Har warehouse type ka Purchase sub-tab real vendor pipeline chalata hai: vendor add/approve karo, Purchase Request submit karo (Owner value-threshold gate karta hai), PO banao, bill upload karo, Receive Material karo, PASS/FAIL/PARTIAL quality record karo (PASS/PARTIAL accepted portion ka real stock credit karte hain; FAIL kuchh credit nahi karta), vendor invoice record karo, aur Accounts approve/mark paid karta hai payment method ke saath — yahi se ab real vendor paisa/goods flow hota hai. Yahan FAIL/PARTIAL quality result se koi vendor refund/credit claim nahi banta (purane retired branch-level GRN flow ke ulat) — yeh sirf stock/payment-amount decision hai."
      ],
      "example": "Example: Central 50 kg Rice Branch B2 ko dispatch karta hai. Dispatch hote hi Central ka apna tracked stock 50 kg kam ho jaata hai (real dated lots se FEFO-allocate hokar) — Branch B2 ki inventory abhi nahi badalti. B2 48 kg receive karta hai — ab B2 ki real inventory mein +48 kg add hota hai, aur 2 kg shortfall us transfer ke against record hoti hai; wo 2 kg Central ke stock se chala gaya, automatically refund nahi hota."
    }
  },
  {
    "module": "OFFICIAL_SALES_REPORTS",
        "route": "/accounts",
        "exampleKey": "/accounts-vat",
    "icon": "🧾",
    "cat": "finance",
    "status": "live",
    "title": "VAT Summary Export",
    "short": "Real taxable value + VAT amount summary, built from actual completed orders — now a tab inside Accounts.",
    "what": "Owner or a user explicitly granted OFFICIAL_SALES_REPORTS can open the Accounts VAT Summary tab. POS_CASHIER alone does not grant this access; existing grants are not automatically backfilled. This official report uses actual records including Owner-only orders, never filtered staff POS totals. Pick a date range and branch scope; it pulls every real completed order in range, groups taxable value + VAT by product code and rate, and lets you export it as CSV. Tanzania has no GSTR-1/HSN statutory filing format to replicate — this is a plain accounting summary (18% flat TRA rate by default, with an optional per-branch VAT rate override).",
    "how": [
      "As Owner or with an explicit OFFICIAL_SALES_REPORTS grant, open Accounts, then click the VAT Summary tab. This grant authorizes actual official sales disclosure, not private operational POS access.",
      "Pick From/To dates and (optionally) a branch, then Generate.",
      "Review the table: product code, rate, quantity, taxable value, VAT and total value, with a Grand Total row.",
      "Export CSV downloads the exact on-screen summary."
    ],
    "example": "Example: two orders in October both have menu items at 18% VAT — the export merges them into one row: Qty 3, Taxable TSh400.00, VAT TSh72.00, Total TSh472.00.",
    "hinglish": {
      "title": "VAT Summary Export",
      "short": "Real taxable value + VAT amount summary, real completed orders se bana — ab Accounts ke andar ek tab hai.",
      "what": "Owner ya explicit OFFICIAL_SALES_REPORTS grant wala user Accounts ka VAT Summary tab khole. Sirf POS_CASHIER se access nahi milta; existing grants ka auto-backfill nahi hota. Official report actual records se banti hai, Owner-only orders samet; filtered staff POS totals se nahi. Date range aur branch scope chuno; page us range ke saare real completed orders uthati hai, product code aur rate ke hisaab se taxable value + VAT group karti hai, aur CSV export deti hai. Tanzania mein GSTR-1/HSN filing format nahi hai — yeh sirf plain accounting summary hai (default 18% flat TRA rate, optional per-branch VAT rate override ke saath).",
      "how": [
        "Owner ya explicit OFFICIAL_SALES_REPORTS grant se Accounts ka VAT Summary tab kholo. Yeh actual official sales disclose karne ka access hai, private operational POS access nahi.",
        "From/To dates aur (optional) branch chuno, phir Generate dabao.",
        "Table dekho: product code, rate, quantity, taxable value, VAT aur total value, saath mein Grand Total row.",
        "Export CSV se wahi on-screen summary download hoti hai."
      ],
      "example": "Example: October ke 2 orders dono mein 18% VAT ke menu items hain — export unhe ek row mein merge karta hai: Qty 3, Taxable TSh400.00, VAT TSh72.00, Total TSh472.00."
    }
  }
];
export function getGuideModules(t: (english: string, hinglish?: string) => string): GuideModule[] {
  return GUIDE_MODULES.map(m => ({ ...m, title: t(m.title, m.hinglish.title), short: t(m.short, m.hinglish.short), what: t(m.what, m.hinglish.what), how: m.how.map((s, i) => t(s, m.hinglish.how[i])), example: t(m.example, m.hinglish.example), exampleKey: m.exampleKey }));
}
export const CAT_LABEL: Record<GuideModule["cat"], string> = { frontend: "Daily Operations", finance: "Finance", backend: "Purchase / Stock", admin: "Admin / Setup", whatsapp: "WhatsApp Connection" };
export const CAT_CLASS: Record<GuideModule["cat"], string> = { frontend: "border-sky-500/50 bg-sky-500/10", finance: "border-violet-500/50 bg-violet-500/10", backend: "border-emerald-500/50 bg-emerald-500/10", admin: "border-amber-500/50 bg-amber-500/10", whatsapp: "border-rose-500/50 bg-rose-500/10" };
