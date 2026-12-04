"use client";
/**
 * Enhanced Dashboard cards — adapted from a 21st.dev community component
 * ("Admin Dashboard Cards" by wrapcoders) into this app's own design
 * tokens (`@/lib/utils` cn/formatCurrency/formatPercent — TSh, not
 * USD/EUR/GBP) and shadcn chart-1..5 CSS variables already defined in
 * globals.css. Pure SVG, zero charting-library dependency.
 *
 * These are presentational building blocks only — every value they render
 * is a prop supplied by the caller from a real API response. None of them
 * invent a number, a trend delta or a "previous period" line when the
 * caller doesn't have that real data (see the `hasPrevious` guard below).
 */
import * as React from "react";
import { ArrowDownRight, ArrowUpRight, Minus, type LucideIcon } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { cn, formatCurrency, formatPercent } from "@/lib/utils";

function compactTsh(value: number): string {
  if (Math.abs(value) >= 1000) return `TSh ${(value / 1000).toFixed(value % 1000 === 0 ? 0 : 1)}K`;
  return formatCurrency(value);
}

export type StatAccent = "primary" | "chart-1" | "chart-2" | "chart-3" | "chart-4" | "chart-5" | "destructive";

export const ACCENT_STYLES: Record<StatAccent, { stripe: string; badge: string; text: string }> = {
  primary: { stripe: "from-primary/50 via-primary/15 to-transparent", badge: "bg-primary/10 text-primary border-primary/20", text: "text-primary" },
  "chart-1": { stripe: "from-chart-1/50 via-chart-1/15 to-transparent", badge: "bg-chart-1/10 text-chart-1 border-chart-1/20", text: "text-chart-1" },
  "chart-2": { stripe: "from-chart-2/50 via-chart-2/15 to-transparent", badge: "bg-chart-2/10 text-chart-2 border-chart-2/20", text: "text-chart-2" },
  "chart-3": { stripe: "from-chart-3/50 via-chart-3/15 to-transparent", badge: "bg-chart-3/10 text-chart-3 border-chart-3/20", text: "text-chart-3" },
  "chart-4": { stripe: "from-chart-4/50 via-chart-4/15 to-transparent", badge: "bg-chart-4/10 text-chart-4 border-chart-4/20", text: "text-chart-4" },
  "chart-5": { stripe: "from-chart-5/50 via-chart-5/15 to-transparent", badge: "bg-chart-5/10 text-chart-5 border-chart-5/20", text: "text-chart-5" },
  destructive: { stripe: "from-destructive/50 via-destructive/15 to-transparent", badge: "bg-destructive/10 text-destructive border-destructive/20", text: "text-destructive" },
};

export function MetricTrend({ value, invert = false }: { value: number; invert?: boolean }) {
  const isZero = Math.abs(value) < 0.001;
  const isPositive = value > 0;
  const isGood = invert ? !isPositive : isPositive;
  const Icon = isZero ? Minus : isPositive ? ArrowUpRight : ArrowDownRight;
  const tone = isZero ? "bg-muted text-muted-foreground border-border" : isGood ? "bg-chart-2/10 text-chart-2 border-chart-2/25" : "bg-destructive/10 text-destructive border-destructive/25";
  return <span className={cn("inline-flex items-center gap-0.5 rounded-full border px-2 py-0.5 text-[11px] font-semibold tabular-nums", tone)}>
    <Icon className="h-3 w-3 shrink-0" aria-hidden="true" />{formatPercent(Math.abs(value))}
  </span>;
}

