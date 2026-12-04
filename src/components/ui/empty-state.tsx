"use client";
import * as React from "react";
import type { LucideIcon } from "lucide-react";
import { motion } from "motion/react";
import { cn } from "@/lib/utils";

/** Consistent "nothing here yet" treatment for lists/tables across every
 * module — replaces ad-hoc `<p>No data</p>` text with an icon + message
 * (+ optional action), so an empty branch/filter reads as "nothing matches
 * yet", not "the page is broken". Purely presentational: callers still
 * decide exactly when to render it from their own real (never invented)
 * data length. */
export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  className,
}: {
  icon?: LucideIcon;
  title: string;
  description?: string;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.98 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ duration: 0.2, ease: "easeOut" }}
      className={cn("flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-border/80 px-6 py-10 text-center", className)}
    >
      {Icon && (
        <motion.div
          initial={{ scale: 0.7, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ duration: 0.25, delay: 0.05, type: "spring", stiffness: 300, damping: 20 }}
          className="mb-1 flex h-10 w-10 items-center justify-center rounded-full bg-muted"
          aria-hidden="true"
        >
          <Icon className="h-5 w-5 text-muted-foreground" />
        </motion.div>
      )}
      <p className="text-sm font-medium text-foreground">{title}</p>
      {description && <p className="max-w-sm text-xs text-muted-foreground">{description}</p>}
      {action && <div className="mt-2">{action}</div>}
    </motion.div>
  );
}
