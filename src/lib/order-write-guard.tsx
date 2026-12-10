"use client";
import * as React from "react";

// Dec 2026 (real-use audit): POS/Waiter/Kitchen order-mutation idempotency
// keys were held only in a React useRef — a reload or crash mid-mutation
// silently lost the "this exact request may already have been applied"
// journal, unlike Cash-Drop's useShiftWriteGuard (src/lib/shift-gate.tsx)
// which persists to sessionStorage. This hook follows the same pattern:
// best-effort sessionStorage mirror of a ref so a reload can restore the
// pending/unknown-outcome attempt and let the caller surface a "resume /
// verify this pending action" affordance instead of quietly forgetting it.
// No automatic replay happens here — the caller decides when/if to replay,
// exactly like the existing in-memory pattern already does.
const storageKey = (scope: string) => `order-write:${scope}`;

export interface OrderWriteGuard<T> {
  ready: boolean;
  ref: React.MutableRefObject<T | null>;
  // Persists data as the current pending attempt (ref + sessionStorage).
  persist: (data: T) => void;
  // Clears the pending attempt (ref + sessionStorage) — call once an
  // outcome is confirmed (success or a known/clean rejection).
  clear: () => void;
}

/**
 * scope must uniquely identify the actor + mutation surface (e.g.
 * `pos-void:${actor.id}:${branchId}`) so an unrelated session/tab/branch
 * never resumes someone else's unresolved write.
 * onRestore (optional) fires once, synchronously within the mount effect,
 * only when a prior pending attempt was actually recovered from
 * sessionStorage — wire any paired React state (e.g. a "pending" banner)
 * here so the UI reflects the restored ref immediately.
 */
export function useOrderWriteGuard<T>(scope: string, onRestore?: (data: T) => void): OrderWriteGuard<T> {
  const key = storageKey(scope);
  const ref = React.useRef<T | null>(null);
  const [ready, setReady] = React.useState(false);
  const restored = React.useRef(false);
  React.useEffect(() => {
    if (!restored.current) {
      restored.current = true;
      try {
        const raw = sessionStorage.getItem(key);
        if (raw) {
          const parsed = JSON.parse(raw) as { scope: string; data: T } | null;
          if (parsed && parsed.scope === scope && parsed.data != null) {
            ref.current = parsed.data;
            onRestore?.(parsed.data);
          }
        }
      } catch {
        // Unreadable/unsupported storage never fabricates a resumed write.
      }
    }
    setReady(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  function persist(data: T) {
    ref.current = data;
    try { sessionStorage.setItem(key, JSON.stringify({ scope, data })); } catch { /* best-effort only */ }
  }
  function clear() {
    ref.current = null;
    try { sessionStorage.removeItem(key); } catch { /* best-effort only */ }
  }
  return { ready, ref, persist, clear };
}
