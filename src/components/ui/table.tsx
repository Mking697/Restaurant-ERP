"use client";
import * as React from "react";
import { ArrowUp, ArrowDown, ArrowUpDown } from "lucide-react";
import { cn } from "@/lib/utils";

function Table({ className, ...props }: React.HTMLAttributes<HTMLTableElement>) {
  return (
    <div className="relative w-full overflow-x-auto">
      <table className={cn("w-full caption-bottom text-sm", className)} {...props} />
    </div>
  );
}
function TableHeader({ className, ...props }: React.HTMLAttributes<HTMLTableSectionElement>) {
  return <thead className={cn("[&_tr]:border-b", className)} {...props} />;
}
function TableBody({ className, ...props }: React.HTMLAttributes<HTMLTableSectionElement>) {
  return <tbody className={cn("[&_tr:last-child]:border-0", className)} {...props} />;
}
function TableRow({ className, ...props }: React.HTMLAttributes<HTMLTableRowElement>) {
  return <tr className={cn("border-b transition-colors hover:bg-muted/50", className)} {...props} />;
}
function TableHead({ className, ...props }: React.ThHTMLAttributes<HTMLTableCellElement>) {
  return (
    <th
      className={cn(
        "h-10 px-3 text-left align-middle font-medium text-muted-foreground [&:has([role=checkbox])]:pr-0",
        className
      )}
      {...props}
    />
  );
}
function TableCell({ className, ...props }: React.TdHTMLAttributes<HTMLTableCellElement>) {
  return <td className={cn("p-3 align-middle [&:has([role=checkbox])]:pr-0", className)} {...props} />;
}

// Dec 2026 frontend enhancement: a small, optional client-side sort helper
// for list pages (Inventory, Purchase, Workforce, ...). Purely additive --
// existing `<TableHead>` usage is completely untouched; a page opts in by
// using `useSortableRows` + `SortableTableHead` instead, with the array it
// ALREADY fetched from the server. Never re-fetches or re-orders data the
// server didn't already return; this only changes display order.
export type SortDirection = "asc" | "desc";
export function useSortableRows<T>(rows: T[], compare: (a: T, b: T, key: string) => number) {
  const [sortKey, setSortKey] = React.useState<string | null>(null);
  const [sortDir, setSortDir] = React.useState<SortDirection>("asc");
  const sorted = React.useMemo(() => {
    if (!sortKey) return rows;
    const copy = [...rows].sort((a, b) => compare(a, b, sortKey));
    return sortDir === "asc" ? copy : copy.reverse();
  }, [rows, sortKey, sortDir, compare]);
  const toggleSort = React.useCallback((key: string) => {
    setSortDir((d) => (sortKey === key ? (d === "asc" ? "desc" : "asc") : "asc"));
    setSortKey(key);
  }, [sortKey]);
  return { sorted, sortKey, sortDir, toggleSort };
}
export function SortableTableHead({ label, sortKey, active, direction, onSort, className }: { label: React.ReactNode; sortKey: string; active: boolean; direction: SortDirection; onSort: (key: string) => void; className?: string }) {
  return (
    <TableHead className={className}>
      <button type="button" onClick={() => onSort(sortKey)} className="inline-flex items-center gap-1 font-medium text-muted-foreground transition-colors hover:text-foreground">
        {label}
        {active ? (direction === "asc" ? <ArrowUp className="size-3" aria-hidden="true" /> : <ArrowDown className="size-3" aria-hidden="true" />) : <ArrowUpDown className="size-3 opacity-40" aria-hidden="true" />}
      </button>
    </TableHead>
  );
}

export { Table, TableHeader, TableBody, TableRow, TableHead, TableCell };
