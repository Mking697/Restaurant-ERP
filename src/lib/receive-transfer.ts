// Dec 2026 (Owner-requested UI-simplification audit): the "Confirm Receipt"
// validation + payload-construction logic (per-lot allocation counts OR a
// single qty field, shortfall bound against what was dispatched, exact
// decimal-string format) used to be hand-written twice — once in
// warehouse/page-content.tsx's Stock Transfer tab, once in
// purchase/page-content.tsx's Indent receive flow. Both called the same
// /api/stock-transfers/[id]/receive or /api/semi-fg-transfers/[id]/receive
// endpoints with identical math; a future validation fix to one could
// silently not apply to the other. Shared here as a plain, no-React pure
// function so both screens' own JSX/Dialog markup (which legitimately
// differ a little in copy/layout) can stay as-is while the one thing that
// actually mattered — the math — only needs to be correct in one place.
export interface ReceiveLot { id: string; qtyDispatched: string; }

export type ReceivePayloadResult =
  | { ok: true; body: { qtyReceived: string; allocations?: { allocationId: string; qtyReceived: string }[] } }
  | { ok: false };

export function computeReceivePayload(
  allocations: ReceiveLot[],
  lotCounts: Record<string, string>,
  qtyReceivedSingle: string,
  qtyDispatched: string
): ReceivePayloadResult {
  const lineAllocations = allocations.map(lot => ({ allocationId: lot.id, qtyReceived: lotCounts[lot.id] ?? lot.qtyDispatched }));
  const total = lineAllocations.length
    ? lineAllocations.reduce((sum, a) => sum + Math.round(Number(a.qtyReceived) * 1000), 0) / 1000
    : Number(qtyReceivedSingle);
  const invalid =
    !Number.isFinite(total) ||
    total < 0 ||
    total > Number(qtyDispatched) ||
    lineAllocations.some(a => !/^\d+(?:\.\d{1,3})?$/.test(a.qtyReceived) || Number(a.qtyReceived) > Number(allocations.find(l => l.id === a.allocationId)!.qtyDispatched));
  if (invalid) return { ok: false };
  return { ok: true, body: { qtyReceived: lineAllocations.length ? total.toFixed(3) : qtyReceivedSingle, ...(lineAllocations.length ? { allocations: lineAllocations } : {}) } };
}
