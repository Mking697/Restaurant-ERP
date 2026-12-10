// Dec 2026 (GAP fix: raw-material name reuse was exact case-sensitive match
// only, so "Tomato" vs "tomato" silently created a duplicate catalog item).
// Shared by every client-side create-or-reuse form (Inventory "Add Item",
// Item Master "+ Add New Item") so the "Did you mean an existing item?"
// check is identical everywhere, not re-implemented per screen. The actual
// create-vs-reuse DECISION still lives server-side (see the normalized
// lookup in POST /api/inventory, POST /api/warehouses/[id]/stock-in and
// POST /api/raw-materials) — this file only drives the UI's confirmation
// step so a near-miss typo gets a human "did you mean" prompt instead of a
// second catalog row with no warning at all.
export function normalizeMaterialName(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, " ");
}

// Plain Levenshtein edit distance — no dependency, small inputs (item
// names), called only on demand (dialog open / submit), never in a hot loop.
function levenshteinDistance(a: string, b: string): number {
  const m = a.length, n = b.length;
  if (!m) return n; if (!n) return m;
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      dp[i][j] = a[i - 1] === b[j - 1] ? dp[i - 1][j - 1] : 1 + Math.min(dp[i - 1][j - 1], dp[i - 1][j], dp[i][j - 1]);
    }
  }
  return dp[m][n];
}

/**
 * Finds a catalog entry that is NOT an exact normalized match (that case is
 * already handled as a silent reuse) but is close enough to plausibly be
 * the same item mistyped. Returns the single closest candidate, or null.
 */
export function findNearDuplicateMaterial<T extends { name: string }>(typedName: string, materials: T[]): T | null {
  const target = normalizeMaterialName(typedName);
  if (!target) return null;
  let best: T | null = null; let bestDistance = Infinity;
  for (const material of materials) {
    const candidate = normalizeMaterialName(material.name);
    if (candidate === target) continue; // Exact match — not a "near" duplicate, just a reuse.
    const distance = levenshteinDistance(target, candidate);
    const threshold = target.length <= 4 ? 1 : 2;
    if (distance <= threshold && distance < bestDistance) { best = material; bestDistance = distance; }
  }
  return best;
}
