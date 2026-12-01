import { eq } from "drizzle-orm";
import { rawMaterials } from "@/db/schema/menu";
import { mutate } from "@/lib/server/auth";
import { api, json } from "@/lib/server/http";
import { assertOwner, HttpError } from "@/lib/server/permissions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// DELETE /api/raw-materials/[id] — Owner-only (Dec 2026, Owner-requested:
// "Owner ke pass access ho Inventory ... delete karne ka"). Raw materials
// are referenced from a very large number of tables across this codebase
// (bom_recipes, warehouse_stock, stock_transfers, indent_lines,
// central_grn_lines, vendor_rates, stock_count_lines, requisitions,
// stock_ledger, base_kitchen_bom_recipes, ...) — unlike the vendor-delete
// route's explicit per-table check list (a handful of tables, practical to
// enumerate), exhaustively listing every one here would be both tedious
// and risky to get wrong (miss one table -> a silent orphaned reference).
// Instead this relies on the SAME real guarantee the database itself
// already provides: every one of those FKs is a plain references() with no
// cascade, so Postgres raises a real foreign_key_violation (23503) the
// moment any reference exists anywhere, and src/lib/server/http.ts's api()
// wrapper already turns that into a clean 409 "Record has linked data or
// invalid reference" — never a silent partial delete, never missed
// coverage from a hand-written table list going stale as new tables are
// added.
export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return api(async () => {
    const { id } = await params;
    await mutate(request, async (tx, actor) => {
      assertOwner(actor);
      const [existing] = await tx.select({ id: rawMaterials.id }).from(rawMaterials).where(eq(rawMaterials.id, id)).limit(1);
      if (!existing) throw new HttpError(404, "Raw material not found");
      await tx.delete(rawMaterials).where(eq(rawMaterials.id, id));
    });
    return json({ deleted: true });
  });
}
