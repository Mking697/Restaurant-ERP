export interface RawExpiryBatch {
  branchId?: string | null;
  rawMaterialId: string;
  expiryDate: string | null;
  expiryStatus: string;
  expired: boolean;
  held: boolean;
  qtyRemaining: string;
}

export interface RawExpirySummary {
  date: string | null;
  held: boolean;
  expired: boolean;
  nonExpiring: boolean;
}

export function rawExpiryKey(rawMaterialId: string, branchId?: string | null) {
  return JSON.stringify([branchId ?? null, rawMaterialId]);
}

// Summarize remaining lots, not aggregate stock. Prefer the nearest eligible
// date, then verified non-expiring stock, then held stock, then expired-only.
export function summarizeRawExpiry(batches: readonly RawExpiryBatch[], byBranch = false) {
  const summaries: Record<string, RawExpirySummary> = {};
  const rank = (lot: RawExpirySummary) => lot.expired ? 3 : lot.held ? 2 : lot.nonExpiring ? 1 : 0;
  for (const batch of batches) {
    if (Number(batch.qtyRemaining) <= 0) continue;
    const key = rawExpiryKey(batch.rawMaterialId, byBranch ? batch.branchId : null);
    const candidate = { date: batch.expiryDate, held: batch.held, expired: batch.expired, nonExpiring: batch.expiryStatus === "NON_EXPIRING" && !batch.held && !batch.expired };
    const existing = summaries[key];
    if (!existing || rank(candidate) < rank(existing) || (rank(candidate) === rank(existing) && candidate.date !== null && (existing.date === null || candidate.date < existing.date))) summaries[key] = candidate;
  }
  return summaries;
}
