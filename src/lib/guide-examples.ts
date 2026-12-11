export interface GuideExample {
  scenario: string;
  steps: readonly string[];
  result: string;
}
// Practice instructions, never business records or automatically submitted forms.
export const GUIDE_EXAMPLES: Record<string, { en: GuideExample; hinglish: GuideExample }> = {
  "/purchasing": {
  "en": {
    "scenario": "Practice the new Indent -> Purchase Order flow only with a disposable test vendor and material on a QA branch/warehouse.",
    "steps": [
      "Raise an Indent for a test material (Material, Qty, Destination only \u2014 no vendor, no rate); it is APPROVED immediately.",
      "In Approved Indents tick that Indent, click Create PO from 1 selected, pick a test vendor, and enter a Rate and VAT% \u2014 or use Create PO directly to skip the Indent entirely.",
      "Upload a sample Bill photo, click Receive Material and enter a real received quantity plus a batch number (batch is only ever entered here, never at Indent/PO).",
      "Record Quality (PASS/FAIL/PARTIAL), record the Invoice, and mark Payment \u2014 then check the PO list shows the correct Total (excl. VAT)."
    ],
    "result": "An Indent never carries a vendor or price; a PO's vendor/rate/VAT/Destination and its PENDING_OWNER_APPROVAL gate (above the Owner's value threshold) are decided only when the PO is created, never earlier. Batch number is never required before Receive Material."
  },
  "hinglish": {
    "scenario": "Naya Indent -> Purchase Order flow sirf ek disposable test vendor aur material ke saath, QA branch/warehouse par practice karo.",
    "steps": [
      "Ek test material ke liye Indent raise karo (sirf Material, Qty, Destination \u2014 koi vendor nahi, koi rate nahi); turant APPROVED ho jaata hai.",
      "Approved Indents me us Indent ko tick karo, Create PO from 1 selected click karo, ek test vendor chuno, aur Rate aur VAT% daalo \u2014 ya Indent skip karne ke liye Create PO directly use karo.",
      "Ek sample Bill photo upload karo, Receive Material click karo aur real mili hui qty plus batch number daalo (batch sirf yahin dala jaata hai, Indent/PO par kabhi nahi).",
      "Quality record karo (PASS/FAIL/PARTIAL), Invoice record karo, aur Payment mark karo \u2014 phir check karo PO list me sahi Total (VAT ke bina) dikh raha hai."
    ],
    "result": "Indent kabhi vendor ya price nahi le jaata; PO ka vendor/rate/VAT/Destination aur uska PENDING_OWNER_APPROVAL gate (Owner ke value threshold se zyada hone par) sirf PO banate waqt decide hota hai, pehle kabhi nahi. Batch number Receive Material se pehle kabhi zaroori nahi hai."
  }
},
  "/vendor-master": {
  "en": {
    "scenario": "Practice adding and approving a vendor, then editing its details, only with a disposable test vendor name.",
    "steps": [
      "Click + Add Vendor, fill in test Name/Phone/Address/VRN/Payment Terms \u2014 it is saved as DRAFT.",
      "Owner clicks Approve on the DRAFT vendor \u2014 only now can it be picked on an Indent/PO elsewhere.",
      "Click Edit on the same vendor and change its Name, Phone and TIN \u2014 confirm all three save correctly even after approval.",
      "Scroll to the Vendor Performance scorecard and check this test vendor shows 0 POs, then try Delete (it should succeed, since it has no real purchase history yet)."
    ],
    "result": "Every vendor field, including Name/Phone/TIN, stays editable at any time. A vendor can only be deleted while it has zero real purchase/invoice/payment/debit-note history anywhere in the system."
  },
  "hinglish": {
    "scenario": "Sirf ek disposable test vendor naam ke saath vendor add/approve karna, phir uske details edit karna practice karo.",
    "steps": [
      "+ Add Vendor click karo, test Name/Phone/Address/VRN/Payment Terms bharo \u2014 DRAFT ki tarah save hota hai.",
      "Owner DRAFT vendor par Approve click karta hai \u2014 tabhi wo kahin bhi Indent/PO me chuna ja sakta hai.",
      "Usi vendor par Edit click karo aur uska Name, Phone aur TIN badlo \u2014 confirm karo teeno approval ke baad bhi sahi save hote hain.",
      "Vendor Performance scorecard tak scroll karo aur check karo ye test vendor 0 POs dikhata hai, phir Delete try karo (succeed hona chahiye, kyunki abhi koi real purchase history nahi hai)."
    ],
    "result": "Har vendor field, Name/Phone/TIN bhi, kabhi bhi editable rehta hai. Vendor sirf tabhi delete ho sakta hai jab system me kahin bhi uska zero real purchase/invoice/payment/debit-note history ho."
  }
},
  "/admin/settings/business-policy": {
  "en": {
    "scenario": "Practice setting the Owner-only Indent HO-approval threshold and confirm the Coming-soon field stays inert, only on a disposable test value.",
    "steps": [
      "Open Business Policy Settings as Owner \u2014 confirm any other role sees Owner access required instead of the form.",
      "Type a test TSh amount into Indent HO-approval value threshold and Save, then clear it back to blank and Save again.",
      "Try typing into Cost/yield variance tolerance (%) \u2014 confirm the input is disabled with a Coming soon badge and nothing can be typed.",
      "Edit the Units of Measure comma-separated list, Save, then check a raw-material unit dropdown elsewhere reflects the updated list."
    ],
    "result": "The Indent threshold genuinely gates big-value or unknown-rate Indents toward Owner/HO approval once set, and is fully inert when blank. The Cost/yield field never accepts input and changes no behavior anywhere \u2014 it is visibly a future, not-yet-wired field, never a silent no-op disguised as a working one."
  },
  "hinglish": {
    "scenario": "Owner-only Indent HO-approval threshold set karna aur confirm karna ki Coming-soon field kaam nahi karti, sirf ek disposable test value ke saath practice karo.",
    "steps": [
      "Owner ki tarah Business Policy Settings kholo \u2014 confirm karo koi aur role form ki jagah Owner access required dekhta hai.",
      "Indent HO-approval value threshold mein ek test TSh amount daalo aur Save karo, phir use wapas khali kar ke dobara Save karo.",
      "Cost/yield variance tolerance (%) mein type karne ki koshish karo \u2014 confirm karo input disabled hai Coming soon badge ke saath aur kuch type nahi ho sakta.",
      "Units of Measure ki comma-separated list edit karo, Save karo, phir kahin aur raw-material unit dropdown mein updated list dikhti hai ye check karo."
    ],
    "result": "Set hone par Indent threshold genuinely bade-value ya unknown-rate Indents ko Owner/HO approval ki taraf gate karta hai, aur khali hone par poori tarah inert hai. Cost/yield field kabhi input accept nahi karti aur kahin bhi behavior nahi badalti \u2014 ye visibly ek future, abhi-tak-wire-na-hui field hai, kabhi silently no-op working field ki tarah disguise nahi hoti."
  }
},
  "/admin/settings/factory-reset": {
  "en": {
    "scenario": "Practice the selective-delete flow (not the full wipe) only on a disposable test table/value, confirming the correct confirmation phrase is required.",
    "steps": [
      "Open Factory Reset as Owner \u2014 tick only one low-risk table (e.g. customers) for selective delete, never the full Reset Everything option.",
      "Check the live row-count preview for that table before confirming anything.",
      "Type RESET EVERYTHING into the selective-delete confirmation box and confirm it is REJECTED \u2014 the selective flow requires DELETE SELECTED specifically.",
      "Type DELETE SELECTED, provide a reason (10-500 chars), and confirm \u2014 then check the audit history shows this exact action with your reason, and a pre-delete backup exists."
    ],
    "result": "Selective delete only removes the ticked tables, gated by a DIFFERENT confirmation phrase (DELETE SELECTED) than the full wipe (RESET EVERYTHING), so the required wording always matches the actual blast radius. A mandatory reason, live row-count preview, automatic pre-delete backup and permanent audit entry apply to both flows."
  },
  "hinglish": {
    "scenario": "Selective-delete flow (poora wipe nahi) sirf ek disposable test table/value par practice karo, confirm karo sahi confirmation phrase zaroori hai.",
    "steps": [
      "Owner ki tarah Factory Reset kholo \u2014 selective delete ke liye sirf ek low-risk table tick karo (jaise customers), kabhi poora Reset Everything option nahi.",
      "Confirm karne se pehle us table ka live row-count preview check karo.",
      "Selective-delete confirmation box mein RESET EVERYTHING type karo aur confirm karo ki ye REJECT ho jaata hai \u2014 selective flow ko specifically DELETE SELECTED chahiye.",
      "DELETE SELECTED type karo, ek reason do (10-500 characters), aur confirm karo \u2014 phir check karo audit history mein yahi exact action tumhare reason ke saath dikhti hai, aur ek pre-delete backup bhi bana hai."
    ],
    "result": "Selective delete sirf ticked tables hatata hai, aur iske liye poore wipe (RESET EVERYTHING) se ALAG confirmation phrase (DELETE SELECTED) chahiye hoti hai, isliye required wording hamesha actual blast radius se match karti hai. Dono flows mein mandatory reason, live row-count preview, automatic pre-delete backup aur permanent audit entry hoti hai."
  }
},
  "/kitchen": {
  "en": {
    "scenario": "Practice the Kitchen/Bar ticket flow only on a disposable QA branch.",
    "steps": [
      "Owner grants POS_KITCHEN to kitchen staff; keep POS_CASHIER separate.",
      "Send a QA order from POS/Waiter, then open Kitchen / Bar Queue.",
      "Filter your station, click Start preparation on the new ticket, then Mark ready. The Cashier/Waiter then clicks Serve.",
      "Open Snapshot / history / print to see the original item list, then settle any unpaid Conventional order and Close on POS once every ticket is served."
    ],
    "result": "Preparation status (Sent to kitchen/Preparing/Ready to serve/Served) and payment status stay separate. Viewing/printing/serving/closing never post stock again. No automatic refunds or physical printer/device integration is implied."
  },
  "hinglish": {
    "scenario": "Sirf disposable QA branch par Kitchen/Bar ticket flow practice karo.",
    "steps": [
      "Owner se kitchen staff ko POS_KITCHEN grant dilwao; POS_CASHIER alag rakho.",
      "POS/Waiter se QA order bhejo, phir Kitchen / Bar Queue kholo.",
      "Apna station filter karo, naye ticket par Start preparation click karo, phir Mark ready. Cashier/Waiter phir Serve click karta hai.",
      "Snapshot / history / print kholo original item list dekhne ke liye; unpaid Conventional order settle karke saare tickets Served hone par POS par Close karo."
    ],
    "result": "Preparation status (Sent to kitchen/Preparing/Ready to serve/Served) aur payment status alag rehte hain. Dekhna/print/serve/close se stock dobara nahi katta. Automatic refund ya physical printer/device integration ka claim nahi."
  }
},
  "/dashboard": {
  "en": {
    "scenario": "Compare real database sales and stock KPIs for permitted branches without changing records.",
    "steps": [
      "Open Owner Dashboard and select All branches (compiled) as Owner.",
      "Read Sales — Today, Inventory Value and overdue tasks; inspect missing vendor-rate notes.",
      "Choose an existing branch and compare its real detail, latest saved MIS and 14-day revenue trend.",
      "Review food-cost availability: current recipe/rate estimates only, with Prime Cost shown as — (never N/A). Open Pilferage watch (trailing 30-day night-variance flags), Recent activity (last 7 days, every row traces to a real module record) and your own My Performance card (your personal score, not the branch MIS). Return to the compiled view."
    ],
    "result": "Database-backed KPIs follow the selected scope. Missing rates are excluded; missing MIS/cash shows —. Avg. Food Cost is a mean of measured branch estimates, not historical COGS or Accounts P&L profit."
  },
  "hinglish": {
    "scenario": "Permitted branches ke real DB sales aur stock KPIs compare karo, records badle bina.",
    "steps": [
      "Owner se Owner Dashboard kholo aur All branches (compiled) chuno.",
      "Sales — Today, Inventory Value aur overdue tasks dekho; missing vendor-rate notes padho.",
      "Existing branch chuno aur real detail, latest saved MIS aur 14-day revenue trend compare karo.",
      "Food-cost availability dekho: sirf current recipe/rate estimate, Prime Cost par — dikhta hai (kabhi N/A nahi). Pilferage watch (trailing 30-din night-variance flags), Recent activity (last 7 days, har row real module record se trace hoti hai) aur apna My Performance card (personal score, branch MIS nahi) dekho. Compiled view par laut aao."
    ],
    "result": "DB-backed KPIs selected scope ke hain. Missing rates exclude aur missing MIS/cash — hai. Avg. Food Cost measured branch estimates ka mean hai, historical COGS ya Accounts P&L profit nahi."
  }
},
  "/reports": {
  "en": {
    "scenario": "Inspect real sold-item food-cost estimates, the actual-posted-COGS column, and report-specific access, without assuming historical cost accuracy.",
    "steps": [
      "Open Reports — four cards (Inventory Variance, End-of-Day Stock & Reorder, MIS Scorecard, Aggregator Reconciliation) show 'Requires X access' if you only hold REPORTS.",
      "Open Food Cost & Menu Margin for a permitted branch and a Month (EAT) containing actual sales; inspect sold qty, revenue and EstimatedFoodCostPercent (current BOM/vendor rates).",
      "Compare it against ActualPostedFoodCostPercent — if even one completed order that month wasn't fully costed at sale time, this column is blank with a reason, never 0%.",
      "Export CSV and branch-summary CSV; compare them with the displayed rows."
    ],
    "result": "CSV exports database-backed report rows. Estimated cost uses current recipes/vendor rates; Actual (Posted) cost uses the cost captured at sale time and is withheld, not understated, when incomplete. Reports does not connect Accounts P&L revenue/COGS. Each report enforces its own module grant, not just REPORTS."
  },
  "hinglish": {
    "scenario": "Real sold-item food-cost estimate, actual-posted-COGS column aur report-specific access dekho; historical accuracy assume mat karo.",
    "steps": [
      "Reports kholo — 4 cards (Inventory Variance, End-of-Day Stock & Reorder, MIS Scorecard, Aggregator Reconciliation) 'Requires X access' dikhate hain agar sirf REPORTS hai.",
      "Permitted branch aur actual sales wale Month (EAT) ke liye Food Cost & Menu Margin kholo; sold qty, revenue aur EstimatedFoodCostPercent (current BOM/vendor rates) dekho.",
      "Use ActualPostedFoodCostPercent se compare karo — agar us month ka ek bhi completed order fully cost nahi hua tha sale time par, yeh column blank dikhega reason ke saath, 0% kabhi nahi.",
      "Export CSV aur branch-summary CSV download karke displayed rows se milao."
    ],
    "result": "CSV real DB report rows deta hai. Estimated cost current recipes/vendor rates ka hai; Actual (Posted) cost sale time ki capture hai aur incomplete hone par withheld hota hai, understate nahi. Reports se Accounts P&L revenue/COGS connect nahi hote. Har report apna module grant maangta hai, sirf REPORTS nahi."
  }
},
  "/performance": {
  "en": {
    "scenario": "Compute a branch-level MIS snapshot only in QA; Compute MIS is a real database write, not an employee payroll action.",
    "steps": [
      "Open MIS Leaderboard for a QA branch with real task/variance/closed-shift data.",
      "Set Period start and Period end with end after start and a window no longer than 31 days.",
      "As Owner or CENTRAL_STORE_MGR, click Compute MIS; otherwise ask an authorized operator and view the saved snapshot.",
      "Compare On Time, Delay, Not Done and Components used, then Export CSV. Repeat computation updates the same branch/period snapshot."
    ],
    "result": "Saved branch scores persist after reload. Base weights 40/30/20/10 are re-normalized over measured components; missing data is not zero and empty branches are skipped. These are branch snapshots, not individual employee scores or cron-updated payroll."
  },
  "hinglish": {
    "scenario": "Sirf QA mein branch-level MIS snapshot compute karo; Compute MIS real DB write hai, employee payroll action nahi.",
    "steps": [
      "Real task/variance/closed-shift data wali QA branch ka MIS Leaderboard kholo.",
      "Period start/end set karo: end start ke baad aur window maximum 31 days ho.",
      "Owner ya CENTRAL_STORE_MGR se Compute MIS dabao; warna authorized operator se compute karwa kar saved snapshot dekho.",
      "On Time, Delay, Not Done aur Components used compare karke Export CSV lo. Repeat compute same branch/period snapshot update karta hai."
    ],
    "result": "Saved branch scores reload ke baad rehte hain. Base weights 40/30/20/10 measured components par re-normalize; missing data zero nahi, empty branch skip hai. Yeh branch snapshots hain, employee scores ya cron-updated payroll nahi."
  }
},
  "/tasks": {
  "en": {
    "scenario": "Delegate Clean fridge in a QA branch only: creation and completion write real database records and real file bytes.",
    "steps": [
      "With TASKS_DELEGATION, click Delegate Task; enter Clean fridge and select the QA branch if offered.",
      "Choose the intended same-branch doer by name from the dropdown, select HIGH and a future due time, then click Delegate. If the list is empty or fails to load, resolve that before submitting.",
      "Find the task and open Mark Done — the button stays disabled until you attach a real photo (the dialog says a real camera photo is required). Select/take a photo; the app best-effort captures your location for a geofence check (denying it never blocks completion).",
      "Submit Mark Done and reload to verify DONE persisted, then open View evidence to confirm the actual photo loads from the session-gated file endpoint."
    ],
    "result": "Real task completion persists after page reload with a real uploaded photo (not text) stored on private VPS disk; geofence status is recorded (true/false/unavailable) but never blocks completion. The daily cron can separately send a real WhatsApp due-reminder/escalation message for overdue recurring/delegated tasks, if that setting is enabled. Recurring definitions can be saved/paused, but do not automatically generate occurrences outside the cron."
  },
  "hinglish": {
    "scenario": "Clean fridge sirf QA branch mein delegate karo: creation aur completion real DB records aur real file bytes likhte hain.",
    "steps": [
      "TASKS_DELEGATION se Delegate Task dabao; Clean fridge aur offered ho to QA branch chuno.",
      "Dropdown se intended same-branch doer naam se chuno, HIGH aur future due time set karke Delegate dabao. List empty ho ya load fail ho to pehle woh resolve karo.",
      "Task ka Mark Done kholo — button tab tak disabled rahega jab tak real photo attach na ho (dialog kehta hai real camera photo zaroori hai). Photo select/capture karo; app best-effort location capture karta hai geofence check ke liye (deny karne se completion block nahi hota).",
      "Mark Done submit karo aur reload karke DONE verify karo, phir View evidence khol kar asli photo session-gated file endpoint se load hoti dekho."
    ],
    "result": "Real completion page reload ke baad persist hai, real uploaded photo (text nahi) private VPS disk par save hai; geofence status record hota hai (true/false/unavailable) par completion kabhi block nahi karta. Daily cron alag se overdue recurring/delegated tasks ke liye real WhatsApp due-reminder/escalation message bhej sakta hai, agar woh setting enabled hai. Recurring definition save/pause hoti hai par cron ke bahar automatic occurrences nahi bante."
  }
},
  "/inventory": {
    en: {
      scenario: "Add a new practice ingredient with low opening stock AND a real opening batch/expiry in a permitted branch.",
      steps: ["Choose your permitted branch and click Add Item.", "Name: Practice Ingredient (use a new name); Unit: kg; Opening quantity: 9; Minimum: 20; Maximum: 60; Batch reference: PRACTICE-B1; Expiry date: a date 30 days out.", "Select the intended branch and save. Do this only in a test branch: this screen writes real database records.", "Check that the row shows 9 kg and Low stock, and the Next expiry column shows your entered date. Open Expiry batches below and confirm the same batch/expiry persisted — reload to confirm."],
      result: "This branch has a persisted stock row, a low-stock alert because 9 is below 20, and a real stock-batch row with the batch/expiry you entered (previously these fields were silently discarded). Another branch's stock is unchanged. This is a real write, not a disposable page-only demo."
    },
    hinglish: {
      scenario: "Permitted branch mein kam opening stock aur real opening batch/expiry wala naya practice ingredient add karo.",
      steps: ["Apni permitted branch chuno aur Add Item dabao.", "Name: Practice Ingredient (naya naam lo); Unit: kg; Opening quantity: 9; Minimum: 20; Maximum: 60; Batch reference: PRACTICE-B1; Expiry date: 30 din aage ki date.", "Sahi branch select karke save karo. Sirf test branch mein try karo: yeh screen real DB record likhti hai.", "Row mein 9 kg aur Low stock, aur Next expiry column mein apni date dekho. Neeche Expiry batches kholkar same batch/expiry verify karo — reload karke confirm karo."],
      result: "Is branch ka stock save hoga aur 9, minimum 20 se kam hone ke kaaran alert aayega, aur real stock-batch row (apka batch/expiry) save hoga (pehle yeh fields silently discard hote the). Doosri branch ka stock nahi badlega. Yeh real DB write hai, page-only demo nahi."
    }
  },
  "/purchase": {
  "en": {
    "scenario": "Raise an Indent in a QA branch, get it approved, watch Central Warehouse dispatch it, and Receive it right here — no vendor/GRN exists on this page anymore.",
    "steps": [
      "Click Raise Indent in a QA branch, add one raw-material line with Qty 5, and Raise.",
      "Click Submit for Approval. If it isn't a spike/over-threshold, an authorized manager can Approve directly; otherwise only Owner can.",
      "As Owner, open Warehouse & Transfers → Central Warehouse → Pending Request tab; find this branch's request and Dispatch it.",
      "Back on /purchase, expand the APPROVED indent's fulfillment row, click Receive on the in-transit line, enter the quantity actually received, and confirm."
    ],
    "result": "A real Indent and its fulfillment progress persist exactly as before. Receiving it can now also be done directly here — the accepted quantity is credited to branch inventory immediately, after a quantity check against what was dispatched. Vendor, PO, GRN, quality and invoice records are still never created from /purchase — those live under Warehouse & Transfers' Central/Base Kitchen Purchase tabs."
  },
  "hinglish": {
    "scenario": "QA branch mein Indent raise karo, approve karwao, Central Warehouse se dispatch hote dekho, aur yahin par Receive karo — is page par ab koi vendor/GRN nahi hai.",
    "steps": [
      "QA branch mein Raise Indent dabao, ek raw-material line Qty 5 ke saath add karo, aur Raise karo.",
      "Submit for Approval dabao. Spike/over-threshold na ho to authorized manager seedha Approve kar sakta hai; warna sirf Owner kar sakta hai.",
      "Owner se Warehouse & Transfers → Central Warehouse → Pending Request tab kholo; is branch ki request dhoondho aur Dispatch karo.",
      "/purchase par wapas, APPROVED indent ki fulfillment row expand karo, in-transit line par Receive click karo, actual mili hui QTY daalo, aur confirm karo."
    ],
    "result": "Real Indent aur uska fulfillment progress pehle jaisa hi persist hota hai. Ab yahin se seedha Receive bhi ho sakta hai — accept hui QTY turant branch inventory mein credit ho jaati hai, dispatch ke against QTY check ke baad. Vendor, PO, GRN, quality aur invoice records ab bhi /purchase se bilkul nahi bante — wo sab Warehouse & Transfers ke Central/Base Kitchen Purchase tabs mein hain."
  }
},
  "/pos": {
    en: {
      scenario: "Use a QA test branch/account with POS_CASHIER to place a real UPI order after checking shift acceptance. This writes real orders and deducts stock; do not practice on a business branch.",
      steps: ["Open POS in the QA test branch. If shifts are configured and none is open, click Start Shift; if Accept Shift Handover appears, inspect amounts and Accept Handover. PENDING acceptance blocks sale.", "Click New Order: DINE_IN, Counter 1, Qty 2 of a sellable BOM-configured dish, Tender UPI. Leave customer WhatsApp blank to avoid a practice message.", "Confirm Order. A direct raw or produced Semi-FG shortage rejects the whole order with 409; stock the direct raw materials and produce required Semi-FG before trying again.", "Reload POS and inspect the order/receipt; verify direct raw and produced Semi-FG stock decreased by recipe quantity × 2, without deducting embedded raw again. In a separate Owner session, set this order to Owner-only with a 3-500 character reason and inspect audit history. Reload a staff session (including an accountant with official-report access): filtered orders and visible totals exclude it. Owner sees actual, visible and private totals. Restore visibility as Owner with a reason and verify staff can see it again."],
      result: "A real database order, KOT and receipt persist after reload. For a configured branch it belongs to the open accepted run and UPI is this run's receipt, not a payment transfer. Unconfigured branches retain legacy POS, but cannot real-close until shifts are configured. Owner-only is operational privacy, not sale deletion: stock, cash reconciliation and actual official records remain unchanged. Authorized OFFICIAL_SALES_REPORTS exports include it. Existing printouts/downloads cannot be revoked; Dashboard/Reports now use database-backed permission-scoped data, not mock demos; official exports remain separate actual-record disclosure."
    },
    hinglish: {
      scenario: "POS_CASHIER wale QA test branch/account mein shift acceptance check karke real UPI order lagao. Real orders save aur stock deduct hota hai; business branch par practice mat karo.",
      steps: ["QA test branch ka POS kholo. Shifts configured hon aur run open na ho to Start Shift karo; Accept Shift Handover dikhe to amounts check karke Accept Handover karo. PENDING acceptance par sale blocked hai.", "New Order: DINE_IN, Counter 1, BOM-configured sellable dish ki Qty 2, Tender UPI chuno. Practice message se bachne ke liye customer WhatsApp blank rakho.", "Confirm Order karo. Direct raw ya produced Semi-FG kam ho to poora order 409 se reject; direct raw stock bharo aur required Semi-FG pehle produce karo.", "POS reload karke order/receipt aur stock verify karo: direct raw aur produced Semi-FG recipe qty × 2 kam, embedded raw dobara deduct nahi. Alag Owner session se order Owner-only karo, 3-500 character reason do aur audit history dekho. Staff session (official-report access wala accountant bhi) reload kare: filtered orders aur visible totals se order exclude ho. Owner actual, visible aur private totals dekhega. Owner reason dekar visibility restore kare aur staff mein dobara order verify karo."],
      result: "Real database order, KOT aur receipt reload ke baad rehte hain. Configured branch mein order open accepted run ka hai aur UPI sirf is run ki receipt hai, payment transfer nahi. Unconfigured branch ka legacy POS chalta hai, par config ke bina real-close nahi. Owner-only operational privacy hai, sale delete nahi: stock, cash reconciliation aur actual official records nahi badalte. Authorized OFFICIAL_SALES_REPORTS export mein order rehta hai. Existing printouts/downloads revoke nahi hote; Dashboard/Reports ab DB-backed permission-scoped data hain, mock demo nahi; official exports alag actual-record disclosure hain."
    }
  },
  "/cash-drop": {
    en: {
      scenario: "Blind-close a configured QA test branch using a QA account with CASH_DROP. Real-write warning: End Shift & Handover persists the count and advances the run, not a disposable demo. Use an accepted incoming physical cash balance of TSh6,000 and only TSh550 completed CASH sales in this run; no safe withdrawal is modeled (an optional opening float is supported only on a branch's first-ever shift, not used here).",
      steps: ["Open Cash Drop for the QA branch. Configure windows first via an authorized Owner/Branch Admin; Start Shift if needed and accept any PENDING incoming handover before counting. Expected cash stays hidden until submission.", "For actual physical cash TSh6,550, enter 6 notes of TSh1,000, 1 of TSh500, and Coins (TSh) 50; all other note counts zero. Coins means total shilling value, not coin count.", "Click End Shift & Handover once. Check the submitted result: expected TSh6,550 equals accepted incoming TSh6,000 plus this run's CASH sales TSh550; counted TSh6,550 gives zero shortage/excess. Card/Mobile Money/Other show only this run's completed receipts, never incoming electronic amounts.", "Reload saved shift status. The next run is open but PENDING acceptance: its cashier reviews the physical cash and receipt summary on POS or Cash Drop, then clicks Accept Handover before sale or closing. If the write outcome is unknown, ask an administrator to verify saved records instead of resubmitting."],
      result: "A real database cash-drop and handover preserve counted TSh6,550, expected TSh6,550 and zero variance; the ended run remains saved after reload. Accepted counted physical cash carries forward, including any actual shortage/excess. Card/Mobile Money/Other are per-run receipts only, not money transfers. This is locally implemented, not a production-live claim. Owner-only orders remain in actual CASH sales and all tender receipts: reconciliation is unaffected. Closing/handover indirect totals can disclose true cash custody; this is intentional, not a guarantee that private sales cannot be inferred."
    },
    hinglish: {
      scenario: "CASH_DROP wale QA account se configured QA test branch blind-close karo. Real-write warning: End Shift & Handover count save karke run aage badhata hai, disposable demo nahi. Accepted incoming physical cash TSh6,000 aur is run mein sirf TSh550 completed CASH sales rakho; safe withdrawal modeled nahi hai (optional opening float sirf branch ki pehli shift par supported hai, yahan use nahi hua).",
      steps: ["QA branch ka Cash Drop kholo. Authorized Owner/Branch Admin se windows configure karwao; zarurat par Start Shift aur counting se pehle PENDING incoming handover accept karo. Submit tak expected cash hidden hai.", "Actual physical cash TSh6,550 ke liye TSh1,000 ke 6, TSh500 ka 1 note aur Coins (TSh) 50 bharo; baaki note counts zero. Coins ka matlab total shilling value hai, coin count nahi.", "End Shift & Handover ek baar dabao. Submitted result mein expected TSh6,550 = accepted incoming TSh6,000 + is run ki CASH sales TSh550; counted TSh6,550 par zero shortage/excess. Card/Mobile Money/Other sirf is run ki completed receipts hain, incoming electronic amounts nahi.", "Saved shift status reload karo. Next run open hai par PENDING acceptance: cashier POS ya Cash Drop par physical cash aur receipt summary check karke Accept Handover kare, phir sale/close chalega. Write outcome unknown ho to admin se saved records verify karwao, resubmit mat karo."],
      result: "Real database cash-drop aur handover mein counted TSh6,550, expected TSh6,550 aur zero variance save rehte hain; ended run reload ke baad bhi rehta hai. Accepted counted physical cash, actual shortage/excess samet, aage carry hota hai. Card/Mobile Money/Other per-run receipts hain, money transfer nahi. Yeh locally implemented hai, production-live claim nahi. Owner-only orders actual CASH sales aur har tender receipt mein rehte hain; reconciliation nahi badalti. Closing/handover ke indirect totals true cash custody disclose kar sakte hain; yeh intentional hai, private sale infer na hone ki guarantee nahi."
    }
  },
  "/accounts": {
  "en": {
    "scenario": "Enter a real TSh5,000 branch rent expense and inspect its month total. Practice only in a test branch.",
    "steps": [
      "Open Accounts, select a test branch and the intended month, then choose Expenses.",
      "Add expense: category RENT, date within that month, amount TSh5,000, description Test branch rent, and your bill/reference.",
      "Save, reload and find the posted record. Open P&L for the same branch/month and check Rent.",
      "If this was a practice mistake, Void the expense with a reason; retain its history rather than entering an offsetting duplicate."
    ],
    "result": "A real database expense increases Rent by TSh5,000 and a void excludes it from totals. Finalized payroll contributes Labor Cost separately. P&L Revenue/COGS and gross/net profit remain disconnected despite Reports current-recipe/rate cost estimates; no sample profit is mixed in. Petty Cash and manual Aggregator settlements now persist with server-computed balances/payouts; they do not auto-post journals. Balance Sheet reads shared HQ accounts plus branch journals; chart seeding is Owner-only, not automatic on read. Separately, VENDOR_REFUNDS opens read-only Vendor refunds with expected claims, not received money or settlement. It does not grant expenses, purchase or journal writes."
  },
  "hinglish": {
    "scenario": "Real TSh5,000 branch rent daalo aur month total dekho. Practice sirf test branch mein karo.",
    "steps": [
      "Accounts kholo, test branch aur sahi month chuno, phir Expenses kholo.",
      "Expense add karo: category RENT, us month ki date, amount TSh5,000, description Test branch rent aur bill/reference.",
      "Save, reload aur posted record dekho. Same branch/month ka P&L kholkar Rent check karo.",
      "Practice mein galti hui ho to reason dekar Void karo; duplicate offset entry mat daalo, history rakho."
    ],
    "result": "Real DB expense se Rent TSh5,000 badhta hai; Void par total se exclude hota hai. Finalized payroll ki Labor Cost alag aati hai. Reports ke current recipe/rate estimates ke bawajood P&L Revenue/COGS aur gross/net profit disconnected hain; sample profit mix nahi hota. Petty Cash aur manual Aggregator settlements ab server-computed balance/payout ke saath persist hain, auto-journal nahi. Balance Sheet shared HQ accounts aur branch journals padhta hai; chart seeding Owner-only hai, read par auto nahi. Alag VENDOR_REFUNDS se read-only Vendor refunds mein expected claims dikhte hain, received paisa ya settlement nahi. Expense, purchase ya journal writes ki grant nahi milti."
  }
},
  "/workforce": {
  "en": {
    "scenario": "Calculate September salary for one monthly employee and one daily-wage employee in a test branch. Prerequisites: link employee A to a same-branch login with LEAVE_SELF; the attendance marker needs ATTENDANCE, and a DIFFERENT reviewer needs LEAVE_APPROVAL. Neither the linked employee nor the request submitter may review, including Owner.",
    "steps": [
      "With PAYROLL access, create ON_ROLL employee A at TSh300,000 per month and OFF_ROLL employee B at TSh8,000 per day, joined on September 1. Use a completed September, not a future month.",
      "Mark A Present for 29 days; A applies one day leave and a different authorized manager approves it as PAID. No Weekly Off is assumed.",
      "For B, mark 20 full Present days and one Half Day; mark the other eligible days Absent or cover them with approved unpaid leave. Resolve every missing date.",
      "Preview September: A TSh300,000 and B TSh164,000. Finalize the test branch only after checking amounts; repeated finalization must not duplicate salary."
    ],
    "result": "The finalized database snapshots total TSh464,000 and supply P&L Labor Cost once. They do not send bank payments. Final attendance/leave cannot be rewritten; rate changes require a future month effective date. Pending/rejected leave gives no pay credit."
  },
  "hinglish": {
    "scenario": "Test branch mein ek monthly aur ek daily-wage employee ki September salary nikalo. Pehle A ko same-branch login se link karo aur LEAVE_SELF do; attendance mark karne wale ke paas ATTENDANCE aur ALAG reviewer ke paas LEAVE_APPROVAL ho. Linked employee ya request submitter khud review nahi kar sakte, Owner bhi nahi.",
    "steps": [
      "PAYROLL access se A ko ON_ROLL TSh300,000 monthly aur B ko OFF_ROLL TSh8,000 daily par September 1 se banao. Completed September use karo, future month nahi.",
      "A ke 29 Present mark karo; A ek din leave apply kare aur doosra authorized manager PAID approve kare. Weekly Off assume nahi hoga.",
      "B ke 20 full Present aur ek Half Day mark karo; baaki eligible din Absent ya approved unpaid leave se cover karo. Har missing date resolve karo.",
      "September preview mein A TSh300,000 aur B TSh164,000 check karo. Amounts dekhkar sirf test branch finalize karo; repeat finalization salary duplicate nahi karegi."
    ],
    "result": "Real finalized snapshots ka total TSh464,000 hai aur P&L Labor Cost mein ek baar aata hai. Bank payment send nahi hoti. Final attendance/leave rewrite nahi hoti; rate change future month se hota hai. Pending/rejected leave se pay credit nahi milta."
  }
},
  "/admin/users": {
    en: {
      scenario: "Give a new cashier access only to POS and Cash Drop in a test branch.",
      steps: ["As Owner or an authorized Branch Admin, click New User. Use a test employee's name, a unique email address you control for sign-in, and optionally an unused 9-digit mobile number you control (starting 6 or 7, without +255, WhatsApp reminders only).", "Set a new private password of at least 12 characters, Role: CASHIER, and the intended branch. Never copy a password from a guide or chat.", "Select only POS_CASHIER and CASH_DROP, then save. A Branch Admin can grant only permissions they already hold.", "Sign in separately as the test user with that email/password. The sidebar and Guide Book should show only permitted modules; direct forbidden URLs remain denied."],
      result: "A real account is saved with branch/module restrictions, signing in by email+password. This is not a page-only demo; remove or disable the practice account after testing."
    },
    hinglish: {
      scenario: "Test branch ke naye cashier ko sirf POS aur Cash Drop access do.",
      steps: ["Owner ya authorized Branch Admin se New User dabao. Test employee ka naam, apna control wala unique email address (sign-in ke liye), aur optional apne control wala unused 9-digit mobile number do (6 ya 7 se shuru, +255 ke bina, sirf WhatsApp reminders ke liye).", "Kam se kam 12-character ka naya private password set karo, Role: CASHIER aur sahi branch chuno. Guide/chat se password copy mat karo.", "Sirf POS_CASHIER aur CASH_DROP tick karke save karo. Branch Admin wahi grants de sakta hai jo khud uske paas hain.", "Alag session mein us email/password se test user login karo. Sidebar aur Guide Book mein sirf permitted modules dikhne chahiye; forbidden direct URLs denied rahengi."],
      result: "Email+password se sign-in wala real account branch/module restrictions ke saath save hota hai. Yeh page-only demo nahi; testing ke baad practice account disable/remove karo."
    }
  },
  "/admin/branches": {
    en: {
      scenario: "Owner adds a new practice branch without copying another branch's data, then checks (but does not use) deletion readiness.",
      steps: ["As Owner, open Branches and click New Branch.", "Code: PRACTICE7; Name: Practice Vasant Kunj; Address: Test address; Operating concept: Fast food. Use a unique code.", "Enter the branch's actual latitude/longitude and a geofence radius of 50 metres, then Save. Use a test branch rather than altering a real one.", "Reload and find the new branch. As Owner, Edit it and click Check deletion readiness. This reads linked-record counts only; no deletion occurs automatically. Only click Delete branch if the result shows no linked records, and only on this disposable test branch."],
      result: "A real empty branch is saved and becomes selectable. Menus, recipes, users and stock are not cloned. Owner can inspect deletion readiness; linked records prevent API deletion. If the check is clean, the same Edit dialog has a real Delete branch button that permanently removes it (server re-verifies first) — do not use it on a real business branch. Branch Admin can edit only their own branch and cannot create, clone or delete any branch."
    },
    hinglish: {
      scenario: "Owner doosri branch ka data copy kiye bina nayi practice branch banaye, phir deletion readiness check kare (delete na kare).",
      steps: ["Owner se Branches kholo aur New Branch dabao.", "Code: PRACTICE7; Name: Practice Vasant Kunj; Address: Test address; Operating concept: Fast food. Unique code lo.", "Branch ke actual latitude/longitude aur 50 metre geofence radius bharo, phir Save karo. Real branch badalne ke bajaye test branch use karo.", "Reload par nayi branch dekho. Owner se Edit karke Deletion readiness check karein dabao. Sirf linked-record counts padhe jaate hain; automatic deletion nahi hoti. Sirf agar result mein koi linked record na dikhe, tabhi Delete branch dabao, aur sirf isi disposable test branch par."],
      result: "Real, khali branch save hogi aur selectable banegi. Menu, recipes, users ya stock clone nahi hote. Owner deletion readiness dekh sakta hai; linked records par API deletion blocked. Agar check clean ho, to isi Edit dialog mein real Delete branch button hai jo permanently delete karta hai (server pehle dobara verify karta hai) — isse real business branch par use mat karo. Branch Admin sirf apni branch edit kar sakta hai; create, clone ya delete nahi kar sakta."
    }
  },
  "/admin/settings/shifts": {
    en: {
      scenario: "Configure and cycle shifts only in an isolated QA test branch/account. Owner selects the QA branch, or a Branch Admin (BRANCH_MANAGER) with SHIFT_MANAGEMENT configures their own QA branch. The QA cashier needs CASH_DROP and POS_CASHIER. Real-write warning: configuration, starts, closes and acceptance persist; these are not production-live verification steps.",
      steps: ["Open /admin/settings/shifts, select the QA branch, and use English (default) or optionally Hinglish. Set Shift A 00:00-12:00 and Add Shift for Shift B 12:00-00:00, then Save Shifts. The 1-12 windows must tile all 24h in EAT, with no gaps or overlaps.", "When no run is open, click Start Shift and Reload saved status. The server chooses the current window. Scheduled end is a reminder only: neither start nor close happens automatically at the clock time.", "Using the QA cashier with CASH_DROP, open Cash Drop, accept any pending incoming handover, count physical cash and manually click End Shift & Handover once. The ended run is preserved and the next run opens with a PENDING handover.", "Open POS as the next QA cashier: sale is blocked until amounts are reviewed and Accept Handover is clicked. For a single-shift cycle, save one 00:00-00:00 window; closing still opens a fresh run requiring acceptance. Reload status; changed windows never rewrite historical run times or delete old definition rows."],
      result: "Real PostgreSQL definitions, runs and handovers persist. Only Owner or a granted Branch Admin can configure, and Branch Admin is own-branch only. Unconfigured branches retain legacy POS but cannot real-close. Accepted incoming physical cash plus current CASH sales (or an optional opening float on a branch's first-ever shift) determines expected closing; Card/Mobile Money/Other are per-run receipts, not transfers. An Owner-only Dispatch to Head Office (instead of a normal handover, on the branch's actual final shift) ends the run without opening a next one and requires separate Owner acceptance — safe withdrawals otherwise are not modeled."
    },
    hinglish: {
      scenario: "Shifts sirf isolated QA test branch/account mein configure aur cycle karo. Owner QA branch chune, ya SHIFT_MANAGEMENT wala Branch Admin (BRANCH_MANAGER) apni QA branch configure kare. QA cashier ko CASH_DROP aur POS_CASHIER chahiye. Real-write warning: config, start, close aur acceptance persist hote hain; yeh production-live verification steps nahi.",
      steps: ["/admin/settings/shifts kholo, QA branch chuno aur English (default) ya optional Hinglish use karo. Shift A 00:00-12:00 aur Add Shift se Shift B 12:00-00:00 set karke Save Shifts karo. 1-12 windows EAT mein pura 24h cover karein, gap/overlap nahi.", "Run open na ho to Start Shift aur Reload saved status dabao. Server current window chunta hai. Scheduled end sirf reminder hai: clock time par start ya close automatic nahi hota.", "CASH_DROP wale QA cashier se Cash Drop kholo, pending incoming handover accept karo, physical cash gino aur manually End Shift & Handover ek baar dabao. Ended run preserve hota hai aur next run PENDING handover ke saath khulta hai.", "Next QA cashier se POS kholo: amounts review aur Accept Handover tak sale blocked hai. Single-shift cycle ke liye ek 00:00-00:00 window save karo; close par phir naya run acceptance maangega. Status reload karo; windows change se historical run times rewrite ya old definition rows delete nahi hote."],
      result: "Real PostgreSQL definitions, runs aur handovers persist hain. Sirf Owner ya granted Branch Admin configure karega; Branch Admin apni branch tak limited hai. Unconfigured branch ka legacy POS chalta hai par real-close nahi. Accepted incoming physical cash + current CASH sales (ya branch ki pehli shift par optional opening float) expected closing hai; Card/Mobile Money/Other per-run receipts hain, transfers nahi. Owner-only Dispatch to Head Office (normal handover ke bajaye, branch ki asli aakhri shift par) run end karta hai bina naya khole aur alag Owner acceptance chahiye — baaki safe withdrawals modeled nahi hain."
    }
  },
  "/admin/settings/whatsapp": {
    en: {
      scenario: "Owner connects provider configuration for a WhatsApp number they control, then reviews which automations are currently sending messages.",
      steps: ["In your own ChatXFlow account, connect your WhatsApp number through its QR flow.", "As Owner, open WhatsApp Settings and paste the actual Developer API Token privately into the token field. Never paste it into chat or this guide.", "Set your WhatsApp phone number, optionally a Community link and app public URL, leave the approved base URL as https://chatxflow.online, and click Save Settings.", "Scroll to 'Automated WhatsApp messages' and note all 5 toggles (task reminders, escalation, daily summary, indent approval, customer thank-you) are ON by default — turn off any you don't want running yet, then Save Settings again."],
      result: "Provider configuration is saved in the real database and token display is masked. Saving credentials alone does not send a message. However, the 5 automated triggers below it are already live and default-on — they keep sending unless explicitly toggled off here, independent of whether credentials were ever configured. There is no inbound webhook."
    },
    hinglish: {
      scenario: "Owner apne control wale WhatsApp number ki provider settings connect kare, phir dekhe ki konsi automations abhi messages bhej rahi hain.",
      steps: ["Apne ChatXFlow account mein QR flow se WhatsApp number connect karo.", "Owner se WhatsApp Settings kholo aur actual Developer API Token privately token field mein paste karo. Chat ya guide mein kabhi paste mat karo.", "Apna WhatsApp phone set karo, optional Community link aur app public URL bharo, approved Base URL https://chatxflow.online hi rakho aur Save Settings dabao.", "'Automated WhatsApp messages' tak scroll karo aur dekho ki saare 5 toggles (task reminders, escalation, daily summary, indent approval, customer thank-you) default ON hain — jo nahi chahiye unhe off karke dobara Save Settings dabao."],
      result: "Provider settings real DB mein save hoti hain aur token masked dikhta hai. Sirf credentials save karne se message send nahi hota. Lekin neeche ke 5 automated triggers already live aur default-on hain — yahan explicit off kiye bina chalte rahenge, credentials configure hone ya na hone se farak nahi padta. Inbound webhook koi nahi hai."
    }
  },
  "/waiter": {
    en: {
      scenario: "Take a dine-in order as a Waiter, then flag it for billing — only Cashier can actually collect payment.",
      steps: ["As POS_WAITER in a Conventional (dine-in) branch, open Waiter — Take Order. Pick — New table —, enter Table no. T-12, and optionally a customer name/mobile.", "Add 2x any sellable dish as touch tiles and click Send to Kitchen. Check the Table status board below: T-12 shows the ticket Sent to kitchen.", "Once the kitchen marks it Ready to serve, click Mark served on the board after delivering it to the table.", "Click Send for Billing. Confirm (with a POS_CASHIER session) that Table T-12 now shows a Ready for billing badge on POS Tables & Service — the Waiter cannot settle it themselves."],
      result: "A real order/ticket is created and tracked through Sent to kitchen → Preparing → Ready to serve → Served, with no payment ever taken by the Waiter. Send for Billing only raises a flag the Cashier sees; it clears automatically if more items are added to the same table afterward."
    },
    hinglish: {
      scenario: "Waiter ki tarah dine-in order lo, phir billing ke liye flag karo — payment sirf Cashier le sakta hai.",
      steps: ["Conventional (dine-in) branch mein POS_WAITER se Waiter — Take Order kholo. — New table — chuno, Table no. T-12 bharo, aur optional customer naam/mobile.", "Koi 2 sellable dish touch tiles se add karo aur Send to Kitchen click karo. Neeche Table status board check karo: T-12 par ticket Sent to kitchen dikhega.", "Kitchen Ready to serve mark kare to table tak deliver karne ke baad board par Mark served click karo.", "Send for Billing click karo. Ek POS_CASHIER session se confirm karo ki Table T-12 ab POS Tables & Service par Ready for billing badge dikhata hai — Waiter khud settle nahi kar sakta."],
      result: "Ek real order/ticket banta hai aur Sent to kitchen → Preparing → Ready to serve → Served se track hota hai, Waiter kabhi payment nahi leta. Send for Billing sirf ek flag uthata hai jo Cashier ko dikhta hai; baad mein usi table mein aur items add hone par flag automatically clear ho jaata hai."
    }
  },
  "/menu": {
    en: {
      scenario: "Build a 2-level recipe: a Semi-FG gravy made from raw materials, a dish that uses that gravy, then produce real Semi-FG stock before selling it.",
      steps: ["Recipe Builder: name Practice Gravy, mark it Semi-FG, set branch, output unit kg, add one raw-material ingredient row (e.g. Tomato, batch quantity 0.3) and Save — this is one atomic save of the dish + its whole recipe.", "Recipe Builder again: name Practice Curry (sellable dish), add a raw-material row plus a Semi-FG row picking Practice Gravy, and Save.", "Open Practice Curry, click Preview stock & cost — confirm it shows the theoretical raw-cost rollup AND separately flags Practice Gravy as required-but-unavailable (shortage), since no Semi-FG stock has been produced yet.", "In Warehouse & Transfers > Base Kitchen > Catalog & Production, create the separate Practice Gravy source (exact same name/unit), save its RAW-only BOM, preview RAW and Record production with a real batch reference/expiry. Raise and approve a PREPARED Indent for the branch's Practice Gravy, dispatch the matching stored output from Base Kitchen > Prepared Dispatch, then confirm incoming receipt in branch Menu & BOM. The branch never manufactures; POS consumes received unexpired lots."],
      result: "A real recipe tree is saved in Postgres, with explicit output units and one atomic save per recipe. A Semi-FG only becomes real sellable stock after it is actually produced — production consumes its own raw ingredients once; selling the dish that references it then consumes the produced Semi-FG stock directly, never that raw ingredient again."
    },
    hinglish: {
      scenario: "2-level recipe banao: raw material se Semi-FG gravy, us gravy ko use karne wali dish, phir bechne se pehle real Semi-FG stock produce karo.",
      steps: ["Recipe Builder: naam Practice Gravy, Semi-FG mark karo, branch aur output unit kg set karo, ek raw-material ingredient row add karo (jaise Tomato, batch quantity 0.3) aur Save karo — yeh dish + poori recipe ka ek atomic save hai.", "Recipe Builder dobara: naam Practice Curry (sellable dish), ek raw-material row aur ek Semi-FG row (Practice Gravy chun kar) add karo, Save karo.", "Practice Curry kholo, Preview stock & cost dabao — confirm karo theoretical raw-cost rollup ke saath Practice Gravy ko required-but-unavailable (shortage) flag kiya gaya hai, kyunki abhi koi Semi-FG stock produce nahi hua.", "Warehouse & Transfers > Base Kitchen > Catalog & Production mein alag Practice Gravy source (exact naam/unit), apni RAW-only BOM aur RAW preview banao; asli batch reference/expiry ke saath Record production karo. Branch ke Practice Gravy ka PREPARED Indent raise/approve karo, Base Kitchen > Prepared Dispatch se stored output bhejo, phir branch Menu & BOM mein incoming receipt confirm karo. Branch manufacture nahi karti; POS received unexpired lots consume karta hai."],
      result: "Real recipe tree Postgres mein save hota hai, explicit output units aur har recipe ka ek atomic save ke saath. Semi-FG tabhi real sellable stock banta hai jab usey actually produce kiya jaaye — production uska apna raw ingredient ek baar consume karta hai; us Semi-FG ko reference karne wali dish bechne par phir produced Semi-FG stock directly consume hota hai, woh raw ingredient dobara kabhi nahi."
    }
  },
  "/warehouse": {
    en: {
      scenario: "Dispatch stock from Central to a branch, then confirm receipt with a deliberate shortfall.",
      steps: ["As Owner, open Warehouse & Transfers and create a CENTRAL warehouse (if none exists) and a BRANCH warehouse for your test branch.", "Click Dispatch Transfer: From Central, To your test branch, pick a raw material, Qty dispatched: 10.", "Check Inventory for that branch — branch stock has NOT changed yet. But open the Central Warehouse's own Inventory tab: its tracked stock already dropped by 10 (dispatch is a real FEFO-allocated debit at the source, not a paper record).", "Click Receive on the DISPATCHED row and enter Qty received: 9. Confirm the branch's Inventory now shows +9, and the transfer shows a 1-unit shortfall."],
      result: "A real stock_transfers row moves DISPATCHED → RECEIVED; Central's own warehouse stock debits immediately at dispatch (FEFO, from real dated lots), while branch inventory_stock only changes at the Receive step — two real, separate stock movements, not one paper record plus one real one. Variance is tracked, not silently dropped."
    },
    hinglish: {
      scenario: "Central se branch ko stock dispatch karo, phir jaan-boojh kar shortfall ke saath receive confirm karo.",
      steps: ["Owner se Warehouse & Transfers kholo aur CENTRAL warehouse (agar na ho) + apni test branch ka BRANCH warehouse banao.", "Dispatch Transfer dabao: From Central, To apni test branch, koi raw material chuno, Qty dispatched: 10.", "Us branch ka Inventory check karo — branch stock abhi nahi badla. Lekin Central Warehouse ka apna Inventory tab kholo: uska tracked stock 10 se already kam ho gaya hai (dispatch source par ek real FEFO-allocated debit hai, paper record nahi).", "DISPATCHED row par Receive dabao aur Qty received: 9 bharo. Confirm karo branch ki Inventory ab +9 dikhti hai, aur transfer mein 1-unit shortfall dikhta hai."],
      result: "Real stock_transfers row DISPATCHED → RECEIVED move hoti hai; Central ka apna warehouse stock dispatch par hi turant debit hota hai (FEFO, real dated lots se), jabki branch inventory_stock sirf Receive step par badalti hai — do real, alag stock movements, ek paper + ek real nahi. Variance track hoti hai, silently drop nahi hoti."
    }
  },
  "/accounts-vat": {
    en: {
      scenario: "In an isolated QA test branch, compare actual VAT Summary records with filtered staff POS totals. Use Owner or an explicit OFFICIAL_SALES_REPORTS grant; POS_CASHIER alone is insufficient and existing users receive no automatic grant.",
      steps: ["With POS_CASHIER, place 1-2 real POS orders in the QA branch. As Owner, mark one Owner-only with a reason; the sale and its official record still exist.", "As Owner or with explicit OFFICIAL_SALES_REPORTS, open Accounts and VAT Summary, set From/To to the QA order date and select that branch. A POS_CASHIER-only session must not receive official-report access.", "Click Generate and review actual product code, rate, qty, taxable value, VAT and total, including the Owner-only order. Do not substitute filtered staff POS totals.", "Click Export CSV and open the downloaded file; confirm its numbers match the on-screen table."],
      result: "The real CSV matches actual completed orders in the selected date/branch scope, including Owner-only orders, not filtered staff totals or mock numbers. Visibility does not remove official records or revoke existing printouts/downloads; Dashboard/Reports now use database-backed permission-scoped data, not mock demos; official exports remain separate actual-record disclosure."
    },
    hinglish: {
      scenario: "Isolated QA test branch mein actual VAT Summary records aur filtered staff POS totals compare karo. Owner ya explicit OFFICIAL_SALES_REPORTS grant chahiye; sirf POS_CASHIER kaafi nahi aur existing users ko auto-grant nahi milta.",
      steps: ["POS_CASHIER se QA branch mein 1-2 real POS orders lagao. Owner se ek order reason dekar Owner-only karo; sale aur official record rehte hain.", "Owner ya explicit OFFICIAL_SALES_REPORTS se Accounts ka VAT Summary kholo, From/To QA order ki date aur wahi branch chuno. Sirf POS_CASHIER wale session ko official-report access nahi milna chahiye.", "Generate dabao aur actual product code, rate, qty, taxable value, VAT aur total dekho, Owner-only order samet. Filtered staff POS totals ko official figures mat maano.", "Export CSV dabao aur downloaded file kholo; confirm numbers on-screen table se milte hain."],
      result: "Real CSV selected date/branch ke actual completed orders se banta hai, Owner-only orders samet; filtered staff totals ya mock numbers se nahi. Visibility se official records remove ya existing printouts/downloads revoke nahi hote; Dashboard/Reports ab DB-backed permission-scoped data hain, mock demo nahi; official exports alag actual-record disclosure hain."
    }
  }
};

export function getGuideExample(route: string, language: "en" | "hinglish"): GuideExample | undefined {
  return GUIDE_EXAMPLES[route]?.[language];
}
