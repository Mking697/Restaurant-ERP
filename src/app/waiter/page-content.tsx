"use client";
import * as React from "react";
import { useUiCopy } from "@/lib/ui-copy";
import { AppShell } from "@/components/app-shell";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { hasCurrentModule, requestJson, RequestJsonError, useCurrentUser } from "@/lib/current-user";
import { useBranches, useSelectedBranchId } from "@/lib/current-branch";
import { formatInr } from "@/lib/utils";
import { useShiftStatus, ShiftHandoverGate } from "@/lib/shift-gate";
import { MenuTilePicker } from "@/app/pos/menu-tile-picker";
import { PwaInstall } from "@/components/pwa-install";
import { PendingWorkWidget } from "@/components/pending-work-widget";
import { useToast } from "@/components/toast";
import { useOrderWriteGuard } from "@/lib/order-write-guard";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { WaiterTableStatusBoard } from "./table-status-board";
import { DiningTableGrid } from "@/app/pos/dining-table-grid";
import { ClipboardList, UtensilsCrossed, Users, Phone, Hash, CheckCircle2, ListOrdered, Send } from "lucide-react";

interface MenuItemRow { id: string; branchId: string; name: string; price: string; category?: string; isActive: boolean; isSellable: boolean; imageUrl?: string | null; }
interface OrderRow { id: string; branchId: string; orderNumber: string; channel: string; operatingConcept: "FAST_FOOD" | "CONVENTIONAL"; tableNo: string; status: string; totalAmount: string; createdAt: string; }
interface SendResult { order: { orderNumber: string; tableNo?: string; status?: string }; tickets?: { ticketNumber: string; ticketType: "KOT" | "BOT"; lines: { name: string; qty: number }[] }[]; kot?: { name: string; qty: number }[]; }

const newKey = () => `wtr-${Date.now()}-${Math.random().toString(36).slice(2)}`;

export default function WaiterPage() {
  const actor = useCurrentUser();
  const selected = useSelectedBranchId();
  return <WaiterScreen key={`${actor.id}:${selected}`} />;
}