export interface StatCardProps {
  label: string;
  value: string;
  delta?: number; // real percent change only — omit entirely if not actually measured
  hint?: string;
  icon?: LucideIcon;
  accent?: StatAccent;
  invertTrend?: boolean;
  loading?: boolean;
  onClick?: () => void;
}
export function StatCard({ label, value, delta, hint, icon: Icon, accent = "primary", invertTrend = false, loading = false, onClick }: StatCardProps) {
  const styles = ACCENT_STYLES[accent];
  return (
    <div
      className={cn(
        "group relative flex h-full flex-col justify-between overflow-hidden rounded-xl border border-border/80 bg-card p-4 text-card-foreground shadow-xs transition-transform duration-200 hover:-translate-y-0.5 hover:shadow-sm sm:p-4.5",
        onClick && !loading && "cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      )}
      role={onClick && !loading ? "button" : undefined}
      tabIndex={onClick && !loading ? 0 : undefined}
      onClick={onClick && !loading ? onClick : undefined}
      onKeyDown={onClick && !loading ? (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onClick(); } } : undefined}
    >
      <span aria-hidden="true" className={cn("pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r opacity-90", styles.stripe)} />
      <AnimatePresence mode="wait" initial={false}>
      {loading ? (
        <motion.div key="skeleton" exit={{ opacity: 0 }} className="animate-pulse space-y-3" aria-busy="true" aria-label={`Loading ${label}`}>
          <div className="flex items-center justify-between"><div className="h-3 w-20 rounded bg-muted" /><div className="h-9 w-9 rounded-lg bg-muted" /></div>
          <div className="h-7 w-28 rounded bg-muted" /><div className="h-3 w-24 rounded bg-muted" />
        </motion.div>
      ) : (
        <motion.div key="content" initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25, ease: "easeOut" }}>
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{label}</p>
              <p className="mt-2 truncate font-mono text-2xl font-bold tracking-tight text-foreground tabular-nums sm:text-2xl lg:text-3xl">{value}</p>
            </div>
            {Icon && <div className={cn("flex shrink-0 items-center justify-center rounded-lg border p-2", styles.badge)} aria-hidden="true"><Icon className={cn("h-4 w-4 sm:h-4.5 sm:w-4.5", styles.text)} /></div>}
          </div>
          {(delta !== undefined || hint) && (
            <div className="mt-3.5 flex flex-wrap items-center gap-2 text-[13px]">
              {delta !== undefined && <MetricTrend value={delta} invert={invertTrend} />}
              {hint && <span className="truncate text-muted-foreground text-[13px]">{hint}</span>}
            </div>
          )}
        </motion.div>
      )}
      </AnimatePresence>
    </div>
  );
}

export interface DataCardProps {
  title?: React.ReactNode;
  description?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
  bodyClassName?: string;
  children: React.ReactNode;
}
export function DataCard({ title, description, action, className, bodyClassName, children }: DataCardProps) {
  const hasHeader = Boolean(title || description || action);
  return (
    <div className={cn("flex h-full flex-col overflow-hidden rounded-xl border border-border/80 bg-card text-card-foreground shadow-xs transition-shadow duration-200 hover:shadow-sm", className)}>
      {hasHeader && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/70 px-5 py-3.5 sm:py-4">
          <div className="min-w-0">
            {title && <h3 className="text-[15px] font-semibold tracking-tight text-foreground sm:text-base">{title}</h3>}
            {description && <p className="mt-0.5 text-[13px] text-muted-foreground">{description}</p>}
          </div>
          {action && <div className="flex shrink-0 items-center gap-2">{action}</div>}
        </div>
      )}
      <div className={cn("flex flex-1 flex-col p-5", bodyClassName)}>{children}</div>
    </div>
  );
}

