export type Payment = {
  id: string; branchId: string; orderId: string; receiptId: string; receiptNumber: string;
  amount: string; tenderType: string; tenderCurrencyCode: string; tenderCurrencyAmount: string; fxRateToInr: string;
  collectorId: string; collectorName: string; shiftRunId: string; collectedAt: string; sourceAction: 'CREATE' | 'SETTLE';
  finalDocumentId: string | null; finalDocumentNumber: string | null;
  allocation: { id: string; orderId: string; receiptId: string; finalDocumentId: string | null; amount: string };
};
export type PaymentOrderSummary = {
  id: string; branchId: string; orderNumber: string; status: 'OPEN' | 'PAID' | 'COMPLETED'; totalAmount: string;
  coverage: 'OPEN' | 'CAPTURED' | 'LEGACY' | 'UNAVAILABLE'; collectedAmount: string | null; outstandingAmount: string | null;
  legacyRecordedAmount: string | null; unavailableReason: string | null; payment: Payment | null;
  // Nov 2026 (Bill-Split): the full tender breakdown. For a normal
  // single-tender order this is the same one payment wrapped in an array;
  // for a split settle it is every real tender (CASH/CARD/UPI portion).
  // `payment` above stays the FIRST one for existing single-tender UI code,
  // and is intentionally null (not a misleading partial amount) when split.
  payments: Payment[] | null;
};
export type PaymentList = { orders: PaymentOrderSummary[]; visibilityScope: 'actual' | 'access-filtered'; limit: 200; truncated: boolean; legacyNotice: string };
