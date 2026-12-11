/** Client-side CSV export — no backend needed, opens directly in Excel.
 * Buttons are labelled "Export CSV" (not "Excel export .xlsx") so the
 * capability we actually ship matches what the button promises; a true
 * .xlsx export is a Phase 3 backend job (ExcelJS/openpyxl-style streaming),
 * not something to fake client-side. */
export function downloadCsv(filename: string, rows: Record<string, unknown>[]) {
  if (!rows.length) return;
  const headers = Object.keys(rows[0]);
  const escape = (v: unknown) => {
    const s = String(v ?? "");
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = [headers.join(","), ...rows.map((r) => headers.map((h) => escape(r[h])).join(","))].join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename.endsWith(".csv") ? filename : `${filename}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/** Client-side PDF export — no new library, no backend. Renders the same
 * rows already passed to ExportButton as a simple HTML table in a new
 * window and opens the browser's native Print dialog ("Save as PDF" is a
 * built-in destination in every modern browser's print dialog), so this
 * stays a plain print stylesheet + window.print(), same data the CSV
 * export already uses. */
export function printRowsAsPdf(filename: string, rows: Record<string, unknown>[]) {
  if (!rows.length || typeof window === "undefined" || typeof window.open !== "function") return;
  const headers = Object.keys(rows[0]);
  const escapeHtml = (v: unknown) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const title = filename.replace(/\.(csv|pdf)$/i, "");
  const theadHtml = `<tr>${headers.map((h) => `<th>${escapeHtml(h)}</th>`).join("")}</tr>`;
  const bodyHtml = rows.map((r) => `<tr>${headers.map((h) => `<td>${escapeHtml(r[h])}</td>`).join("")}</tr>`).join("");
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title><style>
    body { font-family: ui-sans-serif, system-ui, sans-serif; color: #111; padding: 24px; }
    h1 { font-size: 16px; margin: 0 0 12px; }
    table { width: 100%; border-collapse: collapse; font-size: 11px; }
    th, td { border: 1px solid #ccc; padding: 5px 8px; text-align: left; white-space: nowrap; }
    th { background: #f3f3f3; }
    @media print { body { padding: 0; } }
  </style></head><body><h1>${escapeHtml(title)}</h1><table><thead>${theadHtml}</thead><tbody>${bodyHtml}</tbody></table></body></html>`;
  const win = window.open("", "_blank");
  if (!win) return;
  win.document.open();
  win.document.write(html);
  win.document.close();
  const triggerPrint = () => { try { win.focus(); win.print(); } catch { /* best-effort — the printable tab is still open for the user */ } };
  if (win.document.readyState === "complete") triggerPrint();
  else win.onload = triggerPrint;
}
