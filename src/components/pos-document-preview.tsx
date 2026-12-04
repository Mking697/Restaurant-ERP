"use client";
import * as React from "react";
import { hasCurrentModule, requestJson, useCurrentUser } from "@/lib/current-user";
import type { Document } from "@/lib/pos-documents";

const escapeHtml = (value: unknown) => String(value ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const money = (value: unknown) => typeof value === "string" && /^\d+(?:\.\d+)?$/.test(value) && Number.isFinite(Number(value));
function verified(d: Document, id: string) {
  return !!d && d.id === id && !!d.branchId && ["PROFORMA", "FINAL"].includes(d.kind) && !!d.number && !!d.issuedAt && ["DRAFT", "ORDER"].includes(d.sourceType) && !!d.sourceId && Number.isInteger(d.sourceRevision) && d.sourceRevision > 0 && d.seller && typeof d.seller.name === "string" && typeof d.seller.branchName === "string" && d.seller.tin === null && d.seller.vrn === null && Array.isArray(d.lines) && d.lines.length > 0 && d.lines.every(l => typeof l.name === "string" && !!l.name && typeof l.productCode === "string" && Number.isInteger(l.qty) && l.qty > 0 && money(l.price) && money(l.vatRatePercent) && money(l.lineTotal)) && money(d.subtotal) && money(d.taxAmount) && money(d.totalAmount) && Array.isArray(d.vat?.rates) && d.vat.rates.every(r => money(r.ratePercent) && money(r.taxableAmount) && money(r.vatAmount)) && money(d.vat.grandTaxable) && money(d.vat.grandTotalTax) && money(d.vat.grandTotal) && d.currency?.baseCode === "TZS" && money(d.currency.fxRateToInr) && money(d.currency.tenderCurrencyAmount) && typeof d.disclaimer === "string";
}
function documentHtml(d: Document) {
  const e = escapeHtml;
  // Dec 2026 (Owner-requested): "iss bill ko aasan karo, aasan shabdo mein
  // likho" -- the compliance disclaimer (d.disclaimer, server-issued) stays
  // VERBATIM and is still shown (Tanzania has no real TRA/EFD integration
  // yet, so this genuinely is not an official tax receipt and must say so)
  // but every other internal-audit-style field (source type/id/revision,
  // proforma id, "(known blank)" product codes, an FX line when the tender
  // currency already IS TZS, raw "not configured (null)" TIN/VRN wording)
  // is dropped from what the customer sees. No number is changed or
  // recomputed here -- same real d.* values, simpler words only.
  const when = String(d.issuedAt).replace("T", " ").slice(0, 19);
  const customerLine = d.customer?.name ? `${e(d.customer.name)}${d.customer.phone ? " · " + e(d.customer.phone) : ""}` : "";
  const placeLabel = String(d.channel).replace(/_/g, " ").toLowerCase().replace(/\b\w/g, c => c.toUpperCase());
  const place = d.tableNo ? `${placeLabel} · Table ${e(d.tableNo)}` : placeLabel;
  const tenderCode = d.currency.tenderCurrencyCode === "INR" ? "TZS" : d.currency.tenderCurrencyCode;
  const showFx = tenderCode !== "TZS";
  return `<!doctype html><html><head><meta charset="utf-8"><title>${e(d.number)}</title><style>body{font:14px sans-serif;padding:24px}table{width:100%;border-collapse:collapse}td,th{padding:8px;border:1px solid #bbb;text-align:left}h1{font-size:18px;margin-bottom:2px}h2{font-size:15px;color:#333}.muted{color:#777;font-size:11px}</style></head><body><h1>${e(d.seller.name)}</h1><p>${e(d.seller.branchName)} · ${e(d.seller.address)}</p><h2>Bill No: ${e(d.number)}</h2><p>${e(when)}${d.orderNumber ? ` · Order #${e(d.orderNumber)}` : ""} · ${place}</p>${customerLine ? `<p>Customer: ${customerLine}</p>` : ""}<table><thead><tr><th>Item</th><th>Qty</th><th>Price TZS</th><th>VAT %</th><th>Total TZS</th></tr></thead><tbody>${d.lines.map(l => `<tr><td>${e(l.name)}</td><td>${e(l.qty)}</td><td>${e(l.price)}</td><td>${e(l.vatRatePercent)}</td><td>${e(l.lineTotal)}</td></tr>`).join("")}</tbody></table><p>Subtotal TZS ${e(d.subtotal)} &nbsp;·&nbsp; VAT TZS ${e(d.taxAmount)} &nbsp;·&nbsp; <b>Total TZS ${e(d.totalAmount)}</b></p><p>Paid: ${e(tenderCode)} ${e(d.currency.tenderCurrencyAmount)}${showFx ? ` (rate to TZS: ${e(d.currency.fxRateToInr)})` : ""}</p><p class="muted">${e(d.disclaimer)}</p></body></html>`;
}
export function PosDocumentPreview({ documentId, onClose }: { documentId: string | null; onClose: () => void }) {
  const actor = useCurrentUser();
  const identity = JSON.stringify([actor.id, actor.role, actor.branchId, actor.ready, actor.authenticated, actor.moduleAccess]);
  if (!documentId) return null;
  return <DocumentPreview key={JSON.stringify([identity, documentId])} documentId={documentId} onClose={onClose} />;
}
function DocumentPreview({ documentId, onClose }: { documentId: string; onClose: () => void }) {
  const actor = useCurrentUser();
  const allowed = hasCurrentModule(actor, "POS_CASHIER");
  const [saved, setSaved] = React.useState<Document | null>(null), [loading, setLoading] = React.useState(true), [error, setError] = React.useState("");
  const [attempt, setAttempt] = React.useState(0), [printDoc, setPrintDoc] = React.useState("");
  const [printing, setPrinting] = React.useState(false), [sequence, setSequence] = React.useState(0);
  const mounted = React.useRef(true), version = React.useRef(0), printingNow = React.useRef(false);
  React.useEffect(() => { mounted.current = true; return () => { mounted.current = false; version.current++; }; }, []);
  React.useEffect(() => {
    const generation = ++version.current;
    setSaved(null); setPrintDoc(""); setError("");
    if (!allowed) { setLoading(false); return; }
    setLoading(true);
    requestJson<{ document: Document }>(`/api/pos/documents/${encodeURIComponent(documentId)}`).then(response => {
      if (!mounted.current || generation !== version.current) return;
      if (!verified(response.document, documentId)) throw new Error("Saved document snapshot unavailable or unverified. Legacy history is not fabricated.");
      setSaved(response.document);
    }).catch(err => { if (mounted.current && generation === version.current) setError(err instanceof Error ? err.message : "Could not load document."); }).finally(() => { if (mounted.current && generation === version.current) setLoading(false); });
    return () => { version.current++; };
  }, [allowed, documentId, attempt]);
  async function print() {
    if (!mounted.current || !allowed || !saved || loading || printingNow.current) return;
    printingNow.current = true; setPrinting(true); setPrintDoc(""); setError("");
    const generation = version.current;
    try {
      // Reauthorize live target before each financial print, not just initial preview.
      const response = await requestJson<{ document: Document }>(`/api/pos/documents/${encodeURIComponent(documentId)}`);
      if (!mounted.current || generation !== version.current) return;
      if (!verified(response.document, documentId)) throw new Error("Document print snapshot is unverified.");
      setSaved(response.document); setPrintDoc(documentHtml(response.document)); setSequence(n => n + 1);
    } catch (err) { if (mounted.current && generation === version.current) { setSaved(null); setError(err instanceof Error ? err.message : "Could not authorize print."); } }
    finally { printingNow.current = false; if (mounted.current && generation === version.current) setPrinting(false); }
  }
  const renderedVersion = version.current;
  return <section role="dialog" aria-modal="true" aria-label="Bill preview" className="fixed inset-0 z-50 overflow-auto bg-background p-6"><div className="mx-auto max-w-3xl space-y-3 rounded border bg-card p-6">
    <button className="mr-3 rounded-md border px-3 py-2 text-sm disabled:opacity-50" type="button" onClick={() => { version.current++; setPrintDoc(""); onClose(); }}>Close document preview</button>
    {!allowed ? <p role="alert">POS / Cashier permission is required. Kitchen-only access cannot read financial documents.</p> : <>
      {loading && <p role="status">Loading saved document…</p>}{error && <p role="alert">{error}</p>}
      <button className="mr-3 rounded-md border px-3 py-2 text-sm disabled:opacity-50" type="button" disabled={loading || printing} onClick={() => { version.current++; setSaved(null); setPrintDoc(""); setAttempt(n => n + 1); }}>Refresh document snapshot</button>
      {!loading && !error && saved && <>
        <h2 className="text-xl font-semibold">{saved.seller.name}</h2>
        <p className="text-sm text-muted-foreground">{saved.seller.branchName} · {saved.seller.address}</p>
        <h3 className="text-base font-medium">Bill No: {saved.number}</h3>
        <p className="text-sm">{saved.issuedAt.replace("T", " ").slice(0, 19)}{saved.orderNumber ? ` · Order #${saved.orderNumber}` : ""} · {String(saved.channel).replace(/_/g, " ").toLowerCase().replace(/\b\w/g, c => c.toUpperCase())}{saved.tableNo ? ` · Table ${saved.tableNo}` : ""}</p>
        {saved.customer?.name && <p className="text-sm">Customer: {saved.customer.name}{saved.customer.phone ? ` · ${saved.customer.phone}` : ""}</p>}
        <table className="w-full text-sm"><thead><tr><th>Item</th><th>Qty</th><th>Price TZS</th><th>VAT %</th><th>Total TZS</th></tr></thead><tbody>{saved.lines.map((l, i) => <tr key={l.orderLineId ?? i}><td>{l.name}</td><td>{l.qty}</td><td>{l.price}</td><td>{l.vatRatePercent}</td><td>{l.lineTotal}</td></tr>)}</tbody></table>
        <p>Subtotal TZS {saved.subtotal} &nbsp;·&nbsp; VAT TZS {saved.taxAmount} &nbsp;·&nbsp; <b>Total TZS {saved.totalAmount}</b></p>
        <p>Paid: {saved.currency.tenderCurrencyCode === "INR" ? "TZS" : saved.currency.tenderCurrencyCode} {saved.currency.tenderCurrencyAmount}{saved.currency.tenderCurrencyCode !== "TZS" && saved.currency.tenderCurrencyCode !== "INR" ? ` (rate to TZS: ${saved.currency.fxRateToInr})` : ""}</p>
        <p className="text-xs text-muted-foreground">{saved.disclaimer}</p><button className="mr-3 rounded-md border px-3 py-2 text-sm disabled:opacity-50" type="button" disabled={printing} onClick={print}>Print / reprint document</button>
      </>}
      <p className="text-xs text-muted-foreground">Browser print of the immutable sales document only. No payment, inventory or revenue posting. No provider sends or printer-device delivery is performed or verified.</p>
      {printDoc && <iframe key={sequence} title="Invoice-only print document" srcDoc={printDoc} style={{ position: "fixed", left: "-10000px", width: "1px", height: "1px", border: 0 }} onLoad={event => { if (!mounted.current || !allowed || version.current !== renderedVersion) return; const target = event.currentTarget.contentWindow; target?.focus(); target?.print(); }} />}
    </>}
  </div></section>;
}
