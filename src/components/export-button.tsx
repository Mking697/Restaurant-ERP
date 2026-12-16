"use client";

import { Button } from "@/components/ui/button";
import { downloadCsv, printRowsAsPdf } from "@/lib/csv-export";
import { Download, FileText } from "lucide-react";

export function ExportButton({ filename, rows }: { filename: string; rows: Record<string, unknown>[] }) {
  return (
    <div className="flex items-start gap-4">
      <div className="flex flex-col items-start gap-1">
        <Button variant="outline" size="sm" onClick={() => downloadCsv(filename, rows)} disabled={!rows.length}>
          <Download /> Export CSV
        </Button>
        <span className="text-[11px] text-muted-foreground">For your accountant / Excel</span>
      </div>
      <div className="flex flex-col items-start gap-1">
        <Button variant="outline" size="sm" onClick={() => printRowsAsPdf(filename, rows)} disabled={!rows.length}>
          <FileText /> Export PDF
        </Button>
        <span className="text-[11px] text-muted-foreground">For a quick WhatsApp share</span>
      </div>
    </div>
  );
}