export interface RevenuePoint { label: string; value: number; previous?: number }
export function RevenueOverviewCard({ title, description, data = [], action }: { title: string; description?: string; data: RevenuePoint[]; action?: React.ReactNode }) {
  const [hoverIndex, setHoverIndex] = React.useState<number | null>(null);
  const uniqueId = React.useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const gradientId = `revenueGlow-${uniqueId}`;
  const width = 640, height = 285;
  const padding = { top: 18, right: 24, bottom: 34, left: 54 };
  const innerW = width - padding.left - padding.right;
  const innerH = height - padding.top - padding.bottom;
  // Only treat "previous period" as real if the caller actually supplied it
  // on at least one point — never draw an invented flat comparison line.
  const hasPrevious = data.some((d) => d.previous !== undefined);
  const maxDataVal = data.length > 0 ? Math.max(...data.map((d) => Math.max(d.value, d.previous ?? 0))) : 0;
  const maxVal = Math.max(1000, Math.ceil((maxDataVal * 1.12) / 1000) * 1000);
  const getY = (val: number) => padding.top + innerH - (val / maxVal) * innerH;
  const getX = (idx: number) => padding.left + (idx / Math.max(data.length - 1, 1)) * innerW;
  const makeSmoothPath = (values: number[]) => {
    if (values.length === 0) return "";
    const pts = values.map((v, i) => ({ x: getX(i), y: getY(v) }));
    let d = `M ${pts[0].x} ${pts[0].y}`;
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = i > 0 ? pts[i - 1] : pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = i < pts.length - 2 ? pts[i + 2] : p2;
      const cp1x = p1.x + (p2.x - p0.x) / 6, cp1y = p1.y + (p2.y - p0.y) / 6;
      const cp2x = p2.x - (p3.x - p1.x) / 6, cp2y = p2.y - (p3.y - p1.y) / 6;
      d += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
    }
    return d;
  };
  const linePath = makeSmoothPath(data.map((d) => d.value));
  const prevLinePath = hasPrevious ? makeSmoothPath(data.map((d) => d.previous ?? 0)) : "";
  const areaPath = data.length > 0 ? `${linePath} L ${getX(data.length - 1)} ${padding.top + innerH} L ${getX(0)} ${padding.top + innerH} Z` : "";
  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((ratio) => Math.round(maxVal * ratio));
  const activePoint = hoverIndex !== null && hoverIndex < data.length ? data[hoverIndex] : null;
  const handleKeyDown = (e: React.KeyboardEvent<SVGSVGElement>) => {
    if (data.length === 0) return;
    if (e.key === "ArrowRight") { e.preventDefault(); setHoverIndex((p) => (p === null || p >= data.length - 1 ? 0 : p + 1)); }
    else if (e.key === "ArrowLeft") { e.preventDefault(); setHoverIndex((p) => (p === null || p <= 0 ? data.length - 1 : p - 1)); }
    else if (e.key === "Escape") { e.preventDefault(); setHoverIndex(null); }
  };
  return (
    <DataCard title={title} description={description} action={action} bodyClassName="flex flex-1 flex-col justify-between">
      {data.length === 0 ? (
        <div className="flex h-56 w-full flex-col items-center justify-center text-center text-[13px] text-muted-foreground"><p>No revenue data available for this period.</p></div>
      ) : (
        <div className="relative w-full flex-1">
          <div className="sr-only" aria-live="polite" role="status">
            {activePoint ? `${activePoint.label}: revenue ${formatCurrency(activePoint.value)}${activePoint.previous !== undefined ? `, previous period ${formatCurrency(activePoint.previous)}` : ""}` : "Interactive chart showing revenue over time. Use arrow keys to explore points."}
          </div>
          <svg viewBox={`0 0 ${width} ${height}`} className="h-auto w-full select-none overflow-visible rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" tabIndex={0} role="region" aria-label="Interactive revenue overview chart. Use arrow keys to explore data points." onKeyDown={handleKeyDown} onMouseLeave={() => setHoverIndex(null)}>
            <defs><linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--color-chart-1, var(--color-primary))" stopOpacity="0.35" />
              <stop offset="100%" stopColor="var(--color-chart-1, var(--color-primary))" stopOpacity="0" />
            </linearGradient></defs>
            {yTicks.map((tick) => { const y = getY(tick); return (
              <g key={tick} className="text-muted-foreground/40">
                <line x1={padding.left} y1={y} x2={width - padding.right} y2={y} stroke="currentColor" strokeDasharray="3 3" strokeWidth="1" />
                <text x={padding.left - 12} y={y + 3.5} textAnchor="end" fontSize={10} className="select-none fill-muted-foreground/75 font-mono text-[10px] tabular-nums">{compactTsh(tick)}</text>
              </g>
            ); })}
            {areaPath && <path d={areaPath} fill={`url(#${gradientId})`} />}
            {prevLinePath && <path d={prevLinePath} fill="none" stroke="var(--color-chart-2)" strokeWidth="2" strokeDasharray="4 4" className="opacity-80" />}
            {linePath && <path d={linePath} fill="none" stroke="var(--color-chart-1, var(--color-primary))" strokeWidth="2.5" strokeLinecap="round" />}
            {data.map((d, i) => {
              const x = getX(i), yCurrent = getY(d.value), yPrev = getY(d.previous ?? 0), isHovered = hoverIndex === i;
              return (
                <g key={`${d.label}-${i}`}>
                  <text x={x} y={height - 12} textAnchor="middle" fontSize={10} className={cn("select-none fill-muted-foreground/75 text-[10px] font-medium transition-colors", isHovered && "fill-foreground font-semibold")}>{d.label}</text>
                  {isHovered && <line x1={x} y1={padding.top} x2={x} y2={padding.top + innerH} stroke="currentColor" strokeWidth="1" strokeDasharray="2 2" className="text-muted-foreground" />}
                  {isHovered && d.previous !== undefined && <circle cx={x} cy={yPrev} r="4" fill="var(--color-chart-2)" stroke="var(--color-card)" strokeWidth="2" />}
                  {(isHovered || i === data.length - 1) && <circle cx={x} cy={yCurrent} r={isHovered ? 6 : 4} fill="var(--color-chart-1, var(--color-primary))" stroke="var(--color-card)" strokeWidth="2" className="transition-[r,fill] duration-150" />}
                </g>
              );
            })}
          </svg>
        </div>
      )}
    </DataCard>
  );
}

