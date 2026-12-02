"use client";
import { useUiCopy } from "@/lib/ui-copy";
import * as React from "react";
import { AppShell } from "@/components/app-shell";
import { PageHeader } from "@/components/page-header";
import { PendingWorkWidget } from "@/components/pending-work-widget";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { hasCurrentModule, requestJson, RequestJsonError, useCurrentUser } from "@/lib/current-user";
import { useSelectedBranchId } from "@/lib/current-branch";
import { formatInr } from "@/lib/utils";
import { useToast } from "@/components/toast";
import { Search, UserPlus, Gift } from "lucide-react";

// Nov 2026 (real-use audit, GAP: "Customers & Rewards is a dead feature —
// solid backend, zero UI; a Cashier has no way to even know this exists").
// This is the minimal staff-usable front end for the membership/points
// ledger that already exists in src/lib/server/{customers,rewards}.ts:
// search a returning customer, register a new one, see their REAL points
// balance (derived from the append-only reward_events ledger, never a
// mutable counter), and redeem. Earning itself now happens automatically
// when a POS order with a captured customer phone is settled (see
// settlePosOrder in pos-orders.ts) — this page is for lookup/registration
// and manual redemption at the till, not for recording a sale.

interface CustomerRow { id: string; phone: string; name: string; status: "ACTIVE" | "MERGED"; }
interface RewardEvent { id: string; type: "EARN" | "REDEEM" | "EXPIRE" | "REVERSE"; points: number; amountTsh: string | null; createdAt: string; }
interface RewardsResponse { balance: number; history: RewardEvent[] }

const EVENT_LABEL: Record<RewardEvent["type"], string> = { EARN: "Earned", REDEEM: "Redeemed", EXPIRE: "Expired", REVERSE: "Reversed" };
const EVENT_VARIANT: Record<RewardEvent["type"], "default" | "secondary" | "warning" | "destructive"> = { EARN: "default", REDEEM: "secondary", EXPIRE: "warning", REVERSE: "destructive" };

export default function CustomersPage() {
  const actor = useCurrentUser();
  const selected = useSelectedBranchId();
  return <ScopedCustomers key={JSON.stringify([actor.id, actor.role, actor.branchId, actor.authenticated, actor.moduleAccess, selected])} />;
}

