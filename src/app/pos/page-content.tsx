"use client";
import { useUiCopy } from "@/lib/ui-copy";
import * as React from "react";
import { AppShell } from "@/components/app-shell";
import { PageHeader } from "@/components/page-header";
import { PendingWorkWidget } from "@/components/pending-work-widget";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { DateRangeFilter } from "@/components/date-range-filter";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { hasCurrentModule, requestJson, RequestJsonError, useCurrentUser } from "@/lib/current-user";
import { useBranches, useSelectedBranchId } from "@/lib/current-branch";
import { formatInr } from "@/lib/utils";
import { useShiftStatus, ShiftHandoverGate } from "@/lib/shift-gate";
import { Plus, MessageCircle, ShoppingCart, FileText, CreditCard, TrendingUp, Receipt, Wallet, Eye, Lock, ClipboardList, MoreVertical } from "lucide-react";
import { StatCard } from "@/components/dashboard/enhanced-cards";
import { EmptyState } from "@/components/ui/empty-state";
import { PosLifecyclePanel, type LifecyclePending } from "./lifecycle-panel";
import { PosDocumentsPanel, type DocumentPending } from "./documents-panel";
import { PosPaymentsPanel } from "./payments-panel";
import { PosVoidPanel } from "./void-panel";
import { MenuTilePicker } from "./menu-tile-picker";
import { PwaInstall } from "@/components/pwa-install";
import { EscalateToOwnerButton, isEscalatableError } from "@/components/escalate-to-owner-button";
import { useToast } from "@/components/toast";
import { TableSkeleton } from "@/components/ui/skeleton";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import type { Document } from "@/lib/pos-documents";
import { PosDocumentPreview } from "@/components/pos-document-preview";

// Dec 2026 (Owner-requested UI/UX simplification audit): the two known
// hard-block error strings shown verbatim to staff (surfaced via
// setError(err.message) from pos-orders.ts / stock-batches.ts) are now
// rewritten into plain language by default; the original raw message stays
// available behind a collapsed "Technical details" toggle rather than being
// deleted (staff/tests occasionally need the exact text).
const HARD_BLOCK_FRIENDLY: { pattern: RegExp; en: string; hi: string }[] = [
  { pattern: /insufficient .*verified batch stock/i, en: "This item is out of verified stock right now — tell the Owner.", hi: "Yeh item/material abhi verified stock me nahi hai. Owner ko batao." },
  { pattern: /collection evidence missing or inconsistent/i, en: "Today's cash records don't match — tell the Owner before closing this shift.", hi: "Aaj ke cash records match nahi ho rahe — shift band karne se pehle Owner ko batao." },
];
function ErrorText({ error, uiText }: { error: string; uiText: (en: string, hi?: string) => string }) {
  const hit = HARD_BLOCK_FRIENDLY.find((entry) => entry.pattern.test(error));
  if (!hit) return <>{uiText(error)}</>;
  return <>
    {uiText(hit.en, hit.hi)}
    <details className="mt-1 text-xs text-muted-foreground"><summary className="cursor-pointer">{uiText("Technical details", "Technical details")}</summary>{error}</details>
  </>;
}

interface OrdersResponse { orders: OrderRow[]; visibilityScope: "actual" | "access-filtered"; salesSummary: { visibleTotal: string; actualTotal?: string; privateTotal?: string }; }
interface OrderRow { ownerOnly?: boolean; operatingConcept: "FAST_FOOD" | "CONVENTIONAL"; id: string; branchId: string; orderNumber: string; channel: string; tableNo: string; counterNo: string; totalAmount: string; tenderType: string; tenderCurrencyCode: string; tenderCurrencyAmount: string; status: string; createdAt: string; }
interface MenuItemRow { id: string; branchId: string; name: string; price: string; category?: string; isActive: boolean; isSellable: boolean; imageUrl?: string | null; }
interface OrderResult { finalDocument?: Document | null; documentUnavailableReason?: string; order: { id?: string; orderNumber: string; pickupToken?: string; status?: string; flow?: "PAYMENT_FIRST" | "PRODUCTION_FIRST" }; tickets?: { ticketNumber: string; ticketType: "KOT" | "BOT"; pickupToken?: string; lines: { name: string; qty: number }[] }[]; kot: { name: string; qty: number }[]; receipt: { receiptNumber?: string; pickupToken?: string; discountPercent?: string; discountAmount?: string; lines: { name: string; qty: number; price: string; lineTotal: string }[]; subtotal: string; taxAmount: string; totalAmount: string; vat: { rates: { ratePercent: string; taxableAmount: string; vatAmount: string }[] }; currency: { tenderCurrencyCode: string; fxRateToInr: string; tenderCurrencyAmount: string } | null } | null; inventoryDeducted: { rawMaterialId: string; qtyDeducted: number }[]; whatsapp: { attempted: boolean; sent: boolean; error?: string }; }
interface CurrencyRateRow { id: string; currencyCode: string; rateToInr: string; updatedAt: string; }

const CHANNEL_VARIANT: Record<string, "default" | "secondary" | "warning" | "destructive"> = { DINE_IN: "default", TAKEAWAY: "secondary", SWIGGY: "warning", ZOMATO: "destructive", PIKI: "warning", BOLT_FOOD: "destructive", SELCOM_DUKA: "warning", KUKURICO: "destructive" };
const inputClass = "w-full rounded-md border border-input bg-card px-3 py-2 text-sm";
const newAttemptKey = () => `pos-${Date.now()}-${Math.random().toString(36).slice(2)}`;
type MutationLock = { kind: "legacy" | "lifecycle" | "documents"; identity: string } | null;
// Dec 2026 (UX): common reasons as one-tap presets for the discount/void/
// cancel free-text fields -- the field stays fully editable after a tap.
const REASON_PRESETS = ["Wrong item", "Customer complaint", "Staff meal", "Duplicate order"];

