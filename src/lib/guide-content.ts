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
    "short": "A one-screen summary of how the business is doing right now — sales, stock value, costs, tasks, cash.",
    "what": "This is the Owner's morning-check screen. Everything on it is read from real, already-saved records — nothing here is invented or guessed. It shows: today's sales, how much the current stock is worth, an estimated food cost %, how many tasks are overdue, and the latest MIS (performance) score.\n\nA few honesty rules worth knowing, so a blank or a dash doesn't look like a bug:\n- If a raw material has no vendor price saved, it is left OUT of the stock-value total rather than being guessed at — you'll see a note about which materials are missing a rate.\n- Food cost % here is an ESTIMATE using today's recipes and prices, not the exact historical cost of what was actually sold — for the real historical number, see the Reports page's 'Actual (Posted)' column.\n- Prime Cost %, an unmeasured MIS score, or a missing cash variance always show a plain dash (—), never a fake zero or 'N/A' — a dash always means 'not enough real data yet', never 'nothing happened'.\n- There's a separate 'My Performance' card for whoever is logged in — that is YOUR OWN task-completion score, completely different from the branch-wide MIS score shown elsewhere on the page.\n- A brand-new Owner also sees a first-time setup checklist here, which disappears once every real setup step is actually done.\n- If you're looking at the compiled (all-branches) view, the food cost % shown is a simple average of each branch's own estimate — not a weighted number based on how much each branch sold.",
    "how": [
      "Pick a branch you have access to, or the compiled Owner view across every branch.",
      "Look at the top row: Sales — Today, Inventory Value, Avg. Food Cost %, Overdue Tasks, and the MIS Score / Top MIS Branch.",
      "Scroll down for the detail: which materials are missing a vendor rate (so you know why the stock value might look low), how many branches have a saved MIS score, the 14-day sales trend chart, and this month's sales mix by channel.",
      "Check Pilferage watch (flags unusual cash variance at night over the last 30 days) and Recent activity (every single-branch action from the last 7 days, each one traceable back to a real record elsewhere in the app). Just looking at this page never changes or writes anything."
    ],
    "example": "Example: if Chicken has no vendor rate saved, it's excluded from the stock-value total and a 'missing rate' note appears instead of a wrong number. If no one has run MIS for a branch yet, its score shows a dash, never an invented number. Prime Cost % also shows a dash with a tooltip explaining why, never a fake N/A or zero.",
    "hinglish": {
      "title": "Owner Dashboard",
      "short": "Ek screen par business kaisa chal raha hai — sales, stock value, cost, tasks, cash.",
      "what": "Ye Owner ka subah-subah check karne wala screen hai. Isme sab kuch real, already-saved records se aata hai — yahan kuch bhi invent ya guess nahi kiya jaata. Ye dikhata hai: aaj ki sales, abhi stock ki value kitni hai, estimated food cost %, kitne tasks overdue hain, aur latest MIS (performance) score.\n\nKuch honesty rules jaanna zaroori hai, taaki koi khali ya dash dekh ke bug na lage:\n- Kisi raw material ki vendor price save na ho to use stock-value total se BAAHAR rakha jaata hai, guess nahi kiya jaata — kaunse materials ka rate missing hai uska note milega.\n- Yahan food cost % aaj ke recipes/prices ka ESTIMATE hai, actually becha gaya saaman ka exact historical cost nahi — real historical number ke liye Reports page ka 'Actual (Posted)' column dekho.\n- Prime Cost %, unmeasured MIS score, ya missing cash variance hamesha plain dash (—) dikhate hain, kabhi fake zero ya 'N/A' nahi — dash ka hamesha matlab hai 'abhi tak enough real data nahi hai', 'kuch hua nahi' nahi.\n- Ek alag 'My Performance' card hai jo logged-in user ke liye hai — ye AAPKA APNA task-completion score hai, page par kahin aur dikhne wale branch-wide MIS score se bilkul alag.\n- Naya Owner yahan pehli baar ek setup checklist bhi dekhta hai, jo har real setup step hone ke baad gayab ho jaati hai.\n- Agar aap compiled (saari branches) view dekh rahe ho, to dikhaya gaya food cost % har branch ke apne estimate ka simple average hai — har branch ne kitna becha uske weighted number nahi.",
      "how": [
        "Apni permitted branch chuno, ya saari branches ka compiled Owner view.",
        "Top row dekho: Sales — Today, Inventory Value, Avg. Food Cost %, Overdue Tasks, aur MIS Score / Top MIS Branch.",
        "Neeche detail ke liye scroll karo: kaunse materials ka vendor rate missing hai (taaki pata chale stock value kam kyun dikh rahi hai), kitni branches ka MIS score saved hai, 14-din sales trend chart, aur is mahine ka channel-wise sales mix.",
        "Pilferage watch check karo (last 30 din ki raat ki unusual cash variance flag karta hai) aur Recent activity (last 7 days ki har single-branch action, har ek app mein kisi real record se trace hoti hai). Sirf page dekhne se kuch nahi badalta ya likhta."
      ],
      "example": "Example: Chicken ka vendor rate save nahi hai to wo stock-value total se exclude ho jaata hai aur galat number ki jagah 'missing rate' note aata hai. Kisi branch ke liye MIS kabhi run nahi hua to uska score dash dikhata hai, invented number nahi. Prime Cost % par bhi dash tooltip reason ke saath dikhta hai, kabhi fake N/A ya zero nahi."
    }
  },
  {
    "module": "REPORTS",
    "route": "/reports",
    "icon": "📑",
    "cat": "frontend",
    "status": "live",
    "title": "Reports",
    "short": "7 report cards, each built from real saved records — but each one needs its OWN separate access, not just 'Reports'.",
    "what": "There are 7 different reports here, and a common surprise: having REPORTS access alone only unlocks 2 of them (Sales Trend, Food Cost). The other 5 each need their OWN specific access as well — MIS Scorecard needs MIS_PERFORMANCE, Inventory Variance and End-of-Day Stock & Reorder need INVENTORY, Aggregator Reconciliation needs AGGREGATOR_RECON. If you're missing one, that card just shows 'Requires X access' instead of data.\n\nWhat each one actually shows: Sales Trend reads real POS sales. MIS Scorecard reads saved performance snapshots. Food Cost shows TWO numbers side by side on purpose — an ESTIMATE using today's recipe and prices, and a separate 'Actual (Posted)' % that is the real historical cost captured at the moment each order was actually sold. The Actual column only appears once every single completed order in that period was fully priced — if even one order is missing a cost, the system shows a blank with a reason rather than quietly underselling the real number. Inventory Variance reads real stock counts. Cash Reconciliation reads actual shift-closing records. Aggregator Reconciliation reads saved settlement orders. End-of-Day Stock & Reorder builds a fresh raw+prepared-stock snapshot per branch/date that can be sent on to Head Office.",
    "how": [
      "Open a report card. Four of the seven (Inventory Variance, End-of-Day Stock & Reorder, MIS Scorecard, Aggregator Reconciliation) need their own separate access beyond plain REPORTS — pick a branch you're allowed to see.",
      "Set the date range the report offers (Days, Month, or From/To) and review the rows along with any 'excluded/missing data' notes.",
      "On Food Cost specifically, compare the Estimated % (today's rates) against the Actual (Posted) % — the Actual column stays blank with a reason if even one order that period wasn't fully costed, it is never shown as a misleading 0%.",
      "Click Export CSV to download exactly the rows you're looking at on screen; Food Cost also has a branch-summary export, and End-of-Day Stock & Reorder can be Generated/Regenerated and then Submitted to HO."
    ],
    "example": "Example: Food Cost shows the quantity sold and today's recipe-cost estimate for each dish, plus a separate Actual (Posted) column captured at the moment of each real sale. If a recipe or vendor rate is missing anywhere in the period, the report tells you exactly why rather than silently showing a lower cost than reality. Someone with only REPORTS access (no INVENTORY/MIS_PERFORMANCE/AGGREGATOR_RECON) sees 'Requires X access' on the other 4 cards instead of data.",
    "hinglish": {
      "title": "Reports",
      "short": "7 report cards, sab real saved records se bante hain — par har ek ko APNA alag access chahiye, sirf 'Reports' kaafi nahi.",
      "what": "Yahan 7 alag reports hain, aur ek common surprise: sirf REPORTS access se sirf 2 (Sales Trend, Food Cost) unlock hote hain. Baaki 5 ko apna specific access chahiye — MIS Scorecard ko MIS_PERFORMANCE, Inventory Variance aur End-of-Day Stock & Reorder ko INVENTORY, Aggregator Reconciliation ko AGGREGATOR_RECON. Agar wo nahi hai to us card par data ki jagah 'Requires X access' dikhega.\n\nHar ek actually kya dikhata hai: Sales Trend real POS sales padhta hai. MIS Scorecard saved performance snapshots padhta hai. Food Cost jaan-boojh kar 2 number saath dikhata hai — aaj ke recipe/price ka ESTIMATE, aur ek alag 'Actual (Posted)' % jo har order actually bikne ke exact waqt capture hua real historical cost hai. Actual column sirf tab dikhta hai jab us period ke har completed order ki costing poori hui ho — ek bhi order ki cost missing ho to system blank with reason dikhata hai, silently kam number nahi dikhata. Inventory Variance real stock counts padhta hai. Cash Reconciliation actual shift-closing records padhta hai. Aggregator Reconciliation saved settlement orders padhta hai. End-of-Day Stock & Reorder har branch/date ke liye raw+prepared-stock ka naya snapshot banata hai jo Head Office ko bheja ja sakta hai.",
      "how": [
        "Report card kholo. 7 mein se 4 (Inventory Variance, End-of-Day Stock & Reorder, MIS Scorecard, Aggregator Reconciliation) ko plain REPORTS se zyada apna alag access chahiye — permitted branch chuno.",
        "Report jo date range deta hai wahi set karo (Days, Month, ya From/To) aur rows plus koi 'excluded/missing data' notes dekho.",
        "Food Cost mein specifically Estimated % (aaj ke rates) ko Actual (Posted) % se compare karo — us period ka ek bhi order fully cost nahi hua ho to Actual column blank with reason dikhega, kabhi misleading 0% nahi.",
        "Export CSV click karo screen par dikh rahe exact rows download karne ke liye; Food Cost ka branch-summary export bhi hai, aur End-of-Day Stock & Reorder ko Generate/Regenerate karke Submit to HO kiya ja sakta hai."
      ],
      "example": "Example: Food Cost har dish ke liye becha gaya quantity aur aaj ke recipe-cost estimate ke saath, ek alag Actual (Posted) column dikhata hai jo har real sale ke exact waqt capture hua. Period mein kahin recipe ya vendor rate missing ho to report exactly bata deti hai kyun, silently real se kam cost nahi dikhati. Jiske paas sirf REPORTS access ho (INVENTORY/MIS_PERFORMANCE/AGGREGATOR_RECON nahi), use baaki 4 cards par data ki jagah 'Requires X access' dikhega."
    }
  },
  {
    "module": "MIS_PERFORMANCE",
    "route": "/performance",
    "icon": "🏆",
    "cat": "frontend",
    "status": "live",
    "title": "MIS Leaderboard",
    "short": "A saved score ranking every branch, based only on real recorded work — never an employee's personal rating.",
    "what": "This page ranks branches against each other using 4 real things that actually happened: completed recurring tasks, completed one-time delegated tasks, night cash-variance records, and closed shifts — weighted 40/30/20/10 by default. If a branch is missing one of these (say it has no closed-shift data for the period), that piece is simply left out and the remaining weights are scaled back up to still add up to 100% — a missing piece is never counted as a zero score. A branch with genuinely no measurable data for the whole period is skipped entirely rather than shown an unfair score.\n\nImportant: this is a saved BRANCH-level snapshot for a chosen time period, not a live number, not an individual employee's personal rating, and not something that updates automatically on a schedule — someone with the right access has to click Compute MIS to generate or refresh it.",
    "how": [
      "Pick a Period start and Period end — the window can be at most 31 days.",
      "If you're the Owner or a Central Store Manager, click Compute MIS to save (or recompute) the ranking for that period. Anyone else with viewing access just sees whatever was last saved.",
      "Before trusting the ranking, check each branch's On Time, Delay, Not Done and Components used columns — 'Components used' tells you how many of the 4 pieces actually had real data for that branch in that period.",
      "Click Export CSV to download exactly the scores currently on screen."
    ],
    "example": "Example: if only recurring-task and delegation data exists for a branch in that period (the other 2 pieces have no data), the weights for those two automatically become 40/70 and 30/70 instead of 40/30 — the missing night-variance and shift pieces are left out of the score entirely, never counted as a zero.",
    "hinglish": {
      "title": "MIS Leaderboard",
      "short": "Saari branches ko real recorded kaam ke aadhar par ek saved score se rank karta hai — kisi employee ki personal rating nahi.",
      "what": "Ye page branches ko ek doosre ke against rank karta hai 4 real hui hui cheezon ke aadhar par: complete hue recurring tasks, complete hue one-time delegated tasks, raat ke cash-variance records, aur closed shifts — default 40/30/20/10 weight ke saath. Agar kisi branch mein inme se koi ek missing ho (jaise us period mein koi closed-shift data nahi hai), to wo piece simply chhoda jaata hai aur baaki weights badhaa ke phir se 100% bana diye jaate hain — missing piece ko kabhi zero score nahi gina jaata. Jis branch ka poore period mein genuinely koi measurable data hi nahi hai, use poori tarah skip kiya jaata hai, unfair score nahi diya jaata.\n\nZaroori baat: ye ek chuna gaya time period ke liye saved BRANCH-level snapshot hai, live number nahi, kisi individual employee ki personal rating nahi, aur automatically schedule par update nahi hota — right access wale ko Compute MIS click karna padta hai use banane ya refresh karne ke liye.",
      "how": [
        "Period start aur Period end chuno — window maximum 31 din ka ho sakta hai.",
        "Agar aap Owner ya Central Store Manager ho, Compute MIS click karo us period ka ranking save (ya recompute) karne ke liye. Baaki viewing-access wale jo last saved hua wahi dekhte hain.",
        "Ranking par bharosa karne se pehle, har branch ke On Time, Delay, Not Done aur Components used columns check karo — 'Components used' batata hai us period mein us branch ke liye 4 piece mein se kitne mein actually real data tha.",
        "Export CSV click karo screen par abhi dikh rahe scores download karne ke liye."
      ],
      "example": "Example: agar kisi branch ke us period mein sirf recurring-task aur delegation data hai (baaki 2 piece mein data nahi), to un dono ke weights automatically 40/30 ki jagah 40/70 aur 30/70 ho jaate hain — missing night-variance aur shift piece score se poori tarah bahar reh jaate hain, kabhi zero nahi ginte."
    }
  },
  {
    "module": "TASKS_DELEGATION",
    "route": "/tasks",
    "icon": "✅",
    "cat": "frontend",
    "status": "live",
    "title": "Tasks & Checklists",
    "short": "Recurring checklists and one-off assigned tasks, with a required photo and a bit of smart escalation.",
    "what": "This page handles two kinds of work:\n1) RECURRING checklists (e.g. 'Clean fridge, every day') — you set a doer, how often, and a time, and the system generates a fresh occurrence each cycle automatically.\n2) One-time DELEGATED tasks (e.g. 'Fix the AC today by 5pm') — you pick someone from your own branch, set a priority and a deadline.\n\nSelecting a doer only ever picks someone already in your own branch's staff list — having this access never lets you manage users or see anyone's private details.\n\nThe biggest real rule here: finishing a ONE-TIME delegated task now REQUIRES taking an actual photo with the camera right there — you cannot type a note instead, and you cannot submit without one. The photo is genuinely checked and saved (not just a filename) on the app's own private server storage. The system also tries to capture your location to check you're actually near the branch, but if GPS is denied or unavailable, it still lets you finish the task — it just honestly records 'location not available' instead of faking a pass or a fail.\n\nBehind the scenes, an automated job (not anything a human clicks) creates each day's recurring occurrence, and marks anything more than 30 minutes late as OVERDUE. That same automated job can also send real WhatsApp messages — a reminder to whoever the task is assigned to, and an escalation to branch managers/the Owner if it's overdue — but only if that's switched on in settings and the person has a phone number on file.\n\nOne more thing: on almost every module page in this app (POS, Inventory, Kitchen, Warehouse, Purchase, Accounts, Workforce, and more), you'll see a small 'Pending work' widget showing your own task count plus other pending items relevant to that page — it's the same real task data as this page, just surfaced everywhere so you don't have to keep switching screens to remember what's due.",
    "how": [
      "Click New Recurring / Checklist to set up a repeating task: title, a doer from the dropdown, how often, and the time it's due each cycle.",
      "Click Delegate Task for a one-off job: pick a doer from your branch, set priority and a due time.",
      "To finish a one-time delegated task, click Mark Done — the button stays disabled until you actually attach a camera photo. Your location is captured if possible for a quick check, but a denied or missing location never blocks you from finishing.",
      "You don't need to click anything for recurring occurrences to appear or go OVERDUE — an automated job handles that every day, and also sends the WhatsApp reminder/escalation messages if that setting is turned on."
    ],
    "example": "Example: you delegate 'Clean fridge' to someone on your team. When they click Mark Done, the button won't let them submit until they attach a real photo — if their phone's location is off, the task still completes, just marked 'location not available'. The DONE status and photo are saved and viewable later via View evidence. Meanwhile a DAILY recurring 'Mop floor' checklist shows up again automatically the next day, and flips to OVERDUE on its own if it's 30+ minutes late and still not done.",
    "hinglish": {
      "title": "Tasks & Checklists",
      "short": "Recurring checklists aur one-off assigned tasks, mandatory photo aur thodi smart escalation ke saath.",
      "what": "Ye page 2 tarah ka kaam handle karta hai:\n1) RECURRING checklists (jaise 'Fridge saaf karo, har din') — aap doer, kitni baar, aur ek time set karte ho, system khud har cycle mein naya occurrence bana deta hai.\n2) One-time DELEGATED tasks (jaise 'AC aaj 5 baje tak theek karo') — aap apni branch ke kisi staff ko chunte ho, priority aur deadline set karte ho.\n\nDoer select karna hamesha sirf aapki apni branch ke staff list mein se hota hai — ye access hone se aap kabhi users manage ya kisi ki private details nahi dekh sakte.\n\nYahan ka sabse zaroori rule: ONE-TIME delegated task finish karne ke liye ab actual camera photo wahi uss waqt lena ZAROORI hai — note type nahi kar sakte, aur bina photo submit nahi ho sakta. Photo genuinely check hoti hai aur save hoti hai (sirf filename nahi) app ke apne private server storage par. System aapki location bhi capture karne ki koshish karta hai check karne ke liye ki aap branch ke paas ho, lekin GPS deny ya unavailable ho to bhi task finish karne deta hai — ye honestly 'location not available' record karta hai, fake pass ya fail nahi karta.\n\nPeeche, ek automated job (koi insaan click nahi karta) har din ka recurring occurrence banata hai, aur 30 minute se zyada late ko OVERDUE mark karta hai. Wahi automated job real WhatsApp messages bhi bhej sakta hai — jisko task assign hua use reminder, aur agar overdue ho to branch managers/Owner ko escalation — lekin sirf tab jab settings mein ye on ho aur us insaan ka phone number file mein ho.\n\nEk aur baat: app ke almost har module page par (POS, Inventory, Kitchen, Warehouse, Purchase, Accounts, Workforce, aur bhi), aapko ek chhota 'Pending work' widget dikhega jo aapka apna task count aur us page se related baaki pending items dikhata hai — ye isi page ka real task data hai, sirf sabhi jagah dikhaya jaata hai taaki aapko kya due hai yaad rakhne ke liye baar-baar screen switch na karni pade.",
      "how": [
        "New Recurring / Checklist click karo repeating task set karne ke liye: title, dropdown se doer, kitni baar, aur har cycle mein due hone ka time.",
        "Delegate Task click karo one-off job ke liye: apni branch se doer chuno, priority aur due time set karo.",
        "One-time delegated task finish karne ke liye Mark Done click karo — jab tak aap actually camera photo attach na karo, button disabled rehta hai. Aapki location bhi capture hoti hai possible ho to quick check ke liye, lekin deny ya missing location aapko finish karne se kabhi nahi rokti.",
        "Recurring occurrence dikhne ya OVERDUE hone ke liye aapko kuch click nahi karna — ek automated job ye roz khud karta hai, aur setting on ho to WhatsApp reminder/escalation messages bhi bhej deta hai."
      ],
      "example": "Example: aap apni team ke kisi member ko 'Fridge saaf karo' delegate karte ho. Jab wo Mark Done click karega, button use submit nahi hone dega jab tak wo real photo attach na kare — agar uska phone location off hai, task phir bhi complete hoti hai, sirf 'location not available' mark hoti hai. DONE status aur photo save hoti hai aur baad mein View evidence se dekhi ja sakti hai. Isi beech ek DAILY recurring 'Floor mop karo' checklist agle din automatically dobara dikhti hai, aur agar 30+ minute late ho aur abhi tak na hui ho to khud OVERDUE ho jaati hai."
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
    "short": "A branch says 'I need this material' here. The actual buying from vendors happens in Warehouse & Transfers.",
    "what": "Think of this screen as a request form, not a buying counter. A branch uses it to say 'I need 20kg Rice' — that request is called an Indent. This screen can only create and track that request; it can never buy anything from a vendor, receive goods, or pay a bill by itself.\n\nWhat happens to an Indent, step by step: a branch manager raises it (status DRAFT), submits it for approval (status PENDING_APPROVAL), and the Owner approves or rejects it. Sometimes the system itself forces Owner approval even for a routine request — for example if the quantity is a big jump above what that branch normally orders. Once APPROVED, the real buying and dispatching happens elsewhere (Central Warehouse or Base Kitchen, under Warehouse & Transfers) — this screen then just shows a read-only progress bar: how much of the approved quantity has actually been received, is on its way, or is still short.\n\n(Technical note: branch-level vendor Purchase Orders, GRN, Quality Check, vendor returns, vendor invoices and 3-way match used to live on this exact page and are now RETIRED (they return 410 Gone if called) — every real vendor transaction (onboarding a vendor, Purchase Request, PO, bill, Receive, Quality, Invoice, 3-way match, Payment, and any refund/credit claim on a failed delivery) now happens only under Warehouse & Transfers' own Purchase tab, never here.)",
    "how": [
      "Click Raise Indent. Pick the branch, add 1 to 50 lines (each line is one raw material OR one Semi-FG/PREPARED item with a quantity), and submit — this saves it as a DRAFT, nothing is sent anywhere yet.",
      "Click Submit for Approval on that DRAFT — it moves to PENDING_APPROVAL and the Owner is notified.",
      "The Owner (or an automatic check, if the quantity spikes far above that branch's usual pattern) clicks Approve or Reject. A routed-to-Owner Indent also sends a WhatsApp ping to the Owner and to any branch user with Indent-approval access.",
      "Once APPROVED, click the Indent's fulfillment row to expand it and see exact progress per line: quantity received, quantity still in transit, and any shortfall — this is read-only here; the actual dispatch is done from Warehouse & Transfers (Central Warehouse or Base Kitchen), which is also where real vendor buying, receiving, quality checks and payment now happen."
    ],
    "example": "Example: a branch raises an Indent for 20kg Rice. That is 40% more than its usual 30-day average, so the system forces Owner approval even though the branch manager already approved it. Once the Owner approves, Central Warehouse dispatches 20kg against it from Warehouse & Transfers — back on this page, the fulfillment row updates to '20/20 kg received' once the branch confirms receipt. No vendor, Purchase Order, bill or GRN is ever created from this page — that all happens under Warehouse & Transfers.",
    "hinglish": {
      "title": "Purchase & GRN",
      "short": "Branch yahan 'mujhe ye material chahiye' bolti hai. Asli vendor se khareedna Warehouse & Transfers mein hota hai.",
      "what": "Ye screen ek request form hai, buying counter nahi. Branch yahan bolti hai 'mujhe 20kg Rice chahiye' — is request ko Indent kehte hain. Ye screen sirf ye request bana aur track kar sakta hai; isse kabhi vendor se kharidna, saaman receive karna ya bill pay karna nahi hota.\n\nIndent ke saath step by step kya hota hai: branch manager usko raise karta hai (status DRAFT), approval ke liye submit karta hai (status PENDING_APPROVAL), aur Owner approve ya reject karta hai. Kabhi-kabhi system khud ek routine request ko bhi Owner approval ke liye force kar deta hai — jaise agar quantity branch ke normal order se bahut zyada ho. APPROVED hone ke baad, asli buying aur dispatching kahin aur hoti hai (Central Warehouse ya Base Kitchen, Warehouse & Transfers ke andar) — ye screen phir sirf read-only progress bar dikhata hai: approved quantity mein se kitna actually receive hua, kitna raaste mein hai, ya kitna kam hai.\n\n(Technical note: branch-level vendor Purchase Order, GRN, Quality Check, vendor returns, vendor invoice aur 3-way match pehle isi page par hote the, ab RETIRED hain (call karne par 410 Gone aata hai) — har real vendor transaction (vendor onboarding, Purchase Request, PO, bill, Receive, Quality, Invoice, 3-way match, Payment, aur failed delivery par koi refund/credit claim) ab sirf Warehouse & Transfers ke apne Purchase tab mein hoti hai, yahan kabhi nahi.)",
      "how": [
        "Raise Indent click karo. Branch chuno, 1 se 50 lines add karo (har line ek raw material YA ek Semi-FG/PREPARED item aur uski quantity), aur submit karo — ye DRAFT ki tarah save hota hai, abhi kahin nahi jaata.",
        "Us DRAFT par Submit for Approval click karo — ye PENDING_APPROVAL ho jaata hai aur Owner ko notify hota hai.",
        "Owner (ya ek automatic check, agar quantity branch ke usual pattern se bahut zyada ho) Approve ya Reject click karta hai. Owner ko route hone wali Indent par Owner aur Indent-approval access wale branch user ko bhi WhatsApp ping jaata hai.",
        "APPROVED hone ke baad, Indent ki fulfillment row click karo, expand hoke exact per-line progress dikhegi: kitni quantity receive hui, kitni abhi transit mein hai, aur koi shortfall — ye yahan read-only hai; asli dispatch Warehouse & Transfers (Central Warehouse ya Base Kitchen) se hota hai, jahan ab real vendor buying, receiving, quality check aur payment bhi hoti hai."
      ],
      "example": "Example: branch 20kg Rice ka Indent raise karti hai. Ye uske usual 30-din average se 40% zyada hai, isliye system Owner approval force karta hai, branch manager ke approve karne ke bawajood. Owner approve karte hi Central Warehouse Warehouse & Transfers se uske against 20kg dispatch karta hai — wapas is page par, fulfillment row '20/20 kg received' update hoti hai jab branch receive confirm kare. Is page se kabhi vendor, Purchase Order, bill ya GRN nahi banta — wo sab Warehouse & Transfers mein hota hai."
    }
  },
  {
    "module": "POS_CASHIER",
    "route": "/pos",
    "icon": "💳",
    "cat": "frontend",
    "status": "live",
    "title": "POS / Cashier",
    "short": "Billing counter: take the order, send it to kitchen/bar, collect payment, print the bill.",
    "what": "This is the billing counter. What happens here depends on how your branch is set up.\n\n1) FAST FOOD branches (counter service, pay-first): the customer orders and pays immediately, like any quick-service counter. Click New Order, add items, click Confirm Order to see the bill preview, then click Payment Received once the money is actually in hand — only then is the final printable bill created and stock reduced.\n\n2) DINE-IN / BAR branches (order-first, pay-later): a table orders, the kitchen/bar gets a ticket (just the item name and quantity — NO price, so kitchen/bar staff never see money), and the table's bill stays OPEN. The table can keep ordering more food — each new round only adds to the same open bill, it never re-charges what was already ordered. Only when the guests ask for the final bill does the Cashier open that table and click Settle order to actually collect payment and print the receipt.\n\nIn both cases, the moment an order is confirmed, the system checks real stock — raw ingredients plus any Semi-FG (like a pre-made gravy or sauce) that has already been cooked in Base Kitchen. If there isn't enough stock, the WHOLE order is rejected — it never sells half an order or lets stock go negative.\n\nEvery branch has 2 separate billing counters, so two cashiers can bill at the same time without clashing. A bill can also show its total in a second currency (like USD) at today's locked rate, next to the normal TZS total. After a sale, the system can send the customer a WhatsApp 'Thank You' message if their phone number was captured. Every printed bill (called a Proforma before payment, Final after payment) is saved forever exactly as it was created — reprinting it a hundred times later never changes a single number, never touches stock again, and never charges the customer again.\n\nThere is also a privacy feature only the Owner can use: Owner-only visibility. The Owner can mark one specific order Owner-only by typing a reason (3-500 characters) — this is kept in a permanent audit history forever and can be undone later. After that, every other staff member, including an accountant who has OFFICIAL_SALES_REPORTS access, only sees the normal, filtered, visible totals for that order; only the Owner sees the real, actual, private figure. This is ONLY about who can SEE the number on a screen — it never cancels the sale, never reverses stock, and never removes it from any official record: a proper OFFICIAL_SALES_REPORTS export (like the VAT Summary) still shows the real actual figures, and any bill already printed before hiding stays exactly as printed. This whole screen runs on real saved database data, never a demo or mock preview.\n\n(Technical note, for reference: this proforma/final-document feature is internally called GAP-025, with its own separate production release status from the rest of billing. Before payment a bill is saved as a PROFORMA; after payment it becomes FINAL — both use permanent PF-/INV- branch-numbered sequences. The document carries the seller's TIN and VRN, shown as unverified since there's no real TRA/EFD tax-authority integration yet, which is exactly why every bill says 'INTERNAL SALES DOCUMENT — NOT A FISCAL RECEIPT.' A branch that hasn't configured shifts yet still uses the legacy POS flow and can still bill with POS_CASHIER access. Every saved bill is a frozen snapshot of stock, price and tax at that exact moment, never recalculated later.)",
    "how": [
      "Open POS / Cashier. You need POS_CASHIER access for your branch.",
      "If no shift is running yet, click Start Shift (ask Owner/Admin to set up shift timings first if this button never appears — branches without shift timings set up still use the legacy POS flow and can bill normally, but cannot do a real end-of-day close until shifts are configured). If the previous cashier's shift handover is shown as PENDING, click Accept Handover first — you cannot bill anything until you do.",
      "Click New Order. Pick the channel (Dine-in / Takeaway / Delivery), pick a counter (1 or 2), add the items the customer wants, and pick how they will pay.",
      "FAST FOOD branch: click Confirm Order — a bill preview pops up. Once the customer actually hands over the money, click Payment Received. This is the moment the bill is finalised and stock goes down.",
      "DINE-IN / BAR branch: click Confirm Order — this sends the Kitchen ticket (KOT) and/or Bar ticket (BOT) with just item names and quantities, and opens the table's bill. If the table orders more later, open the same table and click Add items — this only bills the NEW items, the earlier items are never re-billed.",
      "When a Dine-in/Bar table is ready to pay, go to Tables & Service, open that table's card, and click Settle order — this is the only moment payment and the printed receipt actually happen for that table. You can add a Discount here (you must type a reason) and split the bill into 2 to 6 equal parts if the table wants separate bills.",
      "To see or reprint any past bill, open Proforma / Final document history, find the bill, and click View / print document. This only re-opens and re-prints the exact same saved bill — it can never change a number, charge again, or touch stock again, no matter how many times you do it.",
      "If a click seems to have failed (screen froze, no confirmation shown), do NOT click Confirm/Payment Received/Settle again and risk charging twice. The screen will instead offer Replay exact request — this safely checks what actually happened without creating a duplicate charge.",
      "Optional: pick a second currency (set up by the Owner in Currency Rates) to also show the bill's total in USD or another currency, locked at that day's rate.",
      "Optional, Owner-only: Offer Alert sends a WhatsApp promotional message to every customer whose phone number was captured on a past order; you can review the list of recipients before sending."
    ],
    "example": "Example (Fast Food): customer orders 2 Chicken Burgers at Counter 1, pays cash. Cashier clicks Confirm Order (preview shows the TSh total incl. VAT), customer hands over cash, cashier clicks Payment Received — the bill prints and the burger ingredients' stock goes down immediately.\nExample (Dine-in): Table 5 orders a starter first (Confirm Order → KOT sent to kitchen, bill stays open), then 20 minutes later orders a main course (Add items → only the main course is billed, the starter is not re-billed). When they ask for the check, the cashier opens Table 5 and clicks Settle order — that is the only moment payment is taken for the whole table.",
    "hinglish": {
      "title": "POS / Cashier",
      "short": "Billing counter: order lo, kitchen/bar ko bhejo, payment lo, bill print karo.",
      "what": "Ye billing counter hai. Yahan kya hota hai ye depend karta hai ki branch kaise set up hai.\n\n1) FAST FOOD branch (counter service, pehle payment): customer order karta hai aur turant pay karta hai, jaise koi quick-service counter. New Order click karo, items add karo, Confirm Order click karo to bill preview dikhega, phir jab paisa actually haath mein aa jaaye to Payment Received click karo — tabhi final printable bill banta hai aur stock kam hota hai.\n\n2) DINE-IN / BAR branch (pehle order, baad mein payment): table order karta hai, kitchen/bar ko ek ticket milta hai (sirf item ka naam aur quantity — price NAHI, taaki kitchen/bar staff ko kabhi paisa na dikhe), aur table ka bill OPEN rehta hai. Table aur bhi order kar sakta hai — har naya round sirf usi open bill mein add hota hai, pehle wala kabhi dobara charge nahi hota. Jab guests final bill maangte hain tabhi Cashier us table ko khol ke Settle order click karta hai, jo actually payment leta hai aur receipt print karta hai.\n\nDono case mein, order confirm hote hi system real stock check karta hai — raw ingredients plus jo Semi-FG (jaise pehle se bani gravy ya sauce) Base Kitchen mein pehle se ban chuki hai. Agar stock kam ho to POORA order reject ho jaata hai — kabhi aadha order nahi becha jaata, stock kabhi negative nahi jaata.\n\nHar branch mein 2 alag billing counters hain, taaki do cashier ek saath bill kar sakein bina takraye. Bill apna total ek second currency (jaise USD) mein bhi dikha sakta hai, aaj ke locked rate par, normal TZS total ke saath. Sale ke baad, agar customer ka phone number capture hua ho to system WhatsApp par 'Thank You' message bhej sakta hai. Har printed bill (payment se pehle Proforma, payment ke baad Final) hamesha ke liye exactly wahi saved rehta hai jo banaa tha — usko 100 baar reprint karne se bhi koi number nahi badalta, stock kabhi dobara nahi chhuta, aur customer se dobara paisa kabhi nahi liya jaata.\n\nEk privacy feature bhi hai jo sirf Owner use kar sakta hai: Owner-only visibility. Owner kisi ek specific order ko Owner-only mark kar sakta hai, ek reason type karke (3-500 characters) — ye hamesha ke liye audit history mein save hota hai aur baad mein undo bhi ho sakta hai. Uske baad, baaki sabhi staff, including woh accountant jiske paas OFFICIAL_SALES_REPORTS access hai, us order ke liye sirf normal, filtered, visible totals dekhte hain; sirf Owner asli, actual, private figure dekh sakta hai. Ye SIRF ye control karta hai ki number screen par kaun DEKH sakta hai — isse sale kabhi cancel nahi hoti, stock kabhi reverse nahi hota, aur ye kisi official record se kabhi remove nahi hota: ek proper OFFICIAL_SALES_REPORTS export (jaise VAT Summary) tab bhi real actual figures dikhata hai, aur hide karne se pehle print hua koi bill waisa hi rehta hai jaisa print hua tha. Ye poora screen real saved database data par chalta hai, kabhi demo ya mock preview nahi.\n\n(Technical note, reference ke liye: ye proforma/final-document feature internally GAP-025 kehlata hai, baaki billing se alag apna production release status rakhta hai. Payment se pehle bill PROFORMA ki tarah save hota hai; payment ke baad FINAL ban jaata hai — dono permanent PF-/INV- branch-numbered sequences use karte hain. Document seller ka TIN aur VRN carry karta hai, unverified dikhaya jaata hai kyunki abhi real TRA/EFD tax-authority integration nahi hai, isi wajah se har bill 'INTERNAL SALES DOCUMENT — NOT A FISCAL RECEIPT' likhta hai. Jin branch mein shift set nahi hai wahan legacy POS flow chalta hai aur POS_CASHIER access se bill ban sakta hai. Har saved bill us exact moment ka stock, price aur tax ka frozen snapshot hai, baad mein kabhi recalculate nahi hota.)",
      "how": [
        "POS / Cashier kholo. Iske liye apni branch ka POS_CASHIER access chahiye.",
        "Agar shift abhi chal nahi rahi to Start Shift click karo (ye button na dikhe to pehle Owner/Admin se shift timing set karwao — jin branches mein shift timing set nahi hai wahan legacy POS flow chalta hai, bill normally ban sakta hai, lekin shift set hone tak real end-of-day close nahi ho sakta). Agar pichle cashier ka handover PENDING dikh raha ho, to pehle Accept Handover click karo — jab tak ye na karo, kuch bill nahi kar paoge.",
        "New Order click karo. Channel chuno (Dine-in / Takeaway / Delivery), counter chuno (1 ya 2), customer ke items add karo, aur payment ka tarika chuno.",
        "FAST FOOD branch: Confirm Order click karo — bill preview khulega. Jab customer actually paisa de de, Payment Received click karo. Isi waqt bill final hota hai aur stock kam hota hai.",
        "DINE-IN / BAR branch: Confirm Order click karo — isse Kitchen ticket (KOT) aur/ya Bar ticket (BOT) jaata hai jisme sirf item ka naam aur quantity hai, aur table ka bill khul jaata hai. Baad mein table aur order kare to wahi table khol ke Add items click karo — isse sirf NAYE items bill hote hain, purane items dobara bill nahi hote.",
        "Jab Dine-in/Bar table pay karne ko ready ho, to Tables & Service mein jaao, us table ka card kholo, aur Settle order click karo — isi waqt us table ke liye actual payment aur printed receipt hoti hai. Yahan Discount add kar sakte ho (reason type karna zaroori hai) aur agar table alag-alag bill maange to 2 se 6 equal parts mein bill split kar sakte ho.",
        "Koi purana bill dekhna ya reprint karna ho to Proforma / Final document history kholo, bill dhundo, View / print document click karo. Isse sirf wahi exact saved bill dobara khulta/print hota hai — kabhi koi number nahi badalta, dobara charge nahi hota, stock dobara nahi chhuta, kitni baar bhi karo.",
        "Agar koi click fail lagi (screen atak gayi, kuch confirm nahi dikha), to Confirm/Payment Received/Settle dobara click MAT karo — double charge ho sakta hai. Iske bajaye screen par Replay exact request milega — ye safely check karta hai ki actually kya hua, bina dobara charge kiye.",
        "Optional: second currency chuno (Owner ne Currency Rates mein set ki ho) taaki bill ka total USD ya kisi aur currency mein bhi dikhe, us din ke locked rate par.",
        "Optional, Owner-only: Offer Alert har us customer ko WhatsApp promotional message bhejta hai jiska phone number kisi purane order mein capture hua ho; bhejne se pehle recipients ki list review kar sakte ho."
      ],
      "example": "Example (Fast Food): customer Counter 1 par 2 Chicken Burger order karta hai, cash se pay karta hai. Cashier Confirm Order click karta hai (preview mein VAT samet TSh total dikhta hai), customer cash deta hai, cashier Payment Received click karta hai — bill print hota hai aur burger ke ingredients ka stock turant kam hota hai.\nExample (Dine-in): Table 5 pehle starter order karta hai (Confirm Order → KOT kitchen ko jaata hai, bill open rehta hai), phir 20 minute baad main course order karta hai (Add items → sirf main course bill hota hai, starter dobara bill nahi hota). Jab wo bill maangte hain, cashier Table 5 khol ke Settle order click karta hai — wahi poore table ke liye payment lene ka ek matra moment hota hai."
    }
  },
  {
    "module": "POS_WAITER",
    "route": "/waiter",
    "icon": "🧑‍🍳",
    "cat": "frontend",
    "status": "live",
    "title": "Waiter — Take Order",
    "short": "For Dine-in/Bar branches only: pick a table, add items, send to kitchen/bar — no payment here.",
    "what": "This screen only exists for Dine-in / Bar branches. A Fast Food (counter-service) branch doesn't use this at all — opening it just shows a short notice, because orders there are taken directly at POS / Cashier.\n\nWhat a Waiter actually does here, step by step: pick a table (or open an already-running table to add more food to it), tap the dishes the guest wants from a picture-tile menu, and send it — that's it. No money is ever touched on this screen. Sending the order creates a kitchen ticket and/or bar ticket (just dish name and quantity, no price) and the Waiter can immediately see it move through Sent to kitchen → Preparing → Ready to serve on a live board below. Once food actually reaches the table, the Waiter taps Mark served. When the guests are ready for the bill, the Waiter taps Send for Billing — this is only a signal flag that tells the Cashier 'this table is ready to pay', it does NOT create a bill or take any money; the Cashier still has to go to POS and actually settle it. If the table orders more food after that flag is raised, the flag clears automatically — it only comes back if the Waiter raises it again.\n\nCustomer name and mobile number are optional when opening a table. If a real mobile number is typed in, that customer is automatically signed up for Rewards points once the Cashier later settles the bill — the Waiter doesn't need to do anything extra for that.",
    "how": [
      "Open Waiter — Take Order. You need POS_WAITER (or POS_CASHIER, which can also use this screen) access, on a Dine-in/Bar branch.",
      "To start a new table: pick — New table —, type the table number (e.g. T-5), and optionally the customer's name and mobile number.",
      "To add more food to a table that is already running: pick that table from the dropdown instead of — New table —.",
      "Tap the dishes the guest wants (each is a picture tile if a photo was uploaded in Menu & BOM) and the quantity, then tap Send to Kitchen. This is the only button that actually creates the kitchen/bar ticket and reduces stock — picking items alone changes nothing until you tap this.",
      "Watch the live board below: each ticket shows Sent to kitchen, then Preparing, then Ready to serve.",
      "Once you have actually carried the food to the table, tap Mark served on that ticket.",
      "When the guests ask for the bill, tap Send for Billing. This does not create a bill — it only flags the table for the Cashier, who will see 'Ready for billing' at POS / Cashier and does the actual billing there."
    ],
    "example": "Example: Waiter opens Table 5 (customer name optional), taps 2× Chicken Biryani, taps Send to Kitchen. The board shows the ticket moving Sent to kitchen → Preparing → Ready to serve. The Waiter carries the food over and taps Mark served. Later the guests ask for the check — the Waiter taps Send for Billing, and the Cashier now sees Table 5 flagged 'Ready for billing' on the POS screen and settles the actual payment there.",
    "hinglish": {
      "title": "Waiter — Order Lo",
      "short": "Sirf Dine-in/Bar branch ke liye: table chuno, items add karo, kitchen/bar ko bhejo — yahan payment nahi.",
      "what": "Ye screen sirf Dine-in / Bar branch ke liye hai. Fast Food (counter-service) branch isko use hi nahi karta — kholne par sirf ek chhota notice dikhta hai, kyunki wahan order seedha POS / Cashier par liya jaata hai.\n\nWaiter yahan exactly ye karta hai, step by step: table chuno (ya already-chal-rahe table ko khol ke usmein aur khana add karo), picture-tile menu se guest ke mangaye dishes tap karo, aur bhej do — bas. Is screen par kabhi paisa nahi chhuta. Order bhejne se kitchen ticket aur/ya bar ticket ban jaata hai (sirf dish ka naam aur quantity, price nahi) aur Waiter neeche live board par usse Sent to kitchen → Preparing → Ready to serve move hote dekh sakta hai. Khana actually table tak pahunchne ke baad, Waiter Mark served tap karta hai. Jab guests bill maangein, Waiter Send for Billing tap karta hai — ye sirf ek signal flag hai jo Cashier ko batata hai 'ye table pay karne ko ready hai', isse koi bill nahi banta ya paisa nahi liya jaata; Cashier ko phir bhi POS par jaake actually settle karna padta hai. Agar flag uthne ke baad table aur khana order kare, to flag automatically clear ho jaata hai — Waiter dobara uthaye tabhi wapas aata hai.\n\nNaya table khulte waqt customer ka naam aur mobile number optional hai. Agar real mobile number daala jaaye, to Cashier jab baad mein bill settle karega tab wo customer automatically Rewards points ke liye register ho jaata hai — Waiter ko iske liye kuch extra nahi karna padta.",
      "how": [
        "Waiter — Take Order kholo. Iske liye Dine-in/Bar branch par POS_WAITER (ya POS_CASHIER, jo ye screen bhi use kar sakta hai) access chahiye.",
        "Naya table shuru karne ke liye: — New table — chuno, table number likho (jaise T-5), aur chaho to customer ka naam/mobile daalo.",
        "Already chal rahe table mein aur khana add karne ke liye: — New table — ki jagah dropdown se wahi table chuno.",
        "Guest ke mangaye dishes tap karo (har dish ek picture tile hai agar Menu & BOM mein photo upload hui ho) aur quantity bharo, phir Send to Kitchen tap karo. Ye hi ek button hai jo actually kitchen/bar ticket banata hai aur stock kam karta hai — sirf items select karne se kuch nahi hota jab tak ye tap na karo.",
        "Neeche live board dekho: har ticket Sent to kitchen, phir Preparing, phir Ready to serve dikhata hai.",
        "Jab khana actually table tak le jaa chuke ho, us ticket par Mark served tap karo.",
        "Jab guests bill maangein, Send for Billing tap karo. Isse koi bill nahi banta — ye sirf Cashier ke liye table flag karta hai, jo POS / Cashier par 'Ready for billing' dekhega aur wahin actual billing karega."
      ],
      "example": "Example: Waiter Table 5 kholta hai (customer naam optional), 2× Chicken Biryani tap karta hai, Send to Kitchen tap karta hai. Board par ticket Sent to kitchen → Preparing → Ready to serve move hote dikhta hai. Waiter khana le jaata hai aur Mark served tap karta hai. Baad mein guests bill maangte hain — Waiter Send for Billing tap karta hai, aur Cashier ko POS screen par Table 5 'Ready for billing' flagged dikhta hai, jahan wo actual payment settle karta hai."
    }
  },
  {
    "module": "CASH_DROP",
    "route": "/cash-drop",
    "icon": "🔒",
    "cat": "frontend",
    "status": "live",
    "title": "Blind Cash Drop",
    "short": "Count the cash drawer honestly without seeing the 'right' answer first, then hand it over.",
    "what": "This is how a shift's cash drawer gets closed and handed to the next shift, honestly. 'Blind' means: you count the real notes and coins in the drawer FIRST, and only after you submit that count does the screen reveal what the system expected you to have. This stops anyone from just typing in whatever number matches the expected sales.\n\nWhat the system expects you to have (called 'expected cash') is: the opening cash float (if the Owner/Branch Manager recorded one for this branch's very first-ever shift) or the previous shift's accepted incoming physical cash, PLUS this shift's completed CASH sales. Card/Mobile Money/Other are just this shift's receipts, never a carried-forward drawer balance or a real bank/payment transfer.\n\nShortage or excess is simply counted minus expected. This gets saved permanently; it is never hidden or silently corrected. This CASH_DROP screen is local database functionality, not a production-live claim, and there's no 'safe withdrawal' feature — cash can never be taken out mid-shift and logged as removed; the only two ways cash leaves the count here are End Shift & Handover or Dispatch to Head Office below.\n\nThe next cashier cannot sell anything or close their own shift until they open this screen (or POS) and click Accept Handover — this forces every handover to actually be looked at and confirmed by a real person, not skipped.\n\nTwo special, less-common actions exist here too:\n1) Opening float — only for a brand-new branch's very first-ever shift: the Branch Manager or Owner can record the cash that was already sitting in the drawer before anyone sold anything, so it's not wrongly counted as 'excess' at the first close.\n2) Dispatch to Head Office — only for the branch's actual LAST shift of the business day: instead of handing over to another shift at the same branch, a Branch Manager/Owner sends the counted cash towards Head Office, optionally keeping a stated amount back as tomorrow's opening float. No new shift opens at the branch after this. The Owner/SUPER_ADMIN then separately reviews and Accepts that dispatch from a Head Office panel, recording any difference between what was sent and what was actually received.\n\nOne more thing worth knowing: Owner-only orders (orders the Owner has deliberately hidden from other staff's screens, see POS / Cashier) still count fully in this actual cash reconciliation — hiding an order from a screen never hides it from the real cash count. This is intentional: even though the indirect totals shown here can let a careful reader work out the custody of real cash, correctly accounting for every shilling always takes priority over keeping any single order's amount private.",
    "how": [
      "Open Blind Cash Drop. You need CASH_DROP access for your branch.",
      "If this is the branch's very first-ever shift, and you are a Branch Manager or Owner, you may optionally fill in Opening cash float (amount + where it came from) — for every later shift, leave this blank.",
      "If no shift is open, click Start Shift. If a handover from the previous shift is waiting, click Accept Handover first — you cannot sell or close anything until you do.",
      "At the end of the shift, physically count every note and every coin in the drawer. Type the WHOLE number of TSh10,000 / TSh5,000 / TSh2,000 / TSh1,000 / TSh500 notes you counted, and the total value of coins in shillings (not how many coins).",
      "Click End Shift & Handover. Only now does the screen reveal the expected cash and the shortage/excess — you cannot see this before you submit your count.",
      "The next cashier must open Cash Drop (or POS) and click Accept Handover before they can sell anything or close their own shift.",
      "On the branch's actual LAST shift of the day only: instead of End Shift & Handover, a Branch Manager/Owner can click Dispatch to Head Office — count the same way, optionally type an amount to keep as tomorrow's float, and the rest is sent towards Head Office. No new shift opens. The Owner/SUPER_ADMIN later opens the Head Office panel and clicks Accept to confirm what actually arrived.",
      "If a submission's result is unclear (e.g. the screen froze after you clicked End Shift & Handover), do not guess or resubmit — ask an administrator to check the saved record first."
    ],
    "example": "Example: the previous shift handed over TSh6,000 and this shift's cash sales were TSh550, so expected cash is TSh6,550. If you count TSh6,550 in the drawer, the shortage/excess is zero. Card, Mobile Money and other receipts for this shift are recorded separately — they are not drawer cash and don't affect this count.",
    "hinglish": {
      "title": "Blind Cash Drop",
      "short": "Pehle sahi jawab dekhe bina honestly cash drawer gino, phir handover karo.",
      "what": "Isse shift ka cash drawer close hota hai aur agli shift ko honestly handover hota hai. 'Blind' ka matlab: pehle aap drawer mein jo real notes/coins hain unko ginte ho, aur submit karne ke BAAD hi screen batati hai ki system ne kitna expect kiya tha. Isse koi bhi 'sahi' lagne wala number bina gine nahi likh sakta.\n\nSystem jo 'expected cash' expect karta hai wo hai: opening cash float (agar Owner/Branch Manager ne is branch ki bilkul pehli shift ke liye record kiya ho) ya previous shift ka accepted incoming physical cash, PLUS is shift ki completed CASH sales. Card/Mobile Money/Other sirf is shift ki receipts hain, carry-forward drawer balance ya real bank/payment transfer nahi.\n\nShortage ya excess simply counted minus expected hai. Ye hamesha ke liye save ho jaata hai; kabhi hide ya silently correct nahi hota. Ye CASH_DROP screen local database functionality hai, production-live claim nahi, aur yahan koi 'safe withdrawal' feature nahi hai — cash mid-shift nikaal ke 'removed' kabhi log nahi ho sakta; cash yahan se bahar jaane ke sirf 2 tarike hain — End Shift & Handover ya neeche wala Dispatch to Head Office.\n\nAgla cashier kuch bech nahi sakta ya apni shift close nahi kar sakta jab tak wo ye screen (ya POS) khol ke Accept Handover click na kare — isse har handover ko ek real insaan dekh ke confirm karta hai, skip nahi hota.\n\nDo special, kam-use hone wale actions bhi yahan hain:\n1) Opening float — sirf nayi branch ki bilkul pehli shift ke liye: Branch Manager ya Owner wo cash record kar sakta hai jo kisi ne bechna shuru karne se pehle hi drawer mein pada tha, taaki pehli close par galti se 'excess' na gina jaaye.\n2) Dispatch to Head Office — sirf branch ki business day ki asli AAKHRI shift ke liye: wahi branch ki agli shift ko handover karne ke bajaye, Branch Manager/Owner counted cash Head Office ki taraf bhej deta hai, optional ek amount kal ke opening float ke liye rakh ke. Iske baad branch mein koi nayi shift nahi khulti. Owner/SUPER_ADMIN baad mein Head Office panel se alag se review+Accept karta hai, aur bheja gaya vs actually mila cash ka farak record karta hai.\n\nEk aur baat jaan lo: Owner-only orders (wo orders jo Owner ne jaan-boojh kar baaki staff ki screen se hide kiye hain, dekho POS / Cashier) phir bhi is actual cash reconciliation mein poori tarah count hoti hain — screen se order hide karna real cash count se kabhi hide nahi karta. Ye intentional hai: yahan dikhne wale indirect totals se koi dhyan se dekhne wala real cash ki custody samajh sakta hai, lekin har shilling ka sahi account rakhna kisi ek order ka amount private rakhne se zyada zaroori hai.",
      "how": [
        "Blind Cash Drop kholo. Iske liye apni branch ka CASH_DROP access chahiye.",
        "Agar ye branch ki bilkul pehli shift hai, aur aap Branch Manager ya Owner ho, to optional Opening cash float (amount + kahan se aaya) bhar sakte ho — baaki har shift mein ye khali chhodo.",
        "Agar koi shift open nahi hai to Start Shift click karo. Pichli shift ka handover wait kar raha ho to pehle Accept Handover click karo — jab tak ye na karo, kuch bech ya close nahi kar paoge.",
        "Shift ke end mein, drawer mein har note aur har coin physically gino. TSh10,000 / TSh5,000 / TSh2,000 / TSh1,000 / TSh500 notes ki WHOLE ginti likho, aur coins ki total shilling value (coin ki ginti nahi).",
        "End Shift & Handover click karo. Ab hi screen expected cash aur shortage/excess dikhayegi — submit karne se pehle ye nahi dikhta.",
        "Agla cashier Cash Drop (ya POS) khol ke Accept Handover click kare, tabhi wo bech ya apni shift close kar payega.",
        "Sirf branch ki din ki asli AAKHRI shift par: End Shift & Handover ki jagah Branch Manager/Owner Dispatch to Head Office click kar sakta hai — wahi tarah gino, optional kal ke float ke liye amount likho, baaki Head Office ki taraf bhej diya jaata hai. Koi nayi shift nahi khulti. Owner/SUPER_ADMIN baad mein Head Office panel khol ke Accept karta hai ki actually kya mila.",
        "Agar submission ka result unclear ho (jaise End Shift & Handover click karne ke baad screen atak gayi), guess ya resubmit mat karo — pehle administrator se saved record check karwao."
      ],
      "example": "Example: pichli shift ne TSh6,000 handover kiya aur is shift ki cash sales TSh550 thi, to expected cash TSh6,550 hai. Agar drawer mein TSh6,550 gine, to shortage/excess zero hai. Card, Mobile Money aur baaki receipts is shift ki alag se record hoti hain — wo drawer cash nahi hain aur ye count affect nahi karti."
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
    "short": "Build a dish's recipe here. This is where you tell the system exactly what goes into each item you sell.",
    "what": "This is where every dish's recipe lives. There are two kinds of items you can create here:\n1) A sellable DISH — something a customer can actually order (has a price, shows on POS/Waiter).\n2) A SEMI-FG base — something that is itself an ingredient for other dishes, like a pre-made gravy, marinade or sauce. A customer can never order a Semi-FG directly.\n\nFor either one, Recipe Builder lets you add ingredient rows — each row is either a raw material (like Chicken or Tomato) or an existing Semi-FG from the same branch — and saves the whole recipe together in one click. Saving a recipe NEVER touches stock by itself; it is only a blueprint. The system also refuses to save a recipe that would create a circular loop (A needs B, and B needs A).\n\nHere's the part that often confuses people: creating a Semi-FG's recipe does NOT give you any actual Semi-FG stock to sell with. Real stock for a Semi-FG only appears after someone physically makes it in Base Kitchen (Warehouse & Transfers > Base Kitchen > Catalog & Production, with a real batch number and expiry date), it gets sent to the branch against that branch's approved request, and the branch confirms it arrived. Branches can never make Semi-FG themselves — only Base Kitchen can.\n\nWhen a dish is actually sold at POS, the system consumes its direct raw materials plus whatever Semi-FG stock the branch has already received — it never reaches into the Semi-FG's own original ingredients a second time (those were already used up when the Semi-FG itself was made).\n\nOther things you can do here: Preview stock & cost on any saved recipe shows two numbers side by side — a theoretical cost estimate (for planning) and what will ACTUALLY be consumed from real stock right now, including any shortage. You can upload, replace or remove a dish's photo (shown as a tile on POS/Waiter) any time from Edit recipe. You can also fix a dish's price, category, unit, VAT rate and product code later — only its name, branch and dish-vs-Semi-FG type are locked forever once created. Only the Owner can permanently delete a dish, and only if it was never actually sold or used in any recipe/production record — otherwise, just untick Active or Sellable to retire it while keeping its history intact.",
    "how": [
      "Click Recipe Builder. Enter the dish or Semi-FG's name, branch, price (for a sellable dish only), its unit (portion/kg/g/ltr/ml/pcs) and how much one batch makes, then add ingredient rows (search for each raw material or existing Semi-FG, type its quantity) — one Save writes the item and its whole recipe together.",
      "On any saved recipe, click Preview stock & cost to see the planning-estimate cost alongside what will actually be consumed from real stock, with any shortage flagged.",
      "A Semi-FG's actual stock and history are read-only on this page. To get real stock: go to Warehouse & Transfers > Base Kitchen > Catalog & Production and click Record production with a real batch number and expiry date; the branch must have an approved request for it; then come back here and confirm the incoming stock in the receipt panel — if a delivery is short, count every lot you actually received.",
      "To change an existing dish, click Edit recipe — you can upload/replace/remove its photo and correct its price, category, unit, VAT rate and product code here. The Owner can also toggle Active (shows on the menu) and Sellable (shows on POS/Waiter), or permanently Delete it if it has never been sold or used in a recipe.",
      "You cannot delete the LAST remaining ingredient row from a saved recipe — every dish must always have at least one ingredient. Replace it with a different ingredient instead of trying to remove it down to zero."
    ],
    "example": "Example: Butter Chicken needs 0.1kg Gravy (a Semi-FG) plus 0.25kg Chicken per portion. Gravy's own recipe needs Tomato and Butter. When Base Kitchen makes 1kg of Gravy, it consumes that Tomato and Butter directly and credits 1kg to Gravy's own Semi-FG stock. Selling 10 plates of Butter Chicken then consumes 1kg of that Gravy stock plus 2.5kg Chicken — Gravy's original Tomato and Butter are never touched again at that point. If the price was entered wrong, Edit recipe fixes it directly — no need to delete and recreate the dish.",
    "hinglish": {
      "title": "Menu aur BOM",
      "short": "Dish ki recipe yahan banao. Yahin aap batate ho ki aap jo bechte ho usme exactly kya jaata hai.",
      "what": "Yahan har dish ki recipe rehti hai. Yahan 2 tarah ke items bana sakte ho:\n1) Sellable DISH — jo customer actually order kar sakta hai (price hoti hai, POS/Waiter par dikhti hai).\n2) SEMI-FG base — jo khud doosre dishes ki ingredient hai, jaise pehle se bani gravy, marinade ya sauce. Customer kabhi Semi-FG directly order nahi kar sakta.\n\nDono ke liye, Recipe Builder mein ingredient rows add kar sakte ho — har row ek raw material (jaise Chicken ya Tomato) YA isi branch ka existing Semi-FG — aur poori recipe ek click mein saath save hoti hai. Recipe save karne se stock KABHI khud nahi badalta; ye sirf ek blueprint hai. System aisi recipe save nahi hone deta jisme circular loop ho (A ko B chahiye, aur B ko A chahiye).\n\nYe part aksar confuse karta hai: Semi-FG ki recipe banane se aapko bechne ke liye actual Semi-FG stock nahi mil jaata. Semi-FG ka real stock tab aata hai jab koi Base Kitchen mein usko physically banaye (Warehouse & Transfers > Base Kitchen > Catalog & Production, real batch number aur expiry date ke saath), wo branch ki approved request ke against bheja jaaye, aur branch confirm kare ki wo pahunch gaya. Branch khud kabhi Semi-FG nahi bana sakti — sirf Base Kitchen bana sakti hai.\n\nJab POS par dish actually bikti hai, system uska direct raw material plus jo bhi Semi-FG stock branch ko mil chuka hai, wahi consume karta hai — Semi-FG ke apne original ingredients dobara kabhi consume nahi hote (wo pehle hi use ho chuke the jab Semi-FG khud bana).\n\nYahan aur kya kar sakte ho: kisi saved recipe par Preview stock & cost 2 number saath dikhata hai — ek theoretical cost estimate (planning ke liye) aur jo actually real stock se abhi consume hoga, shortage samet. Dish ki photo (POS/Waiter par tile ki tarah dikhti hai) Edit recipe se kabhi bhi upload/replace/remove kar sakte ho. Dish ka price, category, unit, VAT rate aur product code baad mein bhi theek kar sakte ho — sirf naam, branch aur dish-vs-Semi-FG type creation ke baad hamesha fix rehte hain. Sirf Owner ek dish permanently delete kar sakta hai, aur sirf tab jab wo dish kabhi actually sell nahi hui ya kisi recipe/production record mein use nahi hui — warna, use retire karne ke liye sirf Active ya Sellable untick karo, history waisi hi rehti hai.",
      "how": [
        "Recipe Builder click karo. Dish ya Semi-FG ka naam, branch, price (sirf sellable dish ke liye), unit (portion/kg/g/ltr/ml/pcs) aur ek batch kitna banata hai bharo, phir ingredient rows add karo (har raw material ya existing Semi-FG search karo, uski quantity bharo) — ek Save se item aur poori recipe ek saath save hoti hai.",
        "Kisi bhi saved recipe par Preview stock & cost click karo — planning-estimate cost ke saath jo actually real stock se consume hoga, shortage ke saath dikhega.",
        "Semi-FG ka actual stock aur history yahan read-only hai. Real stock lene ke liye: Warehouse & Transfers > Base Kitchen > Catalog & Production mein jaao aur Record production click karo real batch number aur expiry date ke saath; branch ke paas uski approved request honi chahiye; phir yahan wapas aake receipt panel mein incoming stock confirm karo — delivery short ho to jo actually mila wahi har lot ginke bharo.",
        "Existing dish badalne ke liye Edit recipe click karo — yahan photo upload/replace/remove kar sakte ho aur price, category, unit, VAT rate, product code correct kar sakte ho. Owner Active (menu par dikhegi) aur Sellable (POS/Waiter mein dikhegi) toggle bhi kar sakta hai, ya agar kabhi sell/recipe mein use nahi hui to permanently Delete kar sakta hai.",
        "Saved recipe ka LAST remaining ingredient row delete nahi kar sakte — har dish mein hamesha kam se kam ek ingredient hona chahiye. Zero tak delete karne ke bajaye use dusre ingredient se replace karo."
      ],
      "example": "Example: Butter Chicken ko per portion 0.1kg Gravy (Semi-FG) + 0.25kg Chicken chahiye. Gravy ki apni recipe mein Tomato aur Butter chahiye. Base Kitchen jab 1kg Gravy banata hai, wo Tomato aur Butter directly consume karta hai aur Gravy ke apne Semi-FG stock mein 1kg credit hota hai. 10 plate Butter Chicken bechne se us 1kg Gravy stock + 2.5kg Chicken consume hota hai — Gravy ka original Tomato aur Butter us waqt dobara nahi chhuta. Price galat bhara ho to Edit recipe se seedha theek kar sakte ho — dish delete karke dobara banani ki zaroorat nahi."
    }
  },
  {
    "module": "INVENTORY",
    "route": "/warehouse",
    "icon": "🏭",
    "cat": "backend",
    "status": "live",
    "title": "Warehouse & Transfers",
    "short": "Where Central Warehouse and Base Kitchen keep their own real stock, dispatch to branches, and buy from real vendors.",
    "what": "This page is the company's real stock rooms — separate from any single branch's own shelf. The Owner sets up two kinds of warehouse here: CENTRAL (general stock bought in bulk) and BASE_KITCHEN (where Semi-FG items like gravies and marinades are actually cooked). Each branch also gets its own warehouse row here, but that one is just a label — a branch's real day-to-day stock still lives on its own Inventory page.\n\nThe most important thing to understand: the moment Central Warehouse or Base Kitchen dispatches stock to a branch, that warehouse's OWN stock goes down immediately — it always picks the oldest-expiring batch first (never an expired or unknown-expiry one), and if there isn't enough stock, the whole dispatch is refused. But the RECEIVING branch's stock does NOT go up yet — it only increases once the branch actually clicks Receive. If less arrives than was dispatched, that gap is recorded as a shortfall — the dispatching side's stock is already gone either way, it is not automatically given back.\n\nSemi-FG items made by Base Kitchen always carry a real batch number and an expiry date, and can only reach a branch after that branch has an approved PREPARED request waiting for it.\n\nAll real buying from outside vendors — approving a vendor, raising a Purchase Request, creating the actual Purchase Order, uploading the vendor's bill, receiving the material, checking its quality, recording the invoice, and finally paying it — happens on this same page's own Purchase tab, one pipeline per warehouse type. (Technical note: a failed or partial quality check here does not automatically create a vendor refund claim the way the old retired branch-level flow once did — it only decides how much stock and how much payment to release; any refund has to be arranged separately.)",
    "how": [
      "Owner: click New Warehouse to create CENTRAL, BASE_KITCHEN, or a branch's own warehouse row. Inside Base Kitchen's Catalog & Production tab, build the item's RAW-only recipe, preview whether enough raw stock exists, then click Record production with a real quantity, batch reference and expiry date.",
      "On the Stock Transfer tab, click Dispatch Transfer: pick the material, the source warehouse, the destination branch and the quantity — this immediately reduces the source warehouse's real stock (oldest-expiry batches first); insufficient or expired stock gets the whole dispatch rejected outright.",
      "RAW Receive on the branch side credits that branch's own stock once goods actually arrive. Prepared Dispatch (for Semi-FG) works differently: first pick the branch's already-approved PREPARED request, then the exact matching Base Kitchen item, then dispatch — the branch later confirms the incoming batch and expiry in Menu & BOM's own receipt panel, counting every partial lot if the delivery was short.",
      "Each warehouse's own Purchase tab runs the real vendor pipeline: approve a vendor, raise a Purchase Request (an Owner value-threshold can require sign-off), create the Purchase Order, upload the vendor's bill, click Receive Material, record PASS/FAIL/PARTIAL quality (PASS/PARTIAL credit real stock for the accepted portion; FAIL credits nothing), record the vendor invoice, and have Accounts approve/mark it paid — this is where real vendor money and goods actually move. A FAIL/PARTIAL quality result here never creates its own vendor refund/credit claim automatically — that is a separate manual step if one is needed."
    ],
    "example": "Example: Central Warehouse dispatches 50kg Rice to Branch B2. The moment it is dispatched, Central's own real stock drops by 50kg (using its oldest-dated batch) — Branch B2's own stock has NOT changed yet. B2 then receives only 48kg — now B2's real stock gets +48kg, and the missing 2kg is recorded as a shortfall against that transfer; that 2kg is already gone from Central's stock regardless and is not refunded automatically.",
    "hinglish": {
      "title": "Warehouse aur Transfer",
      "short": "Yahan Central Warehouse aur Base Kitchen apna real stock rakhte hain, branch ko dispatch karte hain, aur real vendors se kharidte hain.",
      "what": "Ye page company ke asli stock rooms hain — kisi ek branch ke apne shelf se alag. Owner yahan 2 tarah ke warehouse banata hai: CENTRAL (bulk mein khariidaa gaya general stock) aur BASE_KITCHEN (jahan gravy/marinade jaise Semi-FG items actually cook hote hain). Har branch ka bhi apna warehouse row yahan hota hai, lekin wo sirf ek label hai — branch ka real roz-marra stock uski apni Inventory page par hi rehta hai.\n\nSabse zaroori baat samajhne wali: jaise hi Central Warehouse ya Base Kitchen branch ko stock dispatch karta hai, us warehouse ka APNA stock turant kam ho jaata hai — wo hamesha pehle expire hone wale batch se uthata hai (expired ya unknown-expiry wala kabhi nahi), aur stock kam ho to poora dispatch reject ho jaata hai. Lekin RECEIVING branch ka stock turant nahi badhta — wo sirf tab badhta hai jab branch actually Receive click kare. Agar bheje gaye se kam pahunche, to us gap ko shortfall ki tarah record kiya jaata hai — dispatch karne wale ka stock to already chala gaya, wo automatically wapas nahi aata.\n\nBase Kitchen mein bane Semi-FG items hamesha ek real batch number aur expiry date rakhte hain, aur branch tak sirf tab pahunch sakte hain jab us branch ki PREPARED request approve ho chuki ho.\n\nBaahar ke vendors se saari real khareed — vendor approve karna, Purchase Request raise karna, asli Purchase Order banana, vendor ka bill upload karna, material receive karna, quality check karna, invoice record karna, aur finally payment — isi page ke apne Purchase tab mein hoti hai, har warehouse type ke liye apna pipeline. (Technical note: yahan FAIL ya partial quality check se automatically koi vendor refund claim nahi banta jaise purane retired branch-level flow mein banta tha — ye sirf decide karta hai kitna stock aur kitna payment release hoga; koi refund chahiye to wo alag se manually arrange karna padta hai.)",
      "how": [
        "Owner: New Warehouse click karo CENTRAL, BASE_KITCHEN, ya branch ka apna warehouse row banane ke liye. Base Kitchen ke Catalog & Production tab mein item ka RAW-only recipe banao, preview karo ki enough raw stock hai ya nahi, phir real quantity, batch reference aur expiry date ke saath Record production click karo.",
        "Stock Transfer tab par Dispatch Transfer click karo: material, source warehouse, destination branch aur quantity chuno — isse turant source warehouse ka real stock kam hota hai (pehle expire hone wale batch se); stock kam ya expired ho to poora dispatch reject ho jaata hai.",
        "Branch side par RAW Receive us branch ka apna stock credit karta hai jab saaman actually pahunche. Prepared Dispatch (Semi-FG ke liye) alag kaam karta hai: pehle branch ki already-approved PREPARED request chuno, phir exact matching Base Kitchen item, phir dispatch karo — branch baad mein incoming batch aur expiry Menu & BOM ke apne receipt panel mein confirm karta hai, delivery short ho to har partial lot ginke.",
        "Har warehouse ka apna Purchase tab real vendor pipeline chalata hai: vendor approve karo, Purchase Request raise karo (Owner value-threshold sign-off maang sakta hai), Purchase Order banao, vendor ka bill upload karo, Receive Material click karo, PASS/FAIL/PARTIAL quality record karo (PASS/PARTIAL accepted portion ka real stock credit karte hain; FAIL kuchh credit nahi karta), vendor invoice record karo, aur Accounts approve/mark paid kare — yahi se real vendor paisa aur goods actually move karte hain. Yahan FAIL/PARTIAL quality result se khud apna vendor refund/credit claim kabhi nahi banta — refund chahiye to wo alag manual step hai."
      ],
      "example": "Example: Central Warehouse Branch B2 ko 50kg Rice dispatch karta hai. Dispatch hote hi Central ka apna real stock 50kg kam ho jaata hai (apne sabse purane batch se) — Branch B2 ka stock abhi nahi badla. B2 phir sirf 48kg receive karta hai — ab B2 ke real stock mein +48kg hota hai, aur missing 2kg us transfer ke against shortfall ki tarah record hota hai; wo 2kg Central ke stock se already gaya hua hai, automatically refund nahi hota."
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
