"use client";
// Adapted from 21st.dev "Command Palette" (ddoemonn) -- colors/spacing
// replaced with this project's own design tokens (bg-popover, border,
// text-muted-foreground, etc, matching card.tsx/dialog.tsx conventions)
// instead of the original's hardcoded stone/dark: palette; otherwise the
// fuzzy-search ranking, keyboard navigation and animated overlay logic are
// unchanged.
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";

const CELL = { type: "spring", stiffness: 520, damping: 34, mass: 0.45 } as const;
const CROSSFADE = { type: "spring", stiffness: 260, damping: 34, mass: 0.8 } as const;
const BOUNDARY = /[\s\-_/.:]/;
const ROW = 36;
const GAP = 2;
const PAD = 5;

export type CommandItem = { id: string; label: string; hint?: string; keywords?: string };
export type UseCommandPaletteOptions = { items: CommandItem[]; onSelect: (item: CommandItem) => void; onDismiss?: () => void };

function scoreOne(text: string, query: string): number {
  const t = text.toLowerCase();
  let cursor = 0, total = 0, streak = 0;
  for (let i = 0; i < query.length; i++) {
    const at = t.indexOf(query[i], cursor);
    if (at < 0) return -1;
    streak = at === cursor && i > 0 ? streak + 1 : 0;
    total += 2 + streak * 4;
    if (at === 0) total += 12;
    else if (BOUNDARY.test(t[at - 1])) total += 8;
    cursor = at + 1;
  }
  return total;
}

function rank(items: CommandItem[], query: string): CommandItem[] {
  const q = query.trim().toLowerCase();
  if (!q) return items;
  const scored: { item: CommandItem; score: number; order: number }[] = [];
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const direct = scoreOne(item.label, q);
    const aliased = item.keywords ? scoreOne(item.keywords, q) - 3 : -1;
    const best = Math.max(direct, item.keywords ? aliased : -1);
    if (best < 0) continue;
    scored.push({ item, score: best - item.label.length * 0.05, order: i });
  }
  scored.sort((a, b) => b.score - a.score || a.order - b.order);
  return scored.map((s) => s.item);
}

function useCommandPalette({ items, onSelect, onDismiss }: UseCommandPaletteOptions) {
  const [query, setQuery] = useState("");
  const [pinned, setPinned] = useState<string | null>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const pointer = useRef({ x: -1, y: -1 });
  const select = useRef(onSelect); select.current = onSelect;
  const dismiss = useRef(onDismiss); dismiss.current = onDismiss;

  const results = useMemo(() => rank(items, query), [items, query]);
  const activeId = results.some((r) => r.id === pinned) ? pinned : (results[0]?.id ?? null);
  const activeIndex = results.findIndex((r) => r.id === activeId);

  useEffect(() => { if (listRef.current) listRef.current.scrollTop = 0; }, [query]);

  const reveal = (index: number) => {
    const list = listRef.current;
    const row = list?.children[index];
    if (!list || !(row instanceof HTMLElement)) return;
    const top = row.offsetTop - PAD, bottom = row.offsetTop + row.offsetHeight + PAD;
    if (top < list.scrollTop) list.scrollTop = top;
    else if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom - list.clientHeight;
  };
  const jump = (index: number) => {
    if (results.length === 0) return;
    const next = Math.max(0, Math.min(results.length - 1, index));
    setPinned(results[next].id);
    reveal(next);
  };
  const move = (delta: number) => {
    if (results.length === 0) return;
    const from = activeIndex < 0 ? 0 : activeIndex;
    jump((from + delta + results.length) % results.length);
  };
  const run = (item?: CommandItem) => {
    const target = item ?? results.find((r) => r.id === activeId);
    if (target) select.current(target);
  };
  const pointerActivate = (id: string, event: React.PointerEvent) => {
    const { x, y } = pointer.current;
    if (event.clientX === x && event.clientY === y) return;
    pointer.current = { x: event.clientX, y: event.clientY };
    if (id !== activeId) setPinned(id);
  };
  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === "ArrowDown") { event.preventDefault(); move(1); }
    else if (event.key === "ArrowUp") { event.preventDefault(); move(-1); }
    else if (event.key === "Home") { event.preventDefault(); jump(0); }
    else if (event.key === "End") { event.preventDefault(); jump(results.length - 1); }
    else if (event.key === "Enter") { event.preventDefault(); run(); }
    else if (event.key === "Escape") { event.preventDefault(); dismiss.current?.(); }
  };

  return { query, setQuery, results, activeId, listRef, onKeyDown, pointerActivate, run };
}

export type CommandPaletteProps = {
  items: CommandItem[]; onSelect: (item: CommandItem) => void; onDismiss?: () => void;
  open: boolean; placeholder?: string; emptyLabel?: string; label?: string; maxRows?: number;
};

