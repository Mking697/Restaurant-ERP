"use client";
import * as React from "react";
import { AppShell } from "@/components/app-shell";
import { PageHeader } from "@/components/page-header";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { useCurrentUser, hasCurrentModule } from "@/lib/current-user";
import { useBranches, useSelectedBranchId } from "@/lib/current-branch";
import { useTranslation } from "@/lib/i18n";
import { PendingWorkWidget } from "@/components/pending-work-widget";
import { Select } from "@/components/ui/select";
import { EmptyState } from "@/components/ui/empty-state";
import { Building2, Users, Clock, CalendarCheck, Wallet } from "lucide-react";
import { Field } from "./live-ui";
import EmployeesPanel from "./employees-panel";
import AttendancePanel from "./attendance-panel";
import LeavesPanel from "./leaves-panel";
import PayrollPanel from "./payroll-panel";
export default function WorkforcePage() {
  const actor = useCurrentUser(); const selected = useSelectedBranchId();
  const identity = `${actor.id}:${actor.authenticated}:${actor.role}:${actor.branchId}:${actor.moduleAccess.join(",")}:${selected}`;
  return <AppShell activeHref="/workforce"><WorkforceScope key={identity} selected={selected} /></AppShell>;
}
function WorkforceScope({ selected }: {selected:string}) {
  const {t} = useTranslation(); const actor = useCurrentUser(); const {branches,error} = useBranches();
  const [choice,setChoice] = React.useState("");
  const branchId = actor.role === "SUPER_ADMIN" ? (selected === "all" ? choice : selected) : actor.branchId ?? "";
  const payroll = hasCurrentModule(actor,"PAYROLL"); const attendance = hasCurrentModule(actor,"ATTENDANCE");
  const leaves = hasCurrentModule(actor,"LEAVE_SELF","LEAVE_APPROVAL","PAYROLL");
  const defaultTab = payroll ? "employees" : attendance ? "attendance" : "leaves";
  return <><PageHeader title={t("Workforce", "Staff aur payroll")} description={t("Branch employees, daily attendance, approved leave and monthly payroll records. No automatic holidays or bank transfers.", "Branch employees, roz ki attendance, approved leave aur monthly payroll records. Automatic chhutti ya bank transfer nahi.")} />
    {error && <p role="alert" className="mb-3 text-destructive">{error}</p>}
    {!payroll && !attendance && !leaves ? <p role="alert">{t("Workforce permission is required.", "Workforce permission chahiye.")}</p> : <>
      <div className="mb-4 flex max-w-sm items-start gap-3 rounded-xl border border-primary/20 bg-gradient-to-br from-primary/10 via-primary/5 to-transparent p-3.5 shadow-xs">
        <div aria-hidden="true" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-primary/20 bg-primary/10 text-primary"><Building2 className="h-4.5 w-4.5" /></div>
        <div className="min-w-0 flex-1"><Field label={t("Branch", "Branch")}><Select disabled={actor.role !== "SUPER_ADMIN" || selected !== "all"} value={branchId === "__no_branch__" ? "" : branchId} onChange={e => setChoice(e.target.value)}><option value="">{t("Select one branch", "Ek branch chuno")}</option>{branches.map(b => <option key={b.id} value={b.id}>{b.code} — {b.name}</option>)}</Select></Field></div>
      </div>
      <PendingWorkWidget />
      <Tabs key={branchId} defaultValue={defaultTab}><TabsList>{payroll && <TabsTrigger className="gap-1.5" value="employees">{t("Employees", "Employees")}<Users className="h-3.5 w-3.5" aria-hidden="true" /></TabsTrigger>}{attendance && <TabsTrigger className="gap-1.5" value="attendance">{t("Daily attendance", "Roz ki attendance")}<Clock className="h-3.5 w-3.5" aria-hidden="true" /></TabsTrigger>}{leaves && <TabsTrigger className="gap-1.5" value="leaves">{t("Leave requests", "Chhutti requests")}<CalendarCheck className="h-3.5 w-3.5" aria-hidden="true" /></TabsTrigger>}{payroll && <TabsTrigger className="gap-1.5" value="payroll">{t("Payroll", "Payroll")}<Wallet className="h-3.5 w-3.5" aria-hidden="true" /></TabsTrigger>}</TabsList>
        {branchId && branchId !== "__no_branch__" ? <>{payroll && <TabsContent value="employees"><EmployeesPanel branchId={branchId} /></TabsContent>}{attendance && <TabsContent value="attendance"><AttendancePanel branchId={branchId} /></TabsContent>}{leaves && <TabsContent value="leaves"><LeavesPanel branchId={branchId} /></TabsContent>}{payroll && <TabsContent value="payroll"><PayrollPanel branchId={branchId} /></TabsContent>}</> : <EmptyState icon={Building2} title={t("Select a branch to load its records.", "Records load karne ke liye ek branch chuno.")} />}
      </Tabs>
    </>}
  </>;
}