export interface CategoryShare { label: string; value: number; color?: string }
export function SalesByCategoryCard({ title, description, data = [] }: { title: string; description?: string; data: CategoryShare[] }) {
  const [activeSlice, setActiveSlice] = React.useState<number | null>(null);
  const total = React.useMemo(() => data.reduce((acc, cur) => acc + cur.value, 0), [data]);
  const palette = ["var(--color-chart-1)", "var(--color-chart-2)", "var(--color-chart-3)", "var(--color-chart-4)", "var(--color-chart-5)"];
  const size = 180, center = size / 2, outerR = 76, innerR = 50;
  let currentAngle = -Math.PI / 2;
  const slices = data.map((item, idx) => {
    const fraction = total > 0 ? item.value / total : 0;
    const angle = fraction * 2 * Math.PI;
    const startAngle = currentAngle, endAngle = currentAngle + angle;
    currentAngle += angle;
    const x1 = center + outerR * Math.cos(startAngle), y1 = center + outerR * Math.sin(startAngle);
    const x2 = center + outerR * Math.cos(endAngle), y2 = center + outerR * Math.sin(endAngle);
    const x3 = center + innerR * Math.cos(endAngle), y3 = center + innerR * Math.sin(endAngle);
    const x4 = center + innerR * Math.cos(startAngle), y4 = center + innerR * Math.sin(startAngle);
    const largeArc = angle > Math.PI ? 1 : 0;
    const pathData = `M ${x1} ${y1} A ${outerR} ${outerR} 0 ${largeArc} 1 ${x2} ${y2} L ${x3} ${y3} A ${innerR} ${innerR} 0 ${largeArc} 0 ${x4} ${y4} Z`;
    return { ...item, pathData, color: item.color || palette[idx % palette.length], percentage: fraction * 100 };
  });
  const handleSliceKeyDown = (e: React.KeyboardEvent, index: number) => {
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setActiveSlice(activeSlice === index ? null : index); }
    else if (e.key === "ArrowRight" || e.key === "ArrowDown") { e.preventDefault(); setActiveSlice((index + 1) % slices.length); }
    else if (e.key === "ArrowLeft" || e.key === "ArrowUp") { e.preventDefault(); setActiveSlice((index - 1 + slices.length) % slices.length); }
    else if (e.key === "Escape") { e.preventDefault(); setActiveSlice(null); }
  };
  return (
    <DataCard title={title} description={description} bodyClassName="flex flex-1 flex-col items-center justify-between">
      {slices.length === 0 ? (
        <div className="flex h-56 w-full flex-col items-center justify-center text-center text-[13px] text-muted-foreground"><p>No category breakdown available.</p></div>
      ) : (
        <div className="flex w-full flex-1 flex-col items-center justify-between">
          <div className="sr-only" aria-live="polite" role="status">{activeSlice !== null ? `${slices[activeSlice].label}: ${slices[activeSlice].percentage.toFixed(1)}% of total, ${formatCurrency(slices[activeSlice].value)}` : `Total across all categories: ${formatCurrency(total)}`}</div>
          <div className="relative flex items-center justify-center">
            <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="select-none overflow-visible" role="img" aria-label="Sales breakdown donut chart">
              {slices.map((slice, i) => {
                const isHovered = activeSlice === i;
                return <path key={slice.label} d={slice.pathData} fill={slice.color} stroke="var(--color-card)" strokeWidth="2.5" tabIndex={0} role="button" aria-label={`${slice.label}: ${slice.percentage.toFixed(1)}%`}
                  className="cursor-pointer transition-transform transition-opacity duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  style={{ opacity: activeSlice !== null && !isHovered ? 0.65 : 1, transform: isHovered ? "scale(1.04)" : "scale(1)", transformOrigin: `${center}px ${center}px` }}
                  onMouseEnter={() => setActiveSlice(i)} onMouseLeave={() => setActiveSlice(null)} onFocus={() => setActiveSlice(i)} onBlur={() => setActiveSlice(null)} onKeyDown={(e) => handleSliceKeyDown(e, i)} />;
              })}
            </svg>
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
              {activeSlice !== null ? (<><span className="font-mono text-base font-bold text-foreground">{slices[activeSlice].percentage.toFixed(1)}%</span><span className="max-w-[80px] truncate text-[10px] text-muted-foreground">{slices[activeSlice].label}</span></>)
                : (<><span className="text-[10px] uppercase tracking-wider text-muted-foreground">Total</span><span className="font-mono text-sm font-bold text-foreground">{compactTsh(total)}</span></>)}
            </div>
          </div>
          <ul className="mt-4 w-full space-y-2" aria-label="Category breakdown list">
            {slices.map((slice, i) => (
              <li key={slice.label} tabIndex={0} role="button" aria-label={`${slice.label}: ${slice.percentage.toFixed(1)}%`}
                onMouseEnter={() => setActiveSlice(i)} onMouseLeave={() => setActiveSlice(null)} onFocus={() => setActiveSlice(i)} onBlur={() => setActiveSlice(null)}
                onClick={() => setActiveSlice(activeSlice === i ? null : i)} onKeyDown={(e) => handleSliceKeyDown(e, i)}
                className={cn("flex cursor-pointer items-center justify-between rounded-md px-2 py-1 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", activeSlice === i ? "bg-muted font-medium text-foreground" : "text-muted-foreground hover:bg-muted/50")}>
                <div className="flex min-w-0 items-center gap-2"><span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: slice.color }} aria-hidden="true" /><span className="truncate text-xs text-foreground sm:text-sm">{slice.label}</span></div>
                <span className="font-mono text-xs font-medium tabular-nums text-foreground">{slice.percentage.toFixed(1)}%</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </DataCard>
  );
}
