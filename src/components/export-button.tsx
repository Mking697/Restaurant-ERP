"use client";

import { Button } from "@/components/ui/button";
import { downloadCsv, printRowsAsPdf } from "@/lib/csv-export";
import { Download, FileText } from "lucide-react";

export function ExportButton({ filename, rows }: { filename: string; rows: Record<string, unknown>[] }) {
  return (
    <div className="flex items-center gap-2">
      <Button variant="outline" size="sm" onClick={() => downloadCsv(filename, rows)} disabled={!rows.length}>
        <Download /> Export CSV
      </Button>
      <Button variant="outline" size="sm" onClick={() => printRowsAsPdf(filename, rows)} disabled={!rows.length}>
        <FileText /> Export PDF
      </Button>
    </div>
  );
}
