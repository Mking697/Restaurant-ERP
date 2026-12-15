"use client";
import * as React from "react";
import { Send, CheckCircle2 } from "lucide-react";
import { useUiCopy } from "@/lib/ui-copy";
import { requestJson, useCurrentUser } from "@/lib/current-user";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

// Dec 2026 Owner request: until now a hard safety-block error (POS
// "Insufficient NON-EXPIRED verified batch stock... requires Owner
// reconciliation", Cash Drop "Collection evidence missing... shift close
// blocked") left staff with no in-app next action — they had to separately
// find and message the Owner in person/WhatsApp. Drop this button right
// next to that exact error text; see src/lib/server/staff-escalations.ts
// and src/app/api/staff-escalations/route.ts for the backing table/API.
//
// Deliberately NOT shown for routine validation ("required field missing",
// "enter a valid X") — callers should gate this with isEscalatableError()
// below before rendering, not show it on every error.
const HARD_BLOCK_PATTERNS = [/requires owner reconciliation/i, /shift close blocked/i];

/** True only for the genuine hard-block errors this feature targets — not
 * routine client-side/field validation messages. */
export function isEscalatableError(message: string | null | undefined): boolean {
  if (!message) return false;
  return HARD_BLOCK_PATTERNS.some((pattern) => pattern.test(message));
}

interface EscalateToOwnerButtonProps {
  /** Screen key recorded on the escalation, e.g. "POS" | "CASH_DROP". */
  screen: string;
  /** The exact blocking error text shown to staff — captured verbatim. */
  errorMessage: string;
  className?: string;
}

type EscalateState = "idle" | "editing" | "sending" | "sent" | "error";

export function EscalateToOwnerButton({ screen, errorMessage, className }: EscalateToOwnerButtonProps) {
  const uiText = useUiCopy();
  const actor = useCurrentUser();
  const [state, setState] = React.useState<EscalateState>("idle");
  const [note, setNote] = React.useState("");

  if (!actor.authenticated || !errorMessage) return null;

  async function send() {
    setState("sending");
    try {
      await requestJson("/api/staff-escalations", {
        method: "POST",
        body: JSON.stringify({ screen, errorMessage, contextNote: note.trim() || undefined }),
      });
      setState("sent");
    } catch {
      setState("error");
    }
  }

  if (state === "sent") {
    return (
      <p role="status" className={cn("mt-1 flex items-center gap-1.5 text-xs font-medium text-chart-2", className)}>
        <CheckCircle2 className="size-3.5 shrink-0" aria-hidden />
        {uiText("Owner ko bhej diya — wo jald dekhenge.", "Owner ko bhej diya — wo jald dekhenge.")}
      </p>
    );
  }

  if (state === "editing" || state === "sending" || state === "error") {
    return (
      <div className={cn("mt-1.5 flex flex-col gap-1.5 rounded-md border border-dashed border-destructive/30 bg-destructive/5 p-2", className)}>
        {state === "error" && (
          <p role="alert" className="text-xs text-destructive">
            {uiText("Could not send. Try again.", "Bhej nahi paya. Dobara try karein.")}
          </p>
        )}
        <input
          className="w-full rounded border border-input bg-background px-2 py-1 text-xs"
          placeholder={uiText("Optional note for the Owner", "Owner ke liye optional note")}
          value={note}
          onChange={(event) => setNote(event.target.value)}
          disabled={state === "sending"}
          maxLength={500}
        />
        <div className="flex gap-2">
          <Button type="button" size="sm" variant="destructive" disabled={state === "sending"} onClick={send}>
            {state === "sending" ? uiText("Sending…", "Bhej raha hai…") : uiText("Send to Owner", "Owner ko bhejein")}
          </Button>
          <Button type="button" size="sm" variant="ghost" disabled={state === "sending"} onClick={() => setState("idle")}>
            {uiText("Cancel", "Cancel karein")}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <Button
      type="button"
      size="sm"
      variant="outline"
      className={cn("mt-1.5 gap-1.5 border-destructive/40 text-destructive hover:bg-destructive/10", className)}
      onClick={() => setState("editing")}
    >
      <Send className="size-3.5" aria-hidden />
      {uiText("Escalate to Owner", "Owner ko escalate karein")}
    </Button>
  );
}