export default function PosPage() {
  const actor = useCurrentUser();
  const selected = useSelectedBranchId();
  const identity = JSON.stringify([actor.id, actor.role, actor.branchId, actor.authenticated, actor.moduleAccess]);
  // Preserve lifecycle uncertainty across scope remounts; quarantine it on authority change.
  const pendingLifecycle = React.useRef<LifecyclePending | null>(null);
  const documentOwner = React.useRef<{ current: DocumentPending | null }>({ current: null });
  const [documentIntentReady, setDocumentIntentReady] = React.useState(false);
  React.useEffect(() => {
    // Browser-realm memory outlives this route, not the browser session. Never
    // populate module/server globals or touch browser APIs during hydration.
    try {
      if (typeof window !== "undefined") {
        const browser = window as Window & { __posDocumentIntent?: { current: DocumentPending | null } };
        documentOwner.current = browser.__posDocumentIntent ??= { current: null };
      }
      setDocumentIntentReady(true);
    } catch {
      // No recovered owner means no safe new write, even if browser access fails.
      setDocumentIntentReady(false);
    }
  }, []);
  const pendingDocuments = documentOwner.current;
  const mutationLock = React.useRef<MutationLock>(null);
  const scopeLock = React.useRef<{ identity: string; selected: string } | null>(null);
  const currentIdentity = React.useRef(identity);
  currentIdentity.current = identity;
  if (scopeLock.current && scopeLock.current.identity !== identity) scopeLock.current = null;
  if (mutationLock.current?.kind === "legacy" && mutationLock.current.identity !== identity) mutationLock.current = null;
  const [, refreshScope] = React.useState(0);
  // Keep exact intent alive across branch changes, but not across authority changes.
  const scope = pendingDocuments.current?.identity === identity ? pendingDocuments.current.branchId : pendingLifecycle.current?.identity === identity ? pendingLifecycle.current.branchId : scopeLock.current?.identity === identity ? scopeLock.current.selected : selected;
  return <ScopedPos key={JSON.stringify([identity, scope])} selectedScope={scope} documentIntentReady={documentIntentReady} pendingDocuments={pendingDocuments} pendingLifecycle={pendingLifecycle} mutationLock={mutationLock} onPendingChange={pending => {
    if (currentIdentity.current !== identity) return;
    scopeLock.current = pending ? { identity, selected: scope } : null;
    refreshScope(value => value + 1);
  }} />;
}
function ScopedPos({ selectedScope, documentIntentReady = false, onPendingChange, pendingLifecycle: outerPending, pendingDocuments: outerDocuments, mutationLock: outerLock }: { selectedScope?: string; documentIntentReady?: boolean; onPendingChange?: (pending: boolean) => void; pendingLifecycle?: React.MutableRefObject<LifecyclePending | null>; pendingDocuments?: React.MutableRefObject<DocumentPending | null>; mutationLock?: React.MutableRefObject<MutationLock> } = {}) {
  const uiText = useUiCopy();
  const actor = useCurrentUser();
  const { notify, notifyError, ToastHost } = useToast();
  const identity = JSON.stringify([actor.id, actor.role, actor.branchId, actor.authenticated, actor.moduleAccess]);
  const localPending = React.useRef<LifecyclePending | null>(null);
  const localDocuments = React.useRef<DocumentPending | null>(null);
  const pendingDocuments = outerDocuments ?? localDocuments;
  const localLock = React.useRef<MutationLock>(null);
  const pendingLifecycle = outerPending ?? localPending;
  const sharedLock = outerLock ?? localLock;
  const [, refreshMutation] = React.useState(0);
  function acquireMutation(kind: "legacy" | "lifecycle" | "documents") {
    if (!documentIntentReady) return false;
    const lock = sharedLock.current;
    if ((pendingLifecycle.current && (kind !== "lifecycle" || pendingLifecycle.current.identity !== identity)) || (pendingDocuments.current && (kind !== "documents" || pendingDocuments.current.identity !== identity)) || (lock && (lock.kind !== kind || lock.identity !== identity))) return false;
    sharedLock.current = { kind, identity }; refreshMutation(value => value + 1); return true;
  }
  function releaseMutation(kind: "legacy" | "lifecycle" | "documents") {
    if (sharedLock.current?.kind === kind && sharedLock.current.identity === identity) sharedLock.current = null;
    refreshMutation(value => value + 1);
  }
  const requestedSelection = useSelectedBranchId();
  const selected = selectedScope ?? requestedSelection;
  const { branches } = useBranches();
  const allowed = hasCurrentModule(actor, "POS_CASHIER");
  const orderBranchId = actor.role === "SUPER_ADMIN" ? (selected !== "all" ? selected : "") : actor.branchId ?? "";
  const operatingConcept = branches.find(branch => branch.id === orderBranchId)?.operatingConcept ?? "FAST_FOOD";
  const isFastFood = operatingConcept === "FAST_FOOD";
  const pendingScopeMessage = requestedSelection !== selected ? `Pending order outcome in ${branches.find(branch => branch.id === orderBranchId)?.name ?? orderBranchId}. Replay the exact request here before switching branch scope.` : "";
  const shiftStatus = useShiftStatus(orderBranchId, allowed);

  const [orders, setOrders] = React.useState<OrderRow[]>([]);
  const [lifecycleRefreshToken, refreshLifecycle] = React.useState(0);
  const [documentRefreshToken, refreshDocuments] = React.useState(0);
  const [paymentsRefreshToken, refreshPayments] = React.useState(0);
  const [menuOptions, setMenuOptions] = React.useState<MenuItemRow[]>([]);
  // Dec 2026 (86'd items grey-out fix): menuOptions now carries the FULL
  // branch menu (including inactive/unsellable items) so MenuTilePicker's
  // own existing grey-out/"Unavailable" rendering actually has something to
  // render instead of a silently-vanished item. Every OTHER selection
  // surface here (the plain list-view Selects, Add-item-line defaults) must
  // keep offering only items a cashier can actually add — this derived,
  // filtered view is what they use instead.
  const sellableMenuOptions = menuOptions.filter((m) => m.isActive && m.isSellable);
  const [menuLoading, setMenuLoading] = React.useState(true);
  const [menuError, setMenuError] = React.useState("");
  const [loading, setLoading] = React.useState(true);
  const [ordersError, setOrdersError] = React.useState("");
  const [error, setError] = React.useState("");
  const [open, setOpen] = React.useState(false);
  const [channel, setChannel] = React.useState("DINE_IN");
  const [tableNo, setTableNo] = React.useState("");
  const [counterNo, setCounterNo] = React.useState("COUNTER_1");
  const [customerPhone, setCustomerPhone] = React.useState("");
  const [customerName, setCustomerName] = React.useState("");
  const [tenderType, setTenderType] = React.useState("CASH");
  const [tenderCurrencyCode, setTenderCurrencyCode] = React.useState("INR");
  const [currencyRates, setCurrencyRates] = React.useState<CurrencyRateRow[]>([]);
  // Nov 2026 (real-use audit): a real sit-down restaurant needs to comp a
  // discount (staff meal, complaint, birthday) at the moment a table is
  // actually settled — see applyOrderDiscount in pos-orders.ts. UI-only;
  // left blank, no discount is applied (the default, unchanged behavior).
  const [discountMode, setDiscountMode] = React.useState<"NONE" | "PERCENT" | "AMOUNT">("NONE");
  const [discountValue, setDiscountValue] = React.useState("");
  const [discountReason, setDiscountReason] = React.useState("");
  // Nov 2026 (Bill-Split, real-use audit): same POS_CASHIER permission as
  // Discount (owner's explicit decision — any Cashier, not Owner/Branch-
  // Manager-only). Only offered when settling an OPEN dine-in table, same
  // scope as Discount. UI-only state; left off, nothing changes.
  const [splitOn, setSplitOn] = React.useState(false);
  const [splitPortions, setSplitPortions] = React.useState<{ tenderType: string; amount: string }[]>([{ tenderType: "CASH", amount: "" }, { tenderType: "CASH", amount: "" }]);
  const [lines, setLines] = React.useState<{ menuItemId: string; qty: number }[]>([]);
  // Dec 2026 (safety-net request): "Clear items" wipes the in-progress New
  // Order lines instantly with no confirmation dialog (that would be one
  // extra click on every genuine clear, for a draft that never touched the
  // server). Instead, a brief "Undo clear" window replaces the Clear button
  // for a few seconds so an accidental tap is recoverable without re-adding
  // every item by hand. Purely local UI state -- never touches the server,
  // never interferes with order submission/mutation-lock logic below.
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
  const [newOrderItemsView, setNewOrderItemsView] = React.useState<"tiles" | "list">("tiles");
  const [busy, setBusy] = React.useState(false);
  const [result, setResult] = React.useState<OrderResult | null>(null);
  // Dec 2026 (Owner-requested, FAST_FOOD only): New Order used to collect
  // payment and commit (stock deduct + KOT dispatch + receipt) in one click.
  // FAST_FOOD branches now get an extra client-side-only review step first
  // -- "Confirm Order" just shows a bill preview (no network call yet, same
  // local prices already on screen); only "Payment Received" actually
  // submits, same submitOrder() as before. previewDocId then auto-opens the
  // real, server-verified final document for an immediate print, instead of
  // leaving the cashier to go find it in Documents history.
  const [billPreview, setBillPreview] = React.useState(false);
  const [previewDocId, setPreviewDocId] = React.useState<string | null>(null);
  const [openOrderTarget, setOpenOrderTarget] = React.useState<OrderRow | null>(null);
  const [openOrderMode, setOpenOrderMode] = React.useState<"ADD" | "SETTLE">("ADD");
  const [openOrderLines, setOpenOrderLines] = React.useState<{ menuItemId: string; qty: number }[]>([]);
  const orderAttempt = React.useRef<{ key: string; payload: Record<string, unknown>; hadUnknown?: boolean } | null>(null);
  const openOrderAttempt = React.useRef<{ kind: "ADD" | "SETTLE"; orderId: string; key: string; payload: Record<string, unknown>; hadUnknown?: boolean } | null>(null);
  const mutationLocked = !documentIntentReady || busy || !!orderAttempt.current || !!openOrderAttempt.current || !!sharedLock.current || !!pendingLifecycle.current || !!pendingDocuments.current;
  // Nov 2026 (Bill-Split): a client-side-only estimate of the amount still
  // due (pre-discount total minus the discount being entered in THIS same
  // dialog) purely to validate/guide the split portions before submit —
  // the server independently recomputes the real post-discount total and
  // is the actual source of truth (toPaise-exact match, see
  // pos-orders.ts's splitTenders), so a cent of client/server rounding
  // drift here can never let a bad split through.
  const splitTargetTotal = (() => {
    const total = Number(openOrderTarget?.totalAmount ?? 0);
    if (discountMode === "PERCENT" && discountValue) return Math.max(0, total * (1 - Number(discountValue) / 100));
    if (discountMode === "AMOUNT" && discountValue) return Math.max(0, total - Number(discountValue));
    return total;
  })();
  const splitSum = splitPortions.reduce((sum, portion) => sum + (Number(portion.amount) || 0), 0);
  const splitValid = splitPortions.length >= 2 && splitPortions.every(portion => portion.amount && Number(portion.amount) > 0) && Math.abs(splitSum - splitTargetTotal) < 0.005;

  const [ratesOpen, setRatesOpen] = React.useState(false);
  const [newCode, setNewCode] = React.useState("USD");
  const [newRate, setNewRate] = React.useState("");
  const [rateBusy, setRateBusy] = React.useState(false);
  const isOwner = actor.role === "SUPER_ADMIN";

  const [offerOpen, setOfferOpen] = React.useState(false);
  // Dec 2026 (Owner-requested UI/UX simplification audit): "Offer Alert"
  // (WhatsApp marketing) moved out of the main toolbar into a small
  // overflow/kebab menu so "New Order" is the single dominant action for
  // cashiers. Currency Rates stays where it is (already owner-gated).
  const [moreOpen, setMoreOpen] = React.useState(false);
  const [offerText, setOfferText] = React.useState("");
  const [offerValidUntil, setOfferValidUntil] = React.useState("");
  const [offerTargetCount, setOfferTargetCount] = React.useState<number | null>(null);
  const [offerBusy, setOfferBusy] = React.useState(false);
  const [offerResult, setOfferResult] = React.useState<{ targeted: number; sent: number; failed: number } | null>(null);

  const [salesRange, setSalesRange] = React.useState<{ from: string; to: string } | null>(null);
  const ordersUrl = "/api/pos/orders" + (() => {
    const parts: string[] = [];
    if (selected !== "all") parts.push(`branchId=${encodeURIComponent(selected)}`);
    if (salesRange) parts.push(`from=${encodeURIComponent(salesRange.from)}`, `to=${encodeURIComponent(salesRange.to)}`);
    return parts.length ? `?${parts.join("&")}` : "";
  })();
  const scopeKey = `${actor.id}:${selected}`;
  const [salesSummary, setSalesSummary] = React.useState<OrdersResponse["salesSummary"] | null>(null);
  const [visibilityTarget, setVisibilityTarget] = React.useState<OrderRow | null>(null);
  const [visibilityReason, setVisibilityReason] = React.useState("");
  const [visibilityBusy, setVisibilityBusy] = React.useState(false);
  const [visibilityUnknown, setVisibilityUnknown] = React.useState(false);
  const [visibilityMessage, setVisibilityMessage] = React.useState("");
  const visibilityInFlight = React.useRef(false);
  const listVersion = React.useRef(0);
  const mounted = React.useRef(true);
  React.useEffect(() => { mounted.current = true; return () => { mounted.current = false; listVersion.current++; }; }, []);

  const reloadOrders = React.useCallback(async (receipt?: OrderResult) => {
    if (!allowed || !mounted.current) return false;
    const version = ++listVersion.current;
    setLoading(true); setOrdersError(""); setOrders([]); setSalesSummary(null);
    // Do not retain a receipt while its current access is being rechecked.
    setResult(null);
    try {
      const data = await requestJson<OrdersResponse>(ordersUrl);
      if (!mounted.current || version !== listVersion.current) return false;
      const money = (v: unknown) => typeof v === "string" && /^\d+(?:\.\d{1,2})?$/.test(v) && Number.isFinite(Number(v));
      if (!Array.isArray(data.orders) || data.visibilityScope !== (isOwner ? "actual" : "access-filtered") ||
          !money(data.salesSummary?.visibleTotal) || (isOwner && (!money(data.salesSummary?.actualTotal) || !money(data.salesSummary?.privateTotal) || data.orders.some(o => typeof o.ownerOnly !== "boolean")))) {
        throw new Error("Something didn't load correctly — tap Reload orders. If this keeps happening, tell your manager.");
      }
      setOrders(data.orders); // Access filtering is exclusively the server's responsibility.
      if (receipt && data.orders.some(o => o.orderNumber === receipt.order.orderNumber)) setResult(receipt);
      setSalesSummary(isOwner ? data.salesSummary : { visibleTotal: data.salesSummary.visibleTotal });
      setVisibilityUnknown(false); setVisibilityTarget(null);
      return true;
    } catch (err) {
      if (mounted.current && version === listVersion.current) setOrdersError(err instanceof Error ? err.message : "Could not reload orders.");
      return false;
    } finally { if (mounted.current && version === listVersion.current) setLoading(false); }
  }, [allowed, ordersUrl, scopeKey, isOwner]);
  React.useEffect(() => { void reloadOrders(); return () => { listVersion.current++; }; }, [reloadOrders]);

  async function changeVisibility() {
    if (!isOwner || !visibilityTarget || mutationLocked || sharedLock.current || pendingLifecycle.current || visibilityBusy || visibilityInFlight.current || visibilityUnknown || loading || ordersError || visibilityReason.trim().length < 3 || visibilityReason.trim().length > 500) return;
    const target = visibilityTarget;
    const ownerOnly = !target.ownerOnly;
    visibilityInFlight.current = true; setVisibilityBusy(true); setVisibilityMessage("");
    try {
      const data = await requestJson<{ order: { id: string; ownerOnly: boolean }; changed: boolean }>(`/api/pos/orders/${encodeURIComponent(target.id)}/visibility`, { method: "PATCH", body: JSON.stringify({ ownerOnly, reason: visibilityReason.trim() }) });
      if (!mounted.current) return;
      if (data.order?.id !== target.id || data.order.ownerOnly !== ownerOnly || typeof data.changed !== "boolean") throw new Error("Unverified visibility acknowledgment");
      refreshLifecycle(value => value + 1); refreshDocuments(value => value + 1); refreshPayments(value => value + 1);
      setVisibilityTarget(null); setVisibilityReason(""); setVisibilityMessage(data.changed ? "Visibility change confirmed." : "Visibility already matched; no change needed.");
      notify(data.changed ? "Visibility change confirmed." : "Visibility already matched; no change needed.");
      // A confirmed PATCH stays confirmed even when this separate GET fails.
      const refreshed = await reloadOrders();
      if (mounted.current && !refreshed) setVisibilityMessage("Visibility change confirmed. Could not reload orders; reload the list, do not submit again.");
    } catch (err) {
      if (!mounted.current) return;
      if (err instanceof RequestJsonError && err.outcome === "rejected") { setVisibilityMessage(err.message); notifyError(err.message); }
      else {
        setVisibilityUnknown(true); setOrders([]); setSalesSummary(null); setResult(null);
        setVisibilityMessage("Visibility outcome unknown. The change may already be saved. Reload orders to check before making another change; do not retry blindly.");
        notifyError("Visibility outcome unknown. Reload orders before trying again.");
      }
    } finally { visibilityInFlight.current = false; if (mounted.current) setVisibilityBusy(false); }
  }

  React.useEffect(() => {
    let active = true;
    setMenuOptions([]); setMenuError("");
    if (!allowed || !orderBranchId) { setMenuLoading(false); return; }
    setMenuLoading(true);
    requestJson<{ menuItems: MenuItemRow[] }>(`/api/menu-items?branchId=${encodeURIComponent(orderBranchId)}`)
      .then((data) => { if (active) setMenuOptions(data.menuItems); })
      .catch((err) => { if (active) setMenuError(err instanceof Error ? err.message : "Could not load branch menu."); })
      .finally(() => { if (active) setMenuLoading(false); });
    return () => { active = false; };
  }, [allowed, orderBranchId]);

  React.useEffect(() => {
    if (!allowed) return;
    requestJson<{ currencyRates: CurrencyRateRow[] }>("/api/currency-rates").then((data) => setCurrencyRates(data.currencyRates)).catch(() => setCurrencyRates([]));
  }, [allowed]);

  function addLine() { setLines((prev) => [...prev, { menuItemId: sellableMenuOptions[0]?.id ?? "", qty: 1 }]); }
  function updateLine(index: number, patch: Partial<{ menuItemId: string; qty: number }>) { setLines((prev) => prev.map((line, i) => (i === index ? { ...line, ...patch } : line))); }
  function removeLine(index: number) { setLines((prev) => prev.filter((_, i) => i !== index)); }

  const canOrder = documentIntentReady && allowed && !!orderBranchId && !loading && !ordersError && !visibilityUnknown && !visibilityBusy && !menuLoading && !menuError && !shiftStatus.loading && !shiftStatus.error && !shiftStatus.pendingHandover;
  // Dec 2026 (Owner-requested usability audit): canOrder above is an AND of
  // 9 conditions — when New Order is greyed out, staff had no way to tell
  // WHY. This names the single blocking reason in plain language.
  const orderBlockReason = !documentIntentReady ? ""
    : !allowed ? uiText("POS access is required.", "POS access chahiye.")
    : !orderBranchId ? uiText("Select a branch first.", "Pehle branch select karo.")
    : loading ? uiText("Loading today's orders…", "Aaj ke orders load ho rahe hain…")
    : ordersError ? uiText("Orders failed to load — reload the page.", "Orders load nahi hue — page reload karo.")
    : visibilityUnknown ? uiText("Confirm the last visibility change before ordering.", "Order se pehle last visibility change confirm karo.")
    : visibilityBusy ? uiText("Saving a visibility change…", "Visibility change save ho raha hai…")
    : menuLoading ? uiText("Loading the menu…", "Menu load ho raha hai…")
    : menuError ? uiText("Menu failed to load — see the message above.", "Menu load nahi hua — upar ka message dekho.")
    : shiftStatus.loading ? uiText("Checking shift status…", "Shift status check ho raha hai…")
    : shiftStatus.error ? uiText("Shift status error — see the message below.", "Shift status error — neeche ka message dekho.")
    : shiftStatus.pendingHandover ? uiText("Accept the pending shift handover first.", "Pehle pending shift handover accept karo.")
    : mutationLocked ? uiText("Another action is in progress — wait a moment.", "Dusra action chal raha hai — thoda ruko.")
    : "";
  // Dec 2026 (Owner-requested UI/UX simplification audit): same
  // orderBlockReason pattern, but for the Settle dialog's submit button —
  // names WHY "Settle order" is disabled directly above the button instead
  // of only surfacing it after a failed scroll-and-find.
  const settleBlockReason = openOrderMode !== "SETTLE" || !openOrderTarget ? ""
    : busy || !!openOrderAttempt.current ? ""
    : !canOrder ? orderBlockReason
    : openOrderTarget.branchId !== orderBranchId ? uiText("Select this order's own branch first.", "Pehle is order ka apna branch select karo.")
    : discountMode !== "NONE" && !discountValue ? uiText("Discount amount chahiye.", "Discount amount chahiye.")
    : discountMode !== "NONE" && !discountReason.trim() ? uiText("Discount reason chahiye.", "Discount reason chahiye.")
    : splitOn && !splitValid ? uiText("Split amounts match nahi karte.", "Split amounts match nahi karte.")
    : "";
  React.useEffect(() => { if (!orderAttempt.current && (!allowed || !orderBranchId || ordersError || menuError || shiftStatus.loading || shiftStatus.error || shiftStatus.pendingHandover)) setOpen(false); }, [allowed, orderBranchId, ordersError, menuError, shiftStatus.loading, shiftStatus.error, shiftStatus.pendingHandover]);
  const orderInFlight = React.useRef(false);
  function beginOpenOrder(target: OrderRow, mode: "ADD" | "SETTLE") {
    if (!allowed || loading || ordersError || visibilityUnknown || visibilityBusy || sharedLock.current || pendingLifecycle.current || orderInFlight.current || orderAttempt.current || openOrderAttempt.current) return;
    setOpen(false); setOpenOrderMode(mode); setOpenOrderTarget(target); setError(""); setDiscountMode("NONE"); setDiscountValue(""); setDiscountReason(""); setSplitOn(false); setSplitPortions([{ tenderType: "CASH", amount: "" }, { tenderType: "CASH", amount: "" }]);
    setTenderType("CASH"); setTenderCurrencyCode("INR");
    setOpenOrderLines([]);
  }
  async function submitOrder() {
    if (!mounted.current || !canOrder || visibilityInFlight.current || busy || orderInFlight.current || openOrderAttempt.current || !lines.length || !acquireMutation("legacy")) return;
    orderInFlight.current = true;
    onPendingChange?.(true);
    setBusy(true); setError(""); setResult(null);
    try {
      const payload = orderAttempt.current?.payload ?? { branchId: orderBranchId, channel, tableNo, counterNo, customerPhone, customerName, tenderType, tenderCurrencyCode, lines, idempotencyKey: newAttemptKey() };
      orderAttempt.current ??= { key: String(payload.idempotencyKey), payload };
      const data = await requestJson<OrderResult>("/api/pos/orders", { method: "POST", body: JSON.stringify(payload) });
      orderAttempt.current = null;
      refreshLifecycle(value => value + 1); refreshDocuments(value => value + 1); refreshPayments(value => value + 1);
      setResult(data); setOpen(false); setBillPreview(false);
      if (operatingConcept === "FAST_FOOD" && data.finalDocument?.id) setPreviewDocId(data.finalDocument.id);
      setLines([]); setUndoLines(null); setTableNo(""); setCustomerPhone(""); setCustomerName(""); setTenderCurrencyCode("INR");
      if (!await reloadOrders(data)) setError("Order confirmed. Could not reload the order list; do not submit it again.");
      notify(`Order ${data.order.orderNumber} confirmed.`);
    } catch (err) {
      if (err instanceof RequestJsonError && err.outcome === "rejected" && !orderAttempt.current?.hadUnknown) orderAttempt.current = null;
      else if (orderAttempt.current) orderAttempt.current.hadUnknown = true;
      const message = orderAttempt.current ? "Order outcome unknown. Replay exact request with the same key; do not create a new order." : err instanceof Error ? err.message : "Order failed";
      setError(message); notifyError(message);
    }
    finally { orderInFlight.current = false; setBusy(false); if (!orderAttempt.current) { releaseMutation("legacy"); onPendingChange?.(false); } }
  }

  async function mutateOpenOrder() {
    if (!mounted.current || !openOrderTarget || busy || visibilityInFlight.current || orderInFlight.current || orderAttempt.current || !canOrder || openOrderTarget.branchId !== orderBranchId) return;
    if (openOrderAttempt.current && (openOrderAttempt.current.orderId !== openOrderTarget.id || openOrderAttempt.current.kind !== openOrderMode)) return;
    if (!acquireMutation("legacy")) return;
    orderInFlight.current = true;
    onPendingChange?.(true);
    const kind = openOrderMode;
    const payload = openOrderAttempt.current?.orderId === openOrderTarget.id && openOrderAttempt.current.kind === kind
      ? openOrderAttempt.current.payload
      : kind === "ADD" ? { lines: openOrderLines, idempotencyKey: newAttemptKey() } : {
          ...(splitOn ? { splitPayments: splitPortions.map(p => ({ tenderType: p.tenderType, amount: p.amount })) } : { tenderType, tenderCurrencyCode }),
          idempotencyKey: newAttemptKey(),
          ...(discountMode === "PERCENT" ? { discountPercent: discountValue, discountReason } : discountMode === "AMOUNT" ? { discountAmount: discountValue, discountReason } : {}),
        };
    openOrderAttempt.current ??= { kind, orderId: openOrderTarget.id, key: String(payload.idempotencyKey), payload };
    setBusy(true); setError("");
    try {
      const url = `/api/pos/orders/${encodeURIComponent(openOrderTarget.id)}/${kind === "ADD" ? "lines" : "settle"}`;
      const data = await requestJson<Record<string, unknown>>(url, { method: "POST", body: JSON.stringify(payload) });
      openOrderAttempt.current = null; setOpenOrderTarget(null); setOpenOrderLines([]); setDiscountMode("NONE"); setDiscountValue(""); setDiscountReason(""); setSplitOn(false); setSplitPortions([{ tenderType: "CASH", amount: "" }, { tenderType: "CASH", amount: "" }]);
      refreshLifecycle(value => value + 1); refreshDocuments(value => value + 1); refreshPayments(value => value + 1);
      if (kind === "SETTLE") {
        const settlement = data as unknown as OrderResult;
        const settlementResult = { ...settlement, order: { ...settlement.order, flow: "PRODUCTION_FIRST" as const }, kot: [], whatsapp: { attempted: false, sent: false } };
        if (!await reloadOrders(settlementResult)) setError("Settlement confirmed. Could not reload the order list; do not submit it again.");
        notify(settlement.receipt?.discountAmount && Number(settlement.receipt.discountAmount) > 0 ? `Order settled with a discount of TSh ${settlement.receipt.discountAmount}.` : "Order settled.");
        const unserved = (data as { unservedTicketCount?: number }).unservedTicketCount ?? 0;
        if (unserved > 0) notifyError(uiText(`Warning: order settled while ${unserved} kitchen/bar ticket(s) are still not served.`, `Warning: order settle ho gaya lekin ${unserved} kitchen/bar ticket(s) abhi tak serve nahi hui hai.`));
      } else {
        const dispatchResult = { ...(data as unknown as OrderResult), kot: [], receipt: null, whatsapp: { attempted: false, sent: false } };
        if (!await reloadOrders(dispatchResult)) setError("Items confirmed. Could not reload the order list; do not submit them again.");
        notify("Items added to order.");
      }
    } catch (err) {
      if (err instanceof RequestJsonError && err.outcome === "rejected" && !openOrderAttempt.current?.hadUnknown) openOrderAttempt.current = null;
      else if (openOrderAttempt.current) openOrderAttempt.current.hadUnknown = true;
      const message = openOrderAttempt.current ? "Open-order outcome unknown. Replay exact request with the same key; do not start another mutation." : err instanceof Error ? err.message : "Order update failed";
      setError(message); notifyError(message);
    } finally { orderInFlight.current = false; setBusy(false); if (!openOrderAttempt.current) { releaseMutation("legacy"); onPendingChange?.(false); } }
  }

  async function loadOfferTarget() {
    try {
      const url = "/api/whatsapp/offer-alert" + (orderBranchId ? `?branchId=${encodeURIComponent(orderBranchId)}` : "");
      const data = await requestJson<{ targetCount: number }>(url);
      setOfferTargetCount(data.targetCount);
    } catch { setOfferTargetCount(null); }
  }

  async function sendOffer() {
    if (!documentIntentReady) return;
    setOfferBusy(true); setError(""); setOfferResult(null);
    try {
      const data = await requestJson<{ targeted: number; sent: number; failed: number }>("/api/whatsapp/offer-alert", { method: "POST", body: JSON.stringify({ branchId: orderBranchId || undefined, offerText, validUntil: offerValidUntil }) });
      setOfferResult(data);
      notify(`Offer sent to ${data.sent} / ${data.targeted} customers.`);
    } catch (err) { const message = err instanceof Error ? err.message : "Offer send failed"; setError(message); notifyError(message); }
    finally { setOfferBusy(false); }
  }

  async function saveRate() {
    if (!documentIntentReady) return;
    setRateBusy(true); setError("");
    try {
      await requestJson("/api/currency-rates", { method: "POST", body: JSON.stringify({ currencyCode: newCode, rateToInr: Number(newRate) }) });
      const data = await requestJson<{ currencyRates: CurrencyRateRow[] }>("/api/currency-rates");
      setCurrencyRates(data.currencyRates);
      setNewRate("");
      notify("Rate saved.");
    } catch (err) { const message = err instanceof Error ? err.message : "Save failed"; setError(message); notifyError(message); }
    finally { setRateBusy(false); }
  }

  return (
    <AppShell activeHref="/pos">
      <ToastHost />
      <PageHeader title={uiText("POS / Cashier")} description={uiText("Fast-food and non-dine-in orders are paid first. Conventional dine-in validates and posts stock when KOT/BOT tickets are dispatched, then creates the receipt when payment is settled.")}>
        <div className="flex flex-wrap gap-2">
        <PwaInstall scope="/pos" />
        {isOwner && <Dialog open={ratesOpen} onOpenChange={(v) => { setRatesOpen(v); if (v) setError(""); }}>
          <DialogTrigger asChild><Button size="sm" variant="outline">{uiText("Currency Rates")}</Button></DialogTrigger>
          <DialogContent><DialogHeader><DialogTitle>{uiText("Exchange Rates")}</DialogTitle><DialogDescription>{uiText("1 unit of the foreign currency = this many TSh. Each order locks in the rate at sale time — changing it here never alters past orders.", "1 unit foreign currency = itne TSh. Har order apne time ka rate lock kar leta hai — yahan change karne se purane orders nahi badalte.")}</DialogDescription></DialogHeader>
            {error && <p role="alert" className="text-destructive"><ErrorText error={error} uiText={uiText} /></p>}
              {error && isEscalatableError(error) && <EscalateToOwnerButton screen="POS" errorMessage={error} />}
            <Table><TableHeader><TableRow><TableHead>{uiText("Currency")}</TableHead><TableHead>{uiText("Rate (TSh)")}</TableHead><TableHead>{uiText("Updated")}</TableHead></TableRow></TableHeader><TableBody>
              {currencyRates.map((r) => <TableRow key={r.id}><TableCell>{r.currencyCode}</TableCell><TableCell>TSh {r.rateToInr}</TableCell><TableCell className="text-xs text-muted-foreground">{new Date(r.updatedAt).toLocaleDateString("en-GB")}</TableCell></TableRow>)}
            </TableBody></Table>
            {!currencyRates.length && <p className="text-sm text-muted-foreground">{uiText("No rates configured yet.")}</p>}
            <div className="flex items-end gap-2 pt-2">
              <label className="block space-y-1 text-xs font-medium"><span>{uiText("Code")}</span><Input className="w-20 uppercase" maxLength={3} value={newCode} onChange={(e) => setNewCode(e.target.value.toUpperCase())} placeholder="USD" /></label>
              <label className="block flex-1 space-y-1 text-xs font-medium"><span>{uiText("Rate to TSh")}</span><Input type="number" min="0.000001" step="0.000001" value={newRate} onChange={(e) => setNewRate(e.target.value)} placeholder="2500.00" /></label>
              <Button disabled={rateBusy || !newCode || !newRate} onClick={saveRate}>{rateBusy ? uiText("Saving…") : uiText("Save Rate")}</Button>
            </div>
            <DialogFooter><Button type="button" variant="outline" onClick={() => setRatesOpen(false)}>{uiText("Close")}</Button></DialogFooter>
          </DialogContent>
        </Dialog>}
        {allowed && <Dialog open={offerOpen} onOpenChange={(v) => { setOfferOpen(v); setMoreOpen(false); if (v) { setError(""); setOfferResult(null); setOfferText(""); setOfferValidUntil(""); void loadOfferTarget(); } }}>
          <div className="relative">
            <Button type="button" size="sm" variant="ghost" aria-label={uiText("More actions", "Aur actions")} onClick={() => setMoreOpen(v => !v)}><MoreVertical className="size-4" /></Button>
            {moreOpen && <div className="absolute right-0 top-full z-20 mt-1 w-44 space-y-1 rounded-md border bg-card p-1.5 shadow-lg shadow-black/10">
              <DialogTrigger asChild><Button type="button" size="sm" variant="ghost" className="w-full justify-start gap-1.5"><MessageCircle className="size-4" /> {uiText("Offer Alert")}</Button></DialogTrigger>
            </div>}
          </div>
          <DialogContent><DialogHeader><DialogTitle>{uiText("WhatsApp Offer Alert")}</DialogTitle><DialogDescription>{uiText("Sends to every distinct customer WhatsApp number captured on a past order in this scope — not a fabricated list.", "Is scope mein jin past orders mein customer WhatsApp number capture hua hai, sabko bhejta hai — koi fake list nahi.")}</DialogDescription></DialogHeader>
            {error && <p role="alert" className="text-destructive"><ErrorText error={error} uiText={uiText} /></p>}
              {error && isEscalatableError(error) && <EscalateToOwnerButton screen="POS" errorMessage={error} />}
            <p className="text-sm">{uiText("Target customers:")} <strong>{offerTargetCount ?? "…"}</strong></p>
            <label className="block space-y-1 text-xs font-medium"><span>{uiText("Offer text")}</span><textarea className={inputClass} rows={3} value={offerText} onChange={(e) => setOfferText(e.target.value)} placeholder={uiText("20% off on all starters today!")} /></label>
            <label className="block space-y-1 text-xs font-medium"><span>{uiText("Valid until (optional)")}</span><Input value={offerValidUntil} onChange={(e) => setOfferValidUntil(e.target.value)} placeholder="31 Oct" /></label>
            {offerResult && <p className="text-sm">{uiText("Sent:")} {offerResult.sent} / {offerResult.targeted} {offerResult.failed > 0 && <span className="text-destructive">({offerResult.failed} {uiText("failed")})</span>}</p>}
            <DialogFooter><Button type="button" variant="outline" onClick={() => setOfferOpen(false)}>{uiText("Close")}</Button><Button disabled={offerBusy || !offerText.trim() || !offerTargetCount} onClick={sendOffer}>{offerBusy ? uiText("Sending…") : uiText("Send Offer Alert")}</Button></DialogFooter>
          </DialogContent>
        </Dialog>}
        {allowed && <Dialog open={open && (canOrder || !!orderAttempt.current)} onOpenChange={(v) => { if (!v && orderAttempt.current) return; if (v && (!canOrder || orderInFlight.current || orderAttempt.current || openOrderAttempt.current)) return; setOpen(v); if (v) { setResult(null); setError(""); setLines([]); setBillPreview(false); setUndoLines(null); } }}>
          <div className="flex flex-col items-start gap-1">
            <DialogTrigger asChild><Button size="sm" disabled={!canOrder || mutationLocked}><Plus /> {uiText("New Order")}</Button></DialogTrigger>
            {!canOrder && orderBlockReason && <p className="text-[11px] text-muted-foreground">{orderBlockReason}</p>}
          </div>
          <DialogContent>
            <DialogHeader><DialogTitle>{uiText("New Order")}</DialogTitle><DialogDescription>{uiText(isFastFood && billPreview ? "Review the bill with the customer, then confirm payment received." : operatingConcept === "CONVENTIONAL" && channel === "DINE_IN" ? "This validates and posts stock, opens the table, and dispatches KOT/BOT tickets. Payment and receipt happen at settlement." : "Confirm records payment, deducts real branch inventory, and creates tickets plus receipt atomically.")}</DialogDescription></DialogHeader>
            {pendingScopeMessage && <p role="alert">{uiText(pendingScopeMessage)}</p>}
            {!orderBranchId ? <p role="alert" className="text-destructive">{uiText("Select a branch first.")}</p> : isFastFood && billPreview ? <>
              {/* Dec 2026 (Owner-requested): a client-side-only bill preview --
                  no network call has happened yet, nothing is committed. Prices
                  are the exact same ones already shown in the item picker; the
                  real, final, server-verified document only appears after
                  "Payment Received" actually submits. */}
              {error && <p role="alert" className="text-destructive"><ErrorText error={error} uiText={uiText} /></p>}
              {error && isEscalatableError(error) && <EscalateToOwnerButton screen="POS" errorMessage={error} />}
              <div className="rounded-lg border bg-muted/30 p-4 space-y-2">
                <p className="text-xs font-medium text-muted-foreground">{uiText("Bill preview — not yet charged", "Bill preview — abhi charge nahi hua")}</p>
                <ul className="space-y-1 text-sm">{lines.map((line, i) => { const item = menuOptions.find(m => m.id === line.menuItemId); return <li key={i} className="flex justify-between gap-3"><span>{item?.name ?? line.menuItemId} × {line.qty}</span><span className="tabular-nums">{formatInr(Number(item?.price ?? 0) * line.qty)}</span></li>; })}</ul>
                <div className="flex justify-between border-t pt-2 text-base font-semibold"><span>{uiText("Estimated total")}</span><span className="tabular-nums">{formatInr(lines.reduce((sum, line) => sum + Number(menuOptions.find(m => m.id === line.menuItemId)?.price ?? 0) * line.qty, 0))}</span></div>
                <p className="text-xs text-muted-foreground">{uiText("Exact tax breakdown and receipt number are assigned when payment is confirmed.", "Payment confirm hote hi exact tax breakdown aur receipt number milega.")}</p>
              </div>
            </> : <fieldset disabled={mutationLocked} className="space-y-3">
              {error && <p role="alert" className="text-destructive"><ErrorText error={error} uiText={uiText} /></p>}
              {error && isEscalatableError(error) && <EscalateToOwnerButton screen="POS" errorMessage={error} />}
              <div className="grid grid-cols-2 gap-3">
                <label className="block space-y-1 text-xs font-medium"><span>{uiText("Channel")}</span><Select value={channel} onChange={(e) => setChannel(e.target.value)}><option value="DINE_IN">{uiText("Dine-in")}</option><option value="TAKEAWAY">{uiText("Takeaway")}</option><option value="PIKI">{uiText("Piki")}</option><option value="BOLT_FOOD">{uiText("Bolt Food")}</option><option value="SELCOM_DUKA">{uiText("Selcom Duka")}</option><option value="KUKURICO">{uiText("Kukurico")}</option></Select></label>
                <label className="block space-y-1 text-xs font-medium"><span>{uiText("Table no.")}</span><Input value={tableNo} onChange={(e) => setTableNo(e.target.value)} placeholder="T-12" /></label>
              </div>
              <div className="grid grid-cols-2 gap-3">
                {channel === "TAKEAWAY" && <label className="block space-y-1 text-xs font-medium"><span>{uiText("Counter")}</span><Select value={counterNo} onChange={(e) => setCounterNo(e.target.value)}><option value="COUNTER_1">{uiText("Counter 1")}</option><option value="COUNTER_2">{uiText("Counter 2")}</option></Select></label>}
                <label className="block space-y-1 text-xs font-medium"><span>{uiText("Payment method", "Payment method")}</span><Select value={tenderType} onChange={(e) => setTenderType(e.target.value)}><option value="CASH">{uiText("Cash")}</option><option value="UPI">{uiText("Mobile Money")}</option><option value="CREDIT_CARD">{uiText("Credit Card")}</option><option value="DEBIT_CARD">{uiText("Debit Card")}</option></Select></label>
              </div>
              <label className="block space-y-1 text-xs font-medium"><span>{uiText("Payment currency")}</span><Select value={tenderCurrencyCode} onChange={(e) => setTenderCurrencyCode(e.target.value)}><option value="INR">{uiText("TZS (TSh)")}</option>{currencyRates.map((r) => <option key={r.id} value={r.currencyCode}>{r.currencyCode} (1 = TSh {r.rateToInr})</option>)}</Select></label>
              <div className="grid grid-cols-2 gap-3">
                <label className="block space-y-1 text-xs font-medium"><span>{uiText("Customer name (optional)")}</span><Input value={customerName} onChange={(e) => setCustomerName(e.target.value)} placeholder={uiText("Rahul")} /></label>
                <label className="block space-y-1 text-xs font-medium"><span>{uiText("Customer WhatsApp (optional)")}</span><Input value={customerPhone} onChange={(e) => setCustomerPhone(e.target.value)} placeholder="712 345 678" /></label>
              </div>
              <div className="space-y-2">
                <MenuTilePicker items={menuOptions} lines={lines} setLines={setLines} disabled={!menuOptions.length} view={newOrderItemsView} onViewChange={setNewOrderItemsView} />
                {lines.length > 0 && <Button type="button" variant="outline" size="sm" onClick={clearLinesWithUndo}>{uiText("Clear items", "Items clear karo")}</Button>}
                {lines.length === 0 && undoLines && undoLines.length > 0 && <Button type="button" variant="outline" size="sm" onClick={undoClearLines}>{uiText("Undo clear", "Clear undo karo")}</Button>}
                {newOrderItemsView === "list" && <>
                  {lines.map((line, i) => <div key={i} className="flex gap-2">
                    <Select value={line.menuItemId} onChange={(e) => updateLine(i, { menuItemId: e.target.value })}>{menuOptions.map((m) => <option key={m.id} value={m.id} disabled={!m.isActive || !m.isSellable}>{m.name} ({formatInr(Number(m.price))}){!m.isActive || !m.isSellable ? " — Unavailable" : ""}</option>)}</Select>
                    <Input type="number" min={1} max={500} className="w-20" value={line.qty} onChange={(e) => updateLine(i, { qty: Math.max(1, Number(e.target.value) || 1) })} />
                    <Button type="button" variant="outline" size="sm" onClick={() => removeLine(i)}>{uiText("Remove")}</Button>
                  </div>)}
                  <Button type="button" variant="outline" size="sm" disabled={!menuOptions.length} onClick={addLine}>{uiText("Add Item Line")}</Button>
                </>}
                {!menuOptions.length && <p className="text-xs text-muted-foreground">{uiText("No sellable menu items in this branch — add some on the Menu & BOM page.")}</p>}
              </div>
            </fieldset>}
            <DialogFooter>
              {isFastFood && billPreview ? <>
                <Button variant="outline" disabled={busy || !!orderAttempt.current} onClick={() => setBillPreview(false)}>{uiText("Back")}</Button>
                <Button disabled={busy || !canOrder || !lines.length} onClick={submitOrder}>{busy ? uiText("Confirming…") : uiText(orderAttempt.current ? "Connection lost — tap to confirm (safe, no double charge)" : "Payment Received", orderAttempt.current ? "Connection issue — tap karo confirm karne ke liye (safe hai)" : "Payment Received")}</Button>
              </> : <>
                <Button variant="outline" disabled={busy || !!orderAttempt.current} onClick={() => setOpen(false)}>{uiText("Cancel")}</Button>
                <Button disabled={busy || !canOrder || !lines.length} onClick={isFastFood ? () => setBillPreview(true) : submitOrder}>{busy ? uiText("Placing…") : uiText(orderAttempt.current ? "Connection lost — tap to confirm (safe, no double charge)" : isFastFood ? "Review Bill" : "Send to Kitchen", orderAttempt.current ? "Connection issue — tap karo confirm karne ke liye (safe hai)" : isFastFood ? "Bill Review Karo" : "Kitchen ko Bhejo")}</Button>
              </>}
            </DialogFooter>

          </DialogContent>
        </Dialog>}
        {/* Dec 2026 (FAST_FOOD Payment Received flow): pops up the real,
            server-verified final document immediately after payment is
            confirmed, with its own existing Print button -- no separate
            trip to Documents history needed. */}
        <PosDocumentPreview documentId={previewDocId} onClose={() => setPreviewDocId(null)} />
        </div>
      </PageHeader>
      <PendingWorkWidget />

      {!allowed ? <p role="alert">{uiText("POS / Cashier permission is required.")}</p> : <ShiftHandoverGate branchId={orderBranchId} pendingHandover={shiftStatus.pendingHandover} loading={shiftStatus.loading} error={shiftStatus.error} onRetry={shiftStatus.reload} onAccepted={shiftStatus.reload}><>
        {pendingScopeMessage && <p role="alert">{uiText(pendingScopeMessage)}</p>}
        {menuError && <p role="alert" className="mb-4 text-destructive">{uiText(menuError)} {uiText("Reload the page to reload the branch menu.")}</p>}
        {error && !open && <p role="alert" className="mb-4 text-destructive"><ErrorText error={error} uiText={uiText} /></p>}
        {error && !open && isEscalatableError(error) && <EscalateToOwnerButton screen="POS" errorMessage={error} />}
            {result && <div role="status" className="mt-3 space-y-3 rounded-xl border border-chart-2/30 bg-chart-2/5 p-4 text-sm shadow-sm shadow-black/5">
              <p className="flex items-center gap-2 font-semibold text-foreground"><Receipt className="size-4 shrink-0 text-chart-2" aria-hidden /> {uiText("Order")} {result.order.orderNumber} {result.order.status === "OPEN" ? uiText("opened and sent to production.") : uiText("confirmed.")}</p>
              {result.order.pickupToken && <p role="status" className="inline-flex items-center gap-1.5 rounded-full border border-chart-2/40 bg-card px-3 py-1 text-lg font-bold">{uiText("Pickup token:")} {result.order.pickupToken}</p>}
              {result.finalDocument && <p>{uiText("Bill ready:")} {result.finalDocument.number}. {uiText("View or print it in Documents history above.")}</p>}
              {result.documentUnavailableReason && <p role="status">Immutable final document unavailable: {result.documentUnavailableReason}. Existing receipt/payment is unchanged; missing legacy snapshots are not fabricated.</p>}
              {result.tickets?.map(ticket => <div key={ticket.ticketNumber}><p className="font-medium">{ticket.ticketType} — {ticket.ticketNumber}{ticket.pickupToken ? ` (${uiText("Pickup")} ${ticket.pickupToken})` : ""}</p><ul className="list-disc pl-5">{ticket.lines.map((line, i) => <li key={i}>{line.name} × {line.qty}</li>)}</ul></div>)}
              {!result.tickets?.length && !!result.kot.length && <div><p className="font-medium">{uiText("KOT (kitchen copy, no price)")}</p><ul className="list-disc pl-5">{result.kot.map((k, i) => <li key={i}>{k.name} × {k.qty}</li>)}</ul></div>}
              {result.receipt && <div><p className="font-medium">{uiText("Receipt")} {result.receipt.receiptNumber}{result.receipt.pickupToken ? ` — ${uiText("Pickup")} ${result.receipt.pickupToken}` : ""}</p><ul className="list-disc pl-5">{result.receipt.lines.map((l, i) => <li key={i}>{l.name} × {l.qty} = {formatInr(Number(l.lineTotal))}</li>)}</ul>
                <p className="font-medium">{uiText("Total:")} {formatInr(Number(result.receipt.totalAmount))}</p>
                {result.receipt.currency && <p className="text-sm">{uiText("Payable in")} {result.receipt.currency.tenderCurrencyCode}: <strong>{result.receipt.currency.tenderCurrencyAmount}</strong> ({uiText("rate")} TSh {result.receipt.currency.fxRateToInr})</p>}
              </div>}
              <p className="text-xs text-muted-foreground">{result.order.status === "PAID" && result.order.flow === "PRODUCTION_FIRST" ? uiText("No additional stock deducted at settlement; stock was already posted with the KOT/BOT tickets.") : result.order.status === "OPEN" ? <>{uiText("Inventory posted at ticket dispatch:")} {result.inventoryDeducted.map((d) => `${d.qtyDeducted}`).join(", ") || uiText("none (no BOM configured)")}</> : <>{uiText("Inventory deducted:")} {result.inventoryDeducted.map((d) => `${d.qtyDeducted}`).join(", ") || uiText("none (no BOM configured)")}</>}</p>
              {result.whatsapp?.attempted && <p className={result.whatsapp.sent ? "text-sm" : "text-sm text-destructive"}>{result.whatsapp.sent ? uiText("WhatsApp thank-you sent.", "WhatsApp Thank You bhej diya.") : uiText("WhatsApp thank-you was not sent:", "WhatsApp Thank You nahi bheja:") + " " + result.whatsapp.error}</p>}
            </div>}
        {isOwner && <Dialog open={!!visibilityTarget} onOpenChange={(v) => { if (!v && !visibilityBusy) setVisibilityTarget(null); }}>
          <DialogContent>
            <DialogHeader><DialogTitle>{uiText(visibilityTarget?.ownerOnly ? "Restore staff visibility" : "Make Owner-only")}</DialogTitle><DialogDescription>{uiText("Only operational visibility changes. Actual sales, tax, inventory and cash remain unchanged. Previously downloaded receipts cannot be revoked.")}</DialogDescription></DialogHeader>
            <p className="text-sm">{visibilityTarget?.orderNumber}</p>
            <label className="block space-y-1 text-sm"><span>{uiText("Reason (3–500 characters)")}</span><textarea className={inputClass} minLength={3} maxLength={500} value={visibilityReason} disabled={visibilityBusy || visibilityUnknown} onChange={(e) => setVisibilityReason(e.target.value)} /></label>
            {visibilityMessage && <p role="status" className="text-sm">{uiText(visibilityMessage)}</p>}
            <DialogFooter><Button variant="outline" disabled={visibilityBusy} onClick={() => setVisibilityTarget(null)}>{uiText("Cancel")}</Button>
              {visibilityUnknown ? <Button disabled={loading || visibilityBusy} onClick={() => reloadOrders()}>{uiText("Reload orders")}</Button> : <Button disabled={visibilityBusy || loading || !!ordersError || visibilityReason.trim().length < 3 || visibilityReason.trim().length > 500} onClick={changeVisibility}>{uiText(visibilityBusy ? "Saving…" : visibilityTarget?.ownerOnly ? "Confirm restore" : "Confirm Owner-only")}</Button>}
            </DialogFooter>
          </DialogContent>
        </Dialog>}
        <Dialog open={!!openOrderTarget} onOpenChange={(value) => { if (!value && !busy && !openOrderAttempt.current) { setOpenOrderTarget(null); setOpenOrderLines([]); } }}>
          <DialogContent><DialogHeader><DialogTitle>{uiText(openOrderMode === "ADD" ? "Add items" : "Settle order")}</DialogTitle><DialogDescription>{uiText(openOrderMode === "ADD" ? "New lines validate and post their stock once, then dispatch fresh KOT/BOT tickets." : "Settlement records tender, creates the receipt and marks the already-posted order PAID without deducting stock again.")}</DialogDescription></DialogHeader>
            <p className="text-sm font-medium">{openOrderTarget?.orderNumber}</p>
            {pendingScopeMessage && <p role="alert">{uiText(pendingScopeMessage)}</p>}
            {openOrderTarget && openOrderTarget.branchId !== orderBranchId && <p role="alert">{uiText(`Select ${branches.find(branch => branch.id === openOrderTarget.branchId)?.name ?? openOrderTarget.branchId} as the explicit branch before updating this order. Its menu, shift and payment context must match.`)}</p>}
            {error && <p role="alert" className="text-destructive"><ErrorText error={error} uiText={uiText} /></p>}
              {error && isEscalatableError(error) && <EscalateToOwnerButton screen="POS" errorMessage={error} />}
            <fieldset disabled={mutationLocked || !canOrder || openOrderTarget?.branchId !== orderBranchId}>
            {openOrderMode === "ADD" ? <div className="space-y-2">
              {openOrderLines.map((line, index) => <div key={index} className="flex gap-2"><Select value={line.menuItemId} onChange={event => setOpenOrderLines(current => current.map((row, i) => i === index ? { ...row, menuItemId: event.target.value } : row))}>{menuOptions.map(item => <option key={item.id} value={item.id} disabled={!item.isActive || !item.isSellable}>{item.name}{!item.isActive || !item.isSellable ? " — Unavailable" : ""}</option>)}</Select><Input className="w-20" type="number" min={1} max={500} value={line.qty} onChange={event => setOpenOrderLines(current => current.map((row, i) => i === index ? { ...row, qty: Math.max(1, Number(event.target.value) || 1) } : row))} /><Button variant="outline" onClick={() => setOpenOrderLines(current => current.filter((_, i) => i !== index))}>{uiText("Remove")}</Button></div>)}
              <Button variant="outline" disabled={!sellableMenuOptions.length} onClick={() => setOpenOrderLines(current => [...current, { menuItemId: sellableMenuOptions[0]?.id ?? "", qty: 1 }])}>{uiText("Add Item Line")}</Button>
            </div> : <div className="space-y-3">
              {!splitOn && <div className="grid grid-cols-2 gap-3"><label className="space-y-1 text-xs"><span>{uiText("Payment method", "Payment method")}</span><Select value={tenderType} onChange={event => setTenderType(event.target.value)}><option value="CASH">{uiText("Cash")}</option><option value="UPI">{uiText("Mobile Money")}</option><option value="CREDIT_CARD">{uiText("Credit Card")}</option><option value="DEBIT_CARD">{uiText("Debit Card")}</option></Select></label><label className="space-y-1 text-xs"><span>{uiText("Payment currency")}</span><Select value={tenderCurrencyCode} onChange={event => setTenderCurrencyCode(event.target.value)}><option value="INR">{uiText("TZS (TSh)")}</option>{currencyRates.map(rate => <option key={rate.id} value={rate.currencyCode}>{rate.currencyCode}</option>)}</Select></label></div>}
              <div className="rounded-md border p-2 space-y-2">
                <label className="space-y-1 text-xs"><span>{uiText("Discount (optional — staff meal, birthday, complaint comp)", "Discount (optional — staff meal, birthday, complaint comp)")}</span><Select value={discountMode} onChange={event => { setDiscountMode(event.target.value as "NONE" | "PERCENT" | "AMOUNT"); setDiscountValue(""); }}><option value="NONE">{uiText("No discount", "Koi discount nahi")}</option><option value="PERCENT">{uiText("Percent off", "Percent off")}</option><option value="AMOUNT">{uiText("Flat TSh off", "Flat TSh off")}</option></Select></label>
                {discountMode !== "NONE" && <div className="grid grid-cols-2 gap-2">
                  <label className="space-y-1 text-xs"><span>{discountMode === "PERCENT" ? uiText("Discount %") : uiText("Discount (TSh)")}</span><Input type="number" min="0" max={discountMode === "PERCENT" ? "100" : undefined} step="0.01" value={discountValue} onChange={event => setDiscountValue(event.target.value)} /></label>
                  <label className="space-y-1 text-xs"><span>{uiText("Reason (required)", "Reason (zaroori hai)")}</span>
                    <div className="flex flex-wrap gap-1.5 pb-1">{REASON_PRESETS.map(preset => <button key={preset} type="button" className="rounded-full border px-2.5 py-0.5 text-[11px] transition-colors hover:bg-accent hover:text-accent-foreground" onClick={() => setDiscountReason(preset)}>{preset}</button>)}</div>
                    <Input maxLength={200} value={discountReason} onChange={event => setDiscountReason(event.target.value)} placeholder={uiText("e.g. staff meal", "jaise staff meal")} /></label>
                </div>}
              </div>
              {/* Nov 2026 (Bill-Split, real-use audit): any Cashier can split a
                  table's bill between several guests/tenders — same POS_CASHIER
                  permission as Discount above, per the owner's explicit decision. */}
              <div className="rounded-md border p-2 space-y-2">
                <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={splitOn} onChange={event => setSplitOn(event.target.checked)} /><span>{uiText("Split this bill between multiple payments (e.g. half cash, half card)", "Bill ko multiple payments me split karo (jaise half cash, half card)")}</span></label>
                {splitOn && <div className="space-y-2">
                  {splitPortions.map((portion, index) => <div key={index} className="flex gap-2">
                    <Select value={portion.tenderType} onChange={event => setSplitPortions(current => current.map((row, i) => i === index ? { ...row, tenderType: event.target.value } : row))}><option value="CASH">{uiText("Cash")}</option><option value="UPI">{uiText("Mobile Money")}</option><option value="CREDIT_CARD">{uiText("Credit Card")}</option><option value="DEBIT_CARD">{uiText("Debit Card")}</option></Select>
                    <Input type="number" min="0" step="0.01" placeholder={uiText("Amount (TSh)")} value={portion.amount} onChange={event => setSplitPortions(current => {
                      const updated = current.map((row, i) => i === index ? { ...row, amount: event.target.value } : row);
                      // Dec 2026 (UX): once every portion but one has an amount
                      // typed in, auto-compute the exact remainder for that
                      // last portion instead of making the cashier do mental
                      // math -- it stays a normal, editable Input afterward.
                      const emptyIndexes = updated.map((row, i) => row.amount.trim() === "" ? i : -1).filter(i => i >= 0);
                      if (emptyIndexes.length === 1 && emptyIndexes[0] !== index) {
                        const remainderIndex = emptyIndexes[0];
                        const totalCents = Math.round(splitTargetTotal * 100);
                        const filledCents = updated.reduce((sum, row, i) => i === remainderIndex ? sum : sum + Math.round((Number(row.amount) || 0) * 100), 0);
                        updated[remainderIndex] = { ...updated[remainderIndex], amount: ((totalCents - filledCents) / 100).toFixed(2) };
                      }
                      return updated;
                    })} />
                    {splitPortions.length > 2 && <Button variant="outline" onClick={() => setSplitPortions(current => current.filter((_, i) => i !== index))}>{uiText("Remove")}</Button>}
                  </div>)}
                  <div className="flex gap-2">
                    <Button variant="outline" disabled={splitPortions.length >= 6} onClick={() => setSplitPortions(current => [...current, { tenderType: "CASH", amount: "" }])}>{uiText("Add another portion", "Ek aur portion jodo")}</Button>
                    <Button variant="outline" onClick={() => {
                      const n = splitPortions.length;
                      const totalCents = Math.round(splitTargetTotal * 100);
                      const base = Math.floor(totalCents / n);
                      const remainder = totalCents - base * n;
                      setSplitPortions(current => current.map((row, i) => ({ ...row, amount: ((base + (i === 0 ? remainder : 0)) / 100).toFixed(2) })));
                    }}>{uiText(`Split evenly (${splitPortions.length} ways)`, `Barabar split karo (${splitPortions.length} logo me)`)}</Button>
                  </div>
                  <p className="text-xs">{uiText(`Portions total TSh ${splitSum.toFixed(2)} of TSh ${splitTargetTotal.toFixed(2)} due.`, `Portions ka total TSh ${splitSum.toFixed(2)} hai, bill TSh ${splitTargetTotal.toFixed(2)} ka hai.`)} <span className={Math.abs(splitSum - splitTargetTotal) < 0.005 ? "font-semibold text-success" : "font-semibold text-destructive"}>{uiText(`Remaining: TSh ${(splitTargetTotal - splitSum).toFixed(2)}`, `Bacha hua: TSh ${(splitTargetTotal - splitSum).toFixed(2)}`)}</span></p>
                </div>}
              </div>
            </div>}
            </fieldset>
            {openOrderMode === "SETTLE" && settleBlockReason && <p className="text-[11px] text-muted-foreground">{settleBlockReason}</p>}
            <DialogFooter><Button variant="outline" disabled={busy || !!openOrderAttempt.current} onClick={() => { if (!orderInFlight.current && !openOrderAttempt.current) setOpenOrderTarget(null); }}>{uiText("Cancel")}</Button><Button disabled={busy || !canOrder || openOrderTarget?.branchId !== orderBranchId || (openOrderMode === "ADD" && !openOrderLines.length) || (openOrderMode === "SETTLE" && discountMode !== "NONE" && (!discountValue || !discountReason.trim())) || (openOrderMode === "SETTLE" && splitOn && !splitValid)} onClick={mutateOpenOrder}>{busy ? uiText("Saving…") : uiText(openOrderAttempt.current ? "Connection lost — tap to confirm (safe, no double charge)" : openOrderMode === "ADD" ? "Add items" : "Settle order", openOrderAttempt.current ? "Connection issue — tap karo confirm karne ke liye (safe hai)" : openOrderMode === "ADD" ? "Add items" : "Settle order")}</Button></DialogFooter>
          </DialogContent>
        </Dialog>
        {/* Dec 2026 (Owner-requested: "page ko lamba scroll down nahi karna
            pade") — the 4 heavy sections below (tables/service, document
            history, payment history+void, today's sales) used to render one
            after another in one long vertical stack. Split into tabs so each
            is reachable in one click instead of a long scroll; the New Order
            dialog, receipt/result banner and both edit dialogs above are
            unaffected (they were never part of the scroll problem). */}
        <Tabs defaultValue="orders" className="mt-4">
          <TabsList>
            <TabsTrigger value="orders" className="gap-1.5"><ShoppingCart className="size-4" aria-hidden /> {uiText("Tables & Service", "Tables & Service")}</TabsTrigger>
            <TabsTrigger value="documents" className="gap-1.5"><FileText className="size-4" aria-hidden /> {uiText("Documents", "Documents")}</TabsTrigger>
            <TabsTrigger value="payments" className="gap-1.5"><CreditCard className="size-4" aria-hidden /> {uiText("Payments & Void", "Payments & Void")}</TabsTrigger>
            <TabsTrigger value="sales" className="gap-1.5"><TrendingUp className="size-4" aria-hidden /> {uiText("Today's Sales", "Today ki Sales")}</TabsTrigger>
          </TabsList>
          <TabsContent value="orders">
            <PosLifecyclePanel refreshToken={lifecycleRefreshToken} branchId={orderBranchId} branchName={branches.find(branch => branch.id === orderBranchId)?.name ?? orderBranchId} operatingConcept={operatingConcept} identity={identity} allowed={allowed} canMutate={canOrder && !busy && !visibilityBusy && !visibilityInFlight.current && !visibilityUnknown && !orderAttempt.current && !openOrderAttempt.current && !pendingDocuments.current} menuOptions={menuOptions} menuLoading={menuLoading} menuError={menuError} currencyCodes={["INR", ...currencyRates.map(rate => rate.currencyCode).filter(code => code !== "INR")]} pendingIntent={pendingLifecycle} acquireMutation={kind => {
              if (!mounted.current || !canOrder || visibilityBusy || visibilityInFlight.current || visibilityUnknown || orderInFlight.current || orderAttempt.current || openOrderAttempt.current) return false;
              return acquireMutation(kind);
            }} releaseMutation={releaseMutation} onPendingChange={pending => { refreshMutation(value => value + 1); onPendingChange?.(pending); }} onChanged={async () => { refreshDocuments(value => value + 1); refreshPayments(value => value + 1); return reloadOrders(); }} />
          </TabsContent>
          <TabsContent value="documents">
            <PosDocumentsPanel refreshToken={documentRefreshToken} branchId={orderBranchId} branchName={branches.find(branch => branch.id === orderBranchId)?.name ?? orderBranchId} identity={identity} allowed={allowed} canMutate={canOrder && !busy && !visibilityBusy && !visibilityInFlight.current && !visibilityUnknown && !orderAttempt.current && !openOrderAttempt.current && !pendingLifecycle.current} pendingIntent={pendingDocuments} acquireMutation={kind => {
              if (!mounted.current || !canOrder || visibilityBusy || visibilityInFlight.current || visibilityUnknown || orderInFlight.current || orderAttempt.current || openOrderAttempt.current) return false;
              return acquireMutation(kind);
            }} releaseMutation={releaseMutation} onPendingChange={pending => { refreshMutation(value => value + 1); onPendingChange?.(pending); }} onChanged={async () => { refreshPayments(value => value + 1); return reloadOrders(); }} />
          </TabsContent>
          <TabsContent value="payments" className="space-y-4">
            <PosPaymentsPanel refreshToken={paymentsRefreshToken} branchId={orderBranchId} branchName={branches.find(branch => branch.id === orderBranchId)?.name ?? orderBranchId} identity={identity} allowed={allowed} />
            <PosVoidPanel refreshToken={paymentsRefreshToken} branchId={orderBranchId} branchName={branches.find(branch => branch.id === orderBranchId)?.name ?? orderBranchId} identity={identity} allowed={allowed} onVoided={() => { refreshLifecycle(value => value + 1); refreshDocuments(value => value + 1); refreshPayments(value => value + 1); }} />
          </TabsContent>
          <TabsContent value="sales">
            {visibilityMessage && <p role="status" className="mb-3 text-sm">{uiText(visibilityMessage)}</p>}
            {ordersError && <p role="alert" className="mb-3 text-destructive">{uiText(ordersError)}</p>}
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-muted-foreground">{uiText(isOwner ? "Today's actual orders, including Owner-only orders." : "Visible sales — access-filtered. Not actual branch sales.")}</p>
              <Button variant="outline" size="sm" disabled={loading || visibilityBusy || busy} onClick={() => reloadOrders()}>{uiText("Reload orders")}</Button>
            </div>
            <DateRangeFilter from={salesRange?.from ?? null} to={salesRange?.to ?? null} disabled={loading} onApply={setSalesRange} />
            {!loading && !ordersError && !visibilityUnknown && salesSummary && <div className="mb-4 grid gap-3 sm:grid-cols-3">
              {isOwner && <StatCard label={uiText("Actual sales")} value={formatInr(Number(salesSummary.actualTotal))} icon={Wallet} accent="chart-1" />}
              <StatCard label={uiText(isOwner ? "Staff-visible sales" : "Visible sales — access-filtered")} value={formatInr(Number(salesSummary.visibleTotal))} icon={Eye} accent="chart-2" />
              {isOwner && <StatCard label={uiText("Private sales")} value={formatInr(Number(salesSummary.privateTotal))} icon={Lock} accent="chart-4" />}
            </div>}
            <Card>
              <CardContent className="pt-5">
                {loading ? <TableSkeleton cols={6} /> : ordersError || visibilityUnknown ? <p>{uiText("Order list unavailable. Reload orders to verify current access.")}</p> : <Table>
                  <TableHeader><TableRow><TableHead>{uiText("Order #")}</TableHead><TableHead>{uiText("Branch")}</TableHead><TableHead>{uiText("Channel")}</TableHead><TableHead>{uiText("Counter")}</TableHead><TableHead>{uiText("Table")}</TableHead><TableHead>{uiText("Amount")}</TableHead><TableHead>{uiText("Tender")}</TableHead><TableHead>{uiText("Time")}</TableHead><TableHead>{uiText("Status")}</TableHead><TableHead>{uiText("Actions")}</TableHead>{isOwner && <TableHead>{uiText("Visibility")}</TableHead>}</TableRow></TableHeader>
                  <TableBody>
                    {orders.map((o) => <TableRow key={o.id} className="hover:bg-muted/40">
                      <TableCell className="font-medium">{o.orderNumber}</TableCell>
                      <TableCell>{branches.find((b) => b.id === o.branchId)?.name ?? uiText("Own branch")}</TableCell>
                      <TableCell><Badge variant={CHANNEL_VARIANT[o.channel]}>{o.channel.replace(/_/g, " ")}</Badge></TableCell>
                      <TableCell><Badge variant="outline">{o.counterNo === "COUNTER_2" ? uiText("Counter 2") : uiText("Counter 1")}</Badge></TableCell>
                      <TableCell>{o.tableNo || "-"}</TableCell>
                      <TableCell>{formatInr(Number(o.totalAmount))}{o.tenderCurrencyCode !== "INR" && <span className="ml-1 text-xs text-muted-foreground">({o.tenderCurrencyAmount} {o.tenderCurrencyCode})</span>}</TableCell>
                      <TableCell>{o.tenderType}</TableCell>
                      <TableCell className="text-sm text-muted-foreground">{new Date(o.createdAt).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}</TableCell>
                      <TableCell><Badge variant={o.status === "VOIDED" ? "destructive" : "success"}>{o.status}</Badge></TableCell>
                      <TableCell>{o.status === "OPEN" && o.operatingConcept === "CONVENTIONAL" && o.channel === "DINE_IN" ? <div className="flex gap-1"><Button size="sm" variant="outline" disabled={mutationLocked || visibilityBusy || visibilityUnknown} onClick={() => beginOpenOrder(o, "ADD")}>{uiText("Add items")}</Button><Button size="sm" disabled={mutationLocked || visibilityBusy || visibilityUnknown} onClick={() => beginOpenOrder(o, "SETTLE")}>{uiText("Settle order")}</Button></div> : "—"}</TableCell>
                      {isOwner && <TableCell><div className="flex flex-wrap items-center gap-2"><Badge variant={o.ownerOnly ? "warning" : "outline"}>{uiText(o.ownerOnly ? "Owner-only" : "Staff-visible")}</Badge><Button size="sm" variant="outline" disabled={visibilityBusy || visibilityUnknown || busy} onClick={() => { setVisibilityTarget(o); setVisibilityReason(""); setVisibilityMessage(""); }}>{uiText(o.ownerOnly ? "Restore staff visibility" : "Make Owner-only")}</Button></div></TableCell>}
                    </TableRow>)}
                  </TableBody>
                </Table>}
                {!loading && !ordersError && !visibilityUnknown && !orders.length && <EmptyState icon={ClipboardList} title={uiText("No orders today in this scope.")} />}
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
      </></ShiftHandoverGate>}
    </AppShell>
  );
}