function WaiterScreen() {
  const uiText = useUiCopy();
  const actor = useCurrentUser();
  const { notify, notifyError, ToastHost } = useToast();
  const selected = useSelectedBranchId();
  const { branches } = useBranches();
  const allowed = hasCurrentModule(actor, "POS_WAITER", "POS_CASHIER");
  const branchId = actor.role === "SUPER_ADMIN" ? (selected !== "all" ? selected : "") : actor.branchId ?? "";
  const branch = branches.find(b => b.id === branchId);
  const isConventional = branch?.operatingConcept === "CONVENTIONAL";
  const shiftStatus = useShiftStatus(branchId, allowed);

  const [menuOptions, setMenuOptions] = React.useState<MenuItemRow[]>([]);
  const [menuLoading, setMenuLoading] = React.useState(true);
  const [menuError, setMenuError] = React.useState("");
  const [openOrders, setOpenOrders] = React.useState<OrderRow[]>([]);
  const [ordersLoading, setOrdersLoading] = React.useState(true);
  const [ordersError, setOrdersError] = React.useState("");
  const [targetOrderId, setTargetOrderId] = React.useState<string>(""); // "" = new table
  const [tableNo, setTableNo] = React.useState("");
  const [customerName, setCustomerName] = React.useState("");
  const [customerPhone, setCustomerPhone] = React.useState("");
  const [lines, setLines] = React.useState<{ menuItemId: string; qty: number }[]>([]);
  // Dec 2026 (safety-net request): same "Undo clear" pattern as POS New
  // Order — purely local UI state, never touches the server.
  const [undoLines, setUndoLines] = React.useState<typeof lines | null>(null);
  const undoTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  React.useEffect(() => () => { if (undoTimer.current) clearTimeout(undoTimer.current); }, []);
  function clearLinesWithUndo() {
    if (undoTimer.current) clearTimeout(undoTimer.current);
    setUndoLines(lines); setLines([]);
    undoTimer.current = setTimeout(() => setUndoLines(null), 6000);
  }
  function undoClearLines() {
    if (undoTimer.current) clearTimeout(undoTimer.current);
    if (undoLines) setLines(undoLines);
    setUndoLines(null);
  }
  const [view, setView] = React.useState<"tiles" | "list">("tiles");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  const [result, setResult] = React.useState<SendResult | null>(null);
  const [boardRefresh, setBoardRefresh] = React.useState(0);
  const writeGuard = useOrderWriteGuard<{ key: string; payload: Record<string, unknown>; targetOrderId: string; hadUnknown?: boolean }>(`waiter:${actor.id}:${branchId}`, restored => {
    setTargetOrderId(restored.targetOrderId); setError(uiText("Connection lost before — tap Send to Kitchen to confirm (safe, no double send).", "Pehle connection lost hua tha — Send to Kitchen tap karo confirm karne ke liye (safe hai)."));
  });
  const attempt = writeGuard.ref;
  const mounted = React.useRef(true);
  React.useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  const reloadOpenOrders = React.useCallback(async () => {
    if (!allowed || !branchId || !isConventional) { setOpenOrders([]); setOrdersLoading(false); return; }
    setOrdersLoading(true); setOrdersError("");
    try {
      const data = await requestJson<{ orders: OrderRow[] }>(`/api/pos/orders?branchId=${encodeURIComponent(branchId)}`);
      if (!mounted.current) return;
      setOpenOrders(data.orders.filter(o => o.status === "OPEN" && o.channel === "DINE_IN"));
    } catch (err) { if (mounted.current) setOrdersError(err instanceof Error ? err.message : "Could not load open tables."); }
    finally { if (mounted.current) setOrdersLoading(false); }
  }, [allowed, branchId, isConventional]);
  React.useEffect(() => { void reloadOpenOrders(); }, [reloadOpenOrders]);

  React.useEffect(() => {
    let active = true;
    setMenuOptions([]); setMenuError("");
    if (!allowed || !branchId) { setMenuLoading(false); return; }
    setMenuLoading(true);
    requestJson<{ menuItems: MenuItemRow[] }>(`/api/menu-items?branchId=${encodeURIComponent(branchId)}`)
      .then(data => { if (active) setMenuOptions(data.menuItems); })
      .catch(err => { if (active) setMenuError(err instanceof Error ? err.message : "Could not load branch menu."); })
      .finally(() => { if (active) setMenuLoading(false); });
    return () => { active = false; };
  }, [allowed, branchId]);

  const itemById = React.useMemo(() => new Map(menuOptions.map(m => [m.id, m])), [menuOptions]);
  const runningTotal = lines.reduce((sum, line) => sum + (Number(itemById.get(line.menuItemId)?.price ?? 0) * line.qty), 0);

  const canSend = allowed && !!branchId && isConventional && !menuLoading && !menuError && !ordersLoading && !ordersError && !shiftStatus.loading && !shiftStatus.error && !shiftStatus.pendingHandover && !busy && lines.length > 0 && (targetOrderId || tableNo.trim());

  async function send() {
    if (!mounted.current || !canSend && !attempt.current) return;
    setBusy(true); setError("");
    try {
      const isAdd = !!targetOrderId;
      const payload = attempt.current?.payload ?? (isAdd ? { lines, idempotencyKey: newKey() } : { branchId, channel: "DINE_IN", tableNo: tableNo.trim(), customerName: customerName.trim(), customerPhone: customerPhone.trim(), lines, idempotencyKey: newKey() });
      if (!attempt.current) writeGuard.persist({ key: String(payload.idempotencyKey), payload, targetOrderId });
      const url = isAdd ? `/api/pos/orders/${encodeURIComponent(targetOrderId)}/lines` : "/api/pos/orders";
      const data = await requestJson<SendResult>(url, { method: "POST", body: JSON.stringify(payload) });
      writeGuard.clear();
      setResult({ order: { orderNumber: data.order.orderNumber, tableNo: isAdd ? openOrders.find(o => o.id === targetOrderId)?.tableNo : tableNo.trim(), status: data.order.status }, tickets: data.tickets, kot: data.kot });
      setLines([]); setUndoLines(null); setTableNo(""); setTargetOrderId(""); setCustomerName(""); setCustomerPhone("");
      await reloadOpenOrders();
      setBoardRefresh(n => n + 1);
      notify(uiText("Sent to kitchen.", "Kitchen ko bhej diya."));
    } catch (err) {
      if (err instanceof RequestJsonError && err.outcome === "rejected" && !attempt.current?.hadUnknown) writeGuard.clear();
      else if (attempt.current) { attempt.current.hadUnknown = true; writeGuard.persist(attempt.current); }
      const message = attempt.current ? uiText("Send outcome unknown. Replay the exact request below; do not send again.", "Send ka result pata nahi. Neeche wahi exact request replay karo; dobara mat bhejna.") : err instanceof Error ? err.message : "Send failed";
      setError(message); notifyError(message);
    } finally { setBusy(false); }
  }

  return <AppShell activeHref="/waiter">
    <ToastHost />
    <PageHeader title={uiText("Waiter — Take Order", "Waiter — Order Lo")} description={uiText("Pick a table, add items, send straight to the kitchen. No payment here — the Cashier settles at POS.", "Table pakdo, items add karo, kitchen ko bhej do. Yahan payment nahi — Cashier POS par settle karega.")}>
      <PwaInstall scope="/waiter" />
    </PageHeader>
    <PendingWorkWidget />
    {!allowed ? <p role="alert">{uiText("Waiter or Cashier access is required.", "Waiter ya Cashier access chahiye.")}</p> : !branchId ? <p role="alert">{uiText("Select a branch first.", "Pehle branch select karo.")}</p> : !isConventional ? (
      <Card><CardContent className="pt-5"><p role="alert">{uiText("This branch is set up as Fast Food (counter service). Orders are taken directly at POS / Cashier — there is no separate waiter order-taking flow here.", "Ye branch Fast Food (counter service) hai. Order seedha POS / Cashier par liya jaata hai — yahan alag waiter flow nahi hai.")}</p></CardContent></Card>
    ) : <ShiftHandoverGate branchId={branchId} pendingHandover={shiftStatus.pendingHandover} loading={shiftStatus.loading} error={shiftStatus.error} onRetry={shiftStatus.reload} onAccepted={shiftStatus.reload}><>
      {error && <p role="alert" className="mb-3 text-destructive">{uiText(error)}</p>}
      {menuError && <p role="alert" className="mb-3 text-destructive">{uiText(menuError)}</p>}
      {ordersError && <p role="alert" className="mb-3 text-destructive">{uiText(ordersError)}</p>}
      {result && <Card className="mb-4 relative overflow-hidden border-chart-2/40 bg-chart-2/5"><span aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-chart-2/60 via-chart-2/20 to-transparent" /><CardContent className="pt-4 space-y-3">
        <p className="flex items-center gap-2 text-base font-semibold text-chart-2"><CheckCircle2 className="h-5 w-5 shrink-0" aria-hidden="true" />{uiText("Sent to kitchen", "Kitchen ko bhej diya")}</p>
        <p className="text-sm text-foreground">{uiText("Order", "Order")} <span className="font-mono font-semibold">{result.order.orderNumber}</span>{result.order.tableNo ? <> · {uiText("Table", "Table")} <span className="font-mono font-semibold">{result.order.tableNo}</span></> : ""}</p>
        {result.tickets?.map(ticket => <div key={ticket.ticketNumber} className="rounded-lg border border-chart-2/20 bg-card/60 p-3"><p className="flex items-center gap-2 text-sm font-semibold"><Badge variant="success">{ticket.ticketType}</Badge>{ticket.ticketNumber}</p><ul className="mt-2 list-disc space-y-0.5 pl-5 text-sm">{ticket.lines.map((line, i) => <li key={i}>{line.name} × {line.qty}</li>)}</ul></div>)}
        {!result.tickets?.length && !!result.kot?.length && <ul className="list-disc space-y-0.5 pl-5 text-sm">{result.kot.map((k, i) => <li key={i}>{k.name} × {k.qty}</li>)}</ul>}
      </CardContent></Card>}

      <Card className="mb-4 relative overflow-hidden"><span aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-primary/50 via-primary/15 to-transparent" /><CardContent className="pt-5 space-y-4">
        <p className="flex items-center gap-2 text-sm font-semibold text-foreground"><UtensilsCrossed className="h-4 w-4 text-primary" aria-hidden="true" />{uiText("New Order", "Naya Order")}</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block space-y-1.5 text-xs font-medium"><span className="flex items-center gap-1.5 text-muted-foreground"><ListOrdered className="h-3.5 w-3.5" aria-hidden="true" />{uiText("Open table (add items)", "Khula table (items add karo)")}</span>
            <Select value={targetOrderId} disabled={busy || !!attempt.current} onChange={e => { setTargetOrderId(e.target.value); setLines([]); setUndoLines(null); setResult(null); setError(""); }}>
              <option value="">{uiText("— New table —", "— Naya table —")}</option>
              {openOrders.map(o => <option key={o.id} value={o.id}>{uiText("Table", "Table")} {o.tableNo || o.orderNumber}</option>)}
            </Select>
          </label>
          {!targetOrderId && <label className="block space-y-1.5 text-xs font-medium"><span className="flex items-center gap-1.5 text-muted-foreground"><Hash className="h-3.5 w-3.5" aria-hidden="true" />{uiText("Table no.", "Table no.")}</span>
            <Input value={tableNo} disabled={busy || !!attempt.current} onChange={e => setTableNo(e.target.value)} placeholder="T-12" />
          </label>}
        </div>
        {!targetOrderId && <div className="grid gap-3 sm:grid-cols-2">
          <label className="block space-y-1.5 text-xs font-medium"><span className="flex items-center gap-1.5 text-muted-foreground"><Users className="h-3.5 w-3.5" aria-hidden="true" />{uiText("Customer name (optional)", "Customer ka naam (optional)")}</span>
            <Input value={customerName} disabled={busy || !!attempt.current} onChange={e => setCustomerName(e.target.value)} placeholder={uiText("Rahul")} />
          </label>
          <label className="block space-y-1.5 text-xs font-medium"><span className="flex items-center gap-1.5 text-muted-foreground"><Phone className="h-3.5 w-3.5" aria-hidden="true" />{uiText("Customer mobile (optional)", "Customer ka mobile (optional)")}</span>
            <Input value={customerPhone} disabled={busy || !!attempt.current} onChange={e => setCustomerPhone(e.target.value)} placeholder="712 345 678" />
          </label>
        </div>}
        <MenuTilePicker items={menuOptions} lines={lines} setLines={setLines} disabled={busy || !!attempt.current || !menuOptions.length} view={view} onViewChange={setView} />
        {lines.length > 0 && <Button type="button" variant="outline" size="sm" disabled={busy || !!attempt.current} onClick={clearLinesWithUndo}>{uiText("Clear order", "Order clear karo")}</Button>}
        {lines.length === 0 && undoLines && undoLines.length > 0 && <Button type="button" variant="outline" size="sm" disabled={busy || !!attempt.current} onClick={undoClearLines}>{uiText("Undo clear", "Clear undo karo")}</Button>}
        {!menuOptions.length && !menuLoading && <EmptyState icon={ClipboardList} title={uiText("No sellable menu items in this branch.", "Is branch mein koi sellable menu item nahi hai.")} />}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/20 bg-primary/5 px-4 py-4">
          <p className="text-sm text-foreground">{uiText("Running total (tell the customer):", "Running total (customer ko batao):")} <strong className="font-mono text-lg text-foreground">{formatInr(runningTotal)}</strong></p>
          <Button size="lg" disabled={!canSend} onClick={send} className="min-w-[180px] gap-2 text-base"><Send className="h-4 w-4" aria-hidden="true" />{busy ? uiText("Sending…", "Bheja ja raha hai…") : uiText(attempt.current ? "Connection lost — tap to confirm (safe)" : "Send to Kitchen", attempt.current ? "Connection issue — tap karo confirm karne ke liye (safe hai)" : "Kitchen ko bhejo")}</Button>
        </div>
      </CardContent></Card>

      <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><Users className="h-3.5 w-3.5" aria-hidden="true" />{uiText("Open tables: ", "Khule tables: ")}{ordersLoading ? uiText("loading…", "load ho raha hai…") : <Badge variant="secondary">{openOrders.length}</Badge>}</p>
      <DiningTableGrid branchId={branchId} refreshToken={boardRefresh} disabled={busy || !!attempt.current} />
      <WaiterTableStatusBoard branchId={branchId} allowed={allowed} refreshToken={boardRefresh} />
    </></ShiftHandoverGate>}
  </AppShell>;
}