function ScopedCustomers() {
  const uiText = useUiCopy();
  const actor = useCurrentUser();
  const selected = useSelectedBranchId();
  const allowed = hasCurrentModule(actor, "POS_CASHIER");
  const branchId = actor.role === "SUPER_ADMIN" ? (selected !== "all" ? selected : "") : actor.branchId ?? "";
  const { notify, notifyError, ToastHost } = useToast();

  const [query, setQuery] = React.useState("");
  const [results, setResults] = React.useState<CustomerRow[] | null>(null);
  const [searching, setSearching] = React.useState(false);
  const [selectedCustomer, setSelectedCustomer] = React.useState<CustomerRow | null>(null);
  const [rewards, setRewards] = React.useState<RewardsResponse | null>(null);
  const [loadingRewards, setLoadingRewards] = React.useState(false);
  const [redeemPoints, setRedeemPoints] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [registerName, setRegisterName] = React.useState("");
  const [registerPhone, setRegisterPhone] = React.useState("");

  async function runSearch() {
    if (!allowed || !query.trim()) return;
    setSearching(true);
    try {
      const data = await requestJson<{ customers: CustomerRow[] }>(`/api/customers?q=${encodeURIComponent(query.trim())}`);
      setResults(data.customers);
    } catch (err) { notifyError(err instanceof Error ? err.message : uiText("Search failed")); }
    finally { setSearching(false); }
  }

  async function openCustomer(customer: CustomerRow) {
    setSelectedCustomer(customer); setRewards(null); setRedeemPoints(""); setLoadingRewards(true);
    try {
      const data = await requestJson<RewardsResponse>(`/api/customers/${customer.id}/rewards`);
      setRewards(data);
    } catch (err) { notifyError(err instanceof Error ? err.message : uiText("Could not load member's points")); }
    finally { setLoadingRewards(false); }
  }

  async function registerCustomer() {
    if (!allowed || !branchId || !registerPhone.trim() || !registerName.trim() || busy) return;
    setBusy(true);
    try {
      const data = await requestJson<{ customer: CustomerRow; created: boolean }>("/api/customers", { method: "POST", body: JSON.stringify({ branchId, phone: registerPhone.trim(), name: registerName.trim() }) });
      notify(data.created ? uiText("Member registered") : uiText("This phone is already a member — opened their existing record"));
      setRegisterName(""); setRegisterPhone("");
      await openCustomer(data.customer);
    } catch (err) {
      notifyError(err instanceof RequestJsonError || err instanceof Error ? err.message : uiText("Could not register member"));
    } finally { setBusy(false); }
  }

  async function redeem() {
    if (!allowed || !branchId || !selectedCustomer || !redeemPoints.trim() || busy) return;
    const points = Number(redeemPoints);
    if (!Number.isInteger(points) || points <= 0) { notifyError(uiText("Enter a whole number of points")); return; }
    setBusy(true);
    try {
      await requestJson(`/api/customers/${selectedCustomer.id}/rewards/redeem`, { method: "POST", body: JSON.stringify({ branchId, points }) });
      notify(uiText(`Redeemed ${points} points`));
      setRedeemPoints("");
      await openCustomer(selectedCustomer);
    } catch (err) {
      notifyError(err instanceof RequestJsonError || err instanceof Error ? err.message : uiText("Could not redeem points"));
    } finally { setBusy(false); }
  }

  return (
    <AppShell>
      <ToastHost />
      <PageHeader
        title={uiText("Customers & Rewards")}
        description={uiText("Look up a returning customer by phone or name, or register a new member. Points are earned automatically when their phone is captured on a settled order — 1 point per TSh 1,000 spent, worth TSh 50 each when redeemed.")}
      />
      <PendingWorkWidget />
      {!allowed && <Card><CardContent className="p-6 text-sm text-muted-foreground">{uiText("You do not have access to this page.")}</CardContent></Card>}
      {allowed && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2"><Search className="size-4" />{uiText("Find a member")}</CardTitle>
              <CardDescription>{uiText("Search by phone number or name.")}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex gap-2">
                <Input value={query} onChange={e => setQuery(e.target.value)} placeholder={uiText("Phone or name, e.g. Amina")} onKeyDown={e => e.key === "Enter" && runSearch()} />
                <Button onClick={runSearch} disabled={searching || !query.trim()}>{uiText("Search")}</Button>
              </div>
              {results !== null && results.length === 0 && <p className="text-sm text-muted-foreground">{uiText("No ACTIVE member matches — register them below if this is a new customer.")}</p>}
              {results && results.length > 0 && (
                <Table>
                  <TableHeader><TableRow><TableHead>{uiText("Name")}</TableHead><TableHead>{uiText("Phone")}</TableHead><TableHead /></TableRow></TableHeader>
                  <TableBody>
                    {results.map(c => (
                      <TableRow key={c.id}>
                        <TableCell>{c.name}</TableCell>
                        <TableCell>{c.phone}</TableCell>
                        <TableCell><Button size="sm" variant="secondary" onClick={() => openCustomer(c)}>{uiText("Open")}</Button></TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
              <div className="rounded-md border p-3 space-y-2">
                <p className="text-sm font-medium flex items-center gap-2"><UserPlus className="size-4" />{uiText("Register a new member")}</p>
                <Input value={registerName} onChange={e => setRegisterName(e.target.value)} placeholder={uiText("Full name")} />
                <Input value={registerPhone} onChange={e => setRegisterPhone(e.target.value)} placeholder={uiText("Phone, e.g. 712345678")} />
                <Button onClick={registerCustomer} disabled={busy || !branchId || !registerName.trim() || !registerPhone.trim()}>{uiText("Register")}</Button>
                {!branchId && <p className="text-xs text-muted-foreground">{uiText("Select a branch above to register a new member.")}</p>}
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2"><Gift className="size-4" />{uiText("Member details")}</CardTitle>
              {selectedCustomer && <CardDescription>{selectedCustomer.name} · {selectedCustomer.phone}</CardDescription>}
            </CardHeader>
            <CardContent className="space-y-3">
              {!selectedCustomer && <p className="text-sm text-muted-foreground">{uiText("Search and open a member to see their points balance and history.")}</p>}
              {selectedCustomer && loadingRewards && <p className="text-sm text-muted-foreground">{uiText("Loading…")}</p>}
              {selectedCustomer && rewards && (
                <>
                  <div className="relative overflow-hidden rounded-lg border border-primary/25 bg-gradient-to-br from-primary/10 via-primary/5 to-transparent p-4">
                    <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{uiText("Points balance")}</p>
                    <p className="mt-1 font-mono text-3xl font-bold text-primary">{rewards.balance} <span className="text-base font-normal text-foreground">{uiText("pts")}</span></p>
                    <p className="mt-1 text-xs text-muted-foreground">{uiText(`Worth ${formatInr((rewards.balance * 50).toFixed(2))} if redeemed now`)}</p>
                  </div>
                  <div className="flex gap-2">
                    <Input type="number" min={1} max={rewards.balance} value={redeemPoints} onChange={e => setRedeemPoints(e.target.value)} placeholder={uiText("Points to redeem")} disabled={rewards.balance <= 0} />
                    <Button onClick={redeem} disabled={busy || !redeemPoints.trim() || rewards.balance <= 0}>{uiText("Redeem")}</Button>
                  </div>
                  {rewards.balance <= 0 && <p className="text-xs text-muted-foreground">{uiText("No points available to redeem.")}</p>}
                  <Table>
                    <TableHeader><TableRow><TableHead>{uiText("Date")}</TableHead><TableHead>{uiText("Event")}</TableHead><TableHead>{uiText("Points")}</TableHead><TableHead>{uiText("Value")}</TableHead></TableRow></TableHeader>
                    <TableBody>
                      {rewards.history.map(e => (
                        <TableRow key={e.id}>
                          <TableCell className="text-sm text-muted-foreground">{new Date(e.createdAt).toLocaleDateString()}</TableCell>
                          <TableCell><Badge variant={EVENT_VARIANT[e.type]}>{uiText(EVENT_LABEL[e.type])}</Badge></TableCell>
                          <TableCell>{e.points}</TableCell>
                          <TableCell>{e.amountTsh ? formatInr(e.amountTsh) : "—"}</TableCell>
                        </TableRow>
                      ))}
                      {rewards.history.length === 0 && <TableRow><TableCell colSpan={4} className="text-sm text-muted-foreground">{uiText("No reward activity yet.")}</TableCell></TableRow>}
                    </TableBody>
                  </Table>
                </>
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </AppShell>
  );
}
