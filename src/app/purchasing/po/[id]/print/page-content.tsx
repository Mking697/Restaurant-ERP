"use client";
import * as React from "react";
import { useParams } from "next/navigation";
import { requestJson } from "@/lib/current-user";
import { Button } from "@/components/ui/button";

interface PoDetail {
  id: string; poNumber: string; boughtAt: string; warehouseName: string; warehouseAddress: string;
  vendorName: string; vendorPhone: string; vendorAddress: string; vendorContactPerson: string;
}
interface LineDetail { materialName: string; unit: string; qty: string; rate: string; vatPercent: string }

// Dec 2026 (Owner-requested improvement: "Printable/WhatsApp PO document —
// vendor ko seedha bhejne layak document"). Plain print-friendly view + a
// WhatsApp share link (wa.me, pre-filled text) — no PDF generation/
// attachment, which would need WhatsApp Business API template approval;
// this is the lightweight, works-immediately version.
export default function PrintPoPageContent() {
  const params = useParams<{ id: string }>();
  const [po, setPo] = React.useState<PoDetail | null>(null);
  const [lines, setLines] = React.useState<LineDetail[]>([]);
  const [error, setError] = React.useState("");

  React.useEffect(() => {
    (async () => {
      try { const data = await requestJson<{ po: PoDetail; lines: LineDetail[] }>(`/api/central-purchase/orders/${params.id}/print`); setPo(data.po); setLines(data.lines); }
      catch (err) { setError(err instanceof Error ? err.message : "Load failed"); }
    })();
  }, [params.id]);

  if (error) return <p className="p-6 text-destructive">{error}</p>;
  if (!po) return <p className="p-6">Loading…</p>;

  const total = lines.reduce((sum, l) => sum + Number(l.qty) * Number(l.rate) * (1 + Number(l.vatPercent || 0) / 100), 0);
  const waText = encodeURIComponent(`Purchase Order ${po.poNumber}\nFrom: ${po.warehouseName}\nTo: ${po.vendorName}\nDate: ${new Date(po.boughtAt).toLocaleDateString()}\nItems:\n${lines.map((l) => `- ${l.materialName}: ${l.qty} ${l.unit} @ TSh ${l.rate}`).join("\n")}\nTotal: TSh ${total.toFixed(2)}`);

  return <div className="mx-auto max-w-2xl p-8 print:p-0">
    <div className="mb-4 flex gap-2 print:hidden">
      <Button onClick={() => window.print()}>Print PO</Button>
      <Button variant="outline" asChild><a href={`https://wa.me/?text=${waText}`} target="_blank" rel="noreferrer">Share via WhatsApp</a></Button>
    </div>
    <h1 className="text-xl font-bold">Purchase Order {po.poNumber}</h1>
    <p className="text-sm text-muted-foreground">Date: {new Date(po.boughtAt).toLocaleDateString()}</p>
    <div className="mt-4 grid grid-cols-2 gap-4 text-sm">
      <div><p className="font-medium">From</p><p>{po.warehouseName}</p><p>{po.warehouseAddress}</p></div>
      <div><p className="font-medium">To (Vendor)</p><p>{po.vendorName}</p><p>{po.vendorContactPerson}</p><p>{po.vendorPhone}</p><p>{po.vendorAddress}</p></div>
    </div>
    <table className="mt-6 w-full border text-sm">
      <thead><tr className="border-b bg-muted"><th className="p-2 text-left">Item</th><th className="p-2 text-right">Qty</th><th className="p-2 text-right">Rate (TSh)</th><th className="p-2 text-right">VAT %</th></tr></thead>
      <tbody>{lines.map((l, i) => <tr key={i} className="border-b"><td className="p-2">{l.materialName}</td><td className="p-2 text-right">{l.qty} {l.unit}</td><td className="p-2 text-right">{l.rate}</td><td className="p-2 text-right">{l.vatPercent || "0"}</td></tr>)}</tbody>
    </table>
    <p className="mt-3 text-right font-medium">Total: TSh {total.toFixed(2)}</p>
  </div>;
}
