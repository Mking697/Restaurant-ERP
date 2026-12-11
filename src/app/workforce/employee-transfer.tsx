"use client";
import * as React from "react";
import { useCurrentUser } from "@/lib/current-user";
import { useBranches } from "@/lib/current-branch";
import { useTranslation } from "@/lib/i18n";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import type { Employee } from "./types";
import { ActionState, DataTable, Field, post, today, useAction } from "./live-ui";
export default function EmployeeTransfer({employee,reload}:{employee:Employee;reload:()=>Promise<unknown>}){
 const actor=useCurrentUser(),{branches,error}=useBranches(),{t}=useTranslation(),action=useAction();
 const [newBranchId,setBranch]=React.useState(""),[effectiveDate,setDate]=React.useState(today);
 const name=(id:string)=>branches.find(b=>b.id===id)?.name??id;
 return <div className="space-y-3"><h3 className="font-semibold">{t("Branch transfer · same employee ID","Branch transfer · wahi employee ID")}</h3><p className="text-sm text-muted-foreground">{t("Effective date is inclusive at the new branch. Attendance, joining date and compensation history are never moved or recreated. Historical and future payroll are allocated by this dated history. A scheduled future transfer does not change today's attendance branch. Conflicting activity or finalized payroll blocks a transfer.","Effective date se nayi branch lagu hoti hai. Attendance, joining date aur rate history move ya recreate nahi hoti. Payroll dated history ke hisaab se allocate hota hai. Future transfer aaj ki attendance branch nahi badalta. Conflicting activity ya final payroll ho toh transfer blocked hai.")}</p>{error&&<p role="alert">{error}</p>}{actor.role==="SUPER_ADMIN"&&!employee.leftOn&&<form onSubmit={async e=>{e.preventDefault();await action.run(async()=>{await post(`/api/workforce/employees/${encodeURIComponent(employee.id)}/transfer`,{newBranchId,effectiveDate});await reload();},t("Transfer saved; employee list reloaded.","Transfer save hua; employee list reload hui."));}}><fieldset disabled={action.busy||!!error} className="grid gap-3 sm:grid-cols-3"><Field label={t("Destination branch","Nayi branch")}><Select required value={newBranchId} onChange={e=>setBranch(e.target.value)}><option value="">{t("Select a branch","Branch chuno")}</option>{branches.filter(b=>b.id!==employee.branchId).map(b=><option key={b.id} value={b.id}>{b.code} — {b.name}</option>)}</Select></Field><Field label={t("Transfer effective date","Transfer lagu tareekh")}><Input type="date" required min={employee.joinedOn} value={effectiveDate} onChange={e=>setDate(e.target.value)}/></Field><Button className="self-end" type="submit">{t("Transfer employee","Employee transfer karo")}</Button></fieldset></form>}<ActionState action={action}/><DataTable headers={["Effective date","From branch","To branch"]}>{(employee.branchTransfers??[]).map(transfer=><tr key={transfer.id}><td>{transfer.effectiveDate}</td><td>{name(transfer.fromBranchId)}</td><td>{name(transfer.toBranchId)}</td></tr>)}</DataTable></div>;
}