export function CommandPalette({ items, onSelect, onDismiss, open, placeholder = "Search…", emptyLabel = "No match", label = "Command palette", maxRows = 7 }: CommandPaletteProps) {
  const uid = useId();
  const reduced = useReducedMotion();
  const inputRef = useRef<HTMLInputElement>(null);
  const { query, setQuery, results, activeId, listRef, onKeyDown, pointerActivate, run } = useCommandPalette({ items, onSelect, onDismiss });

  const rows = Math.max(1, Math.min(maxRows, items.length));
  const height = PAD * 2 + rows * ROW + (rows - 1) * GAP;
  const count = results.length;

  useEffect(() => { if (open) { setQuery(""); requestAnimationFrame(() => inputRef.current?.focus({ preventScroll: true })); } }, [open, setQuery]);

  // Dec 2026 fix: the "Esc" tag used to be plain static text (not clickable at
  // all -- looked like a button but did nothing), and the keyboard Escape
  // only worked while focus stayed inside the text input. A document-level
  // listener now closes the palette on Escape regardless of what has focus
  // inside it (clicking a row can shift focus away from the input).
  useEffect(() => {
    if (!open) return;
    function onDocKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") { event.preventDefault(); onDismiss?.(); }
    }
    document.addEventListener("keydown", onDocKeyDown, true);
    return () => document.removeEventListener("keydown", onDocKeyDown, true);
  }, [open, onDismiss]);

  const spring = reduced ? { duration: 0 } : CELL;
  const [host, setHost] = useState<HTMLElement | null>(null);
  useEffect(() => setHost(document.body), []);
  useEffect(() => {
    if (!open) return;
    const root = document.documentElement;
    const overflow = root.style.overflow;
    root.style.overflow = "hidden";
    return () => { root.style.overflow = overflow; };
  }, [open]);
  if (!host) return null;

  return createPortal(
    <AnimatePresence>
      {open && <motion.div
        key="palette-layer"
        className="fixed inset-0 z-50 flex items-start justify-center p-4 pt-[12vh]"
        initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
        transition={reduced ? { duration: 0 } : { duration: 0.15 }}
        onPointerDown={(event) => { if (event.target === event.currentTarget) onDismiss?.(); }}
      >
        <div aria-hidden className="absolute inset-0 bg-black/50" />
        <motion.div
          className="relative w-full max-w-[560px] overflow-hidden rounded-xl border bg-popover text-popover-foreground shadow-lg"
          initial={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.97, y: 8 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.98, y: 6 }}
          transition={reduced ? { duration: 0 } : { type: "spring", stiffness: 420, damping: 36, mass: 0.9 }}
        >
          <div className="flex h-12 items-center gap-2.5 border-b px-3">
            <svg viewBox="0 0 16 16" className="size-4 shrink-0 text-muted-foreground" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" aria-hidden><circle cx="7" cy="7" r="4.25" /><path d="M10.2 10.2 13.5 13.5" /></svg>
            <input
              ref={inputRef} type="text" role="combobox" aria-label={label} aria-expanded aria-controls={`${uid}-list`} aria-autocomplete="list"
              aria-activedescendant={activeId ? `${uid}-${activeId}` : undefined} autoComplete="off" spellCheck={false}
              value={query} placeholder={placeholder} onChange={(e) => setQuery(e.target.value)} onKeyDown={onKeyDown}
              className="h-full min-w-0 flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground"
            />
            <button type="button" onClick={() => onDismiss?.()} className="shrink-0 rounded border px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground" aria-label={label ? `${label} — close` : "Close"}>Esc</button>
          </div>
          <div className="relative" style={{ height }}>
            <ul ref={listRef} id={`${uid}-list`} role="listbox" aria-label={label} onMouseDown={(e) => e.preventDefault()}
              className="absolute inset-0 flex flex-col gap-0.5 overflow-y-auto overscroll-contain p-1.5">
              {results.map((item) => {
                const active = item.id === activeId;
                return <motion.li key={item.id} id={`${uid}-${item.id}`} role="option" aria-selected={active}
                  layout={reduced ? false : "position"} transition={spring}
                  onPointerMove={(e) => pointerActivate(item.id, e)} onClick={() => run(item)}
                  className="relative flex h-9 shrink-0 cursor-pointer items-center rounded-md px-2.5">
                  <motion.span aria-hidden initial={false} animate={{ opacity: active ? 1 : 0 }} transition={reduced ? { duration: 0 } : CROSSFADE} className="absolute inset-0 rounded-md bg-accent" />
                  <span className="relative flex min-w-0 flex-1 items-center gap-2.5">
                    <span className="truncate text-sm font-medium text-foreground">{item.label}</span>
                    {item.hint && <span className="ml-auto hidden shrink-0 text-xs text-muted-foreground sm:inline">{item.hint}</span>}
                  </span>
                </motion.li>;
              })}
            </ul>
            {count === 0 && <motion.p initial={reduced ? false : { opacity: 0 }} animate={{ opacity: 1 }} transition={reduced ? { duration: 0 } : CROSSFADE} className="pointer-events-none absolute inset-0 flex items-center justify-center px-3 text-center text-sm text-muted-foreground">{emptyLabel}</motion.p>}
          </div>
        </motion.div>
      </motion.div>}
    </AnimatePresence>,
    host
  );
}
