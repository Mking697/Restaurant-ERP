"use client";
import * as React from "react";
import { useTranslation } from "@/lib/i18n";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { ActionState, DataTable, Field, LoadState, Panel, post, query, today, useAction, useResource } from "./live-ui";
import type { Attendance } from "./types";
export default function AttendancePanel({branchId}:{branchId:string}) {
  const {t} = useTranslation(); const [date,setDate] = React.useState(today);
  return <div className="space-y-4"><div className="max-w-xs"><Field label={t("Attendance date", "Attendance ki tareekh")}><Input required type="date" max={today()} value={date} onChange={e => setDate(e.target.value)} /></Field></div>{date && <AttendanceDay key={date} branchId={branchId} date={date} />}</div>;
}
// Dec 2026 (GAP fix: daily attendance was strictly one-employee-at-a-time,
// each with its own Save click/round-trip — a real daily grind for 10-20
// staff). Status selection is now lifted up to this component (one map,
// employeeId -> pending status) so "Mark all Present" can bulk-default
// every still-unmarked row, and "Save all changed rows" posts only the
// rows that actually differ from what's already saved, one after another
// through the SAME existing single-record /api/workforce/attendance
// endpoint (no new bulk API, no change to the audited per-row write path)
// — just one click instead of N.
function AttendanceDay({branchId,date}:{branchId:string;date:string}) {
  const {t} = useTranslation(); const resource = useResource<Attendance>(`/api/workforce/attendance?${query(branchId,{date})}`); const action = useAction();
  const [pending,setPending] = React.useState<Record<string,string>>({});
  React.useEffect(() => { setPending({}); }, [date, resource.data]);
  const markable = resource.data ? resource.data.employees.filter(employee => {
    const leave = resource.data!.leaves.find(row => row.employeeId === employee.id && row.status === "APPROVED");
    return !leave;
  }) : [];
  const savedStatus = (employeeId:string) => resource.data?.attendance.find(row => row.employeeId === employeeId)?.status ?? "";
  const effective = (employeeId:string) => pending[employeeId] ?? savedStatus(employeeId);
  const changed = markable.filter(employee => pending[employee.id] !== undefined && pending[employee.id] !== savedStatus(employee.id));
  const markAllPresent = () => {
    setPending(current => {
      const next = {...current};
      for (const employee of markable) if (!savedStatus(employee.id)) next[employee.id] = "PRESENT";
      return next;
    });
  };
  const markRemainingAbsent = () => {
    setPending(current => {
      const next = {...current};
      for (const employee of markable) if (!savedStatus(employee.id) && next[employee.id] === undefined) next[employee.id] = "ABSENT";
      return next;
    });
  };
  const saveAllChanged = async () => {
    if (!changed.length || date > today()) return;
    await action.run(async () => {
      for (const employee of changed) await post("/api/workforce/attendance", {employeeId: employee.id, date, status: pending[employee.id]});
      await resource.reload();
    }, t(`${changed.length} attendance row(s) saved and reloaded.`, `${changed.length} attendance row save hui aur reload hui.`));
  };
  return <Panel><div className="flex flex-wrap justify-between gap-2"><h2 className="font-semibold">{t("Daily attendance", "Roz ki attendance")}</h2><div className="flex gap-2"><Button variant="outline" disabled={resource.loading || action.busy || !markable.length} onClick={markAllPresent}>{t("Mark all Present", "Sabko Present mark karo")}</Button><Button variant="outline" disabled={resource.loading || action.busy || !markable.length} onClick={markRemainingAbsent}>{t("Mark remaining unmarked as Absent", "Baaki unmarked ko Absent mark karo")}</Button><Button disabled={resource.loading || action.busy || !changed.length} onClick={() => void saveAllChanged()}>{t(`Save all changed rows (${changed.length})`, `Sab badli hui rows save karo (${changed.length})`)}</Button><Button variant="outline" disabled={resource.loading || action.busy} onClick={() => void resource.reload().catch(() => {})}>{t("Reload", "Reload karo")}</Button></div></div><p className="text-sm text-muted-foreground">{t("Present = 1 unit; half-day = 0.5; absent = 0. Missing dates are not assumed present or absent. Approved leave is read-only. Finalized payroll dates are locked by the server.", "Present = 1 unit; half-day = 0.5; absent = 0. Missing dates ko present ya absent nahi maana jata. Approved leave read-only hai. Final payroll ki dates server par locked hain.")}</p><LoadState {...resource} empty={!resource.data?.employees.length} /><ActionState action={action} />
    {resource.data && <DataTable headers={[t("Employee", "Employee"),t("Saved status", "Saved status"),t("Mark attendance", "Attendance mark karo")]}>{resource.data.employees.map(employee => {
      const mark = resource.data!.attendance.find(row => row.employeeId === employee.id); const leave = resource.data!.leaves.find(row => row.employeeId === employee.id && row.status === "APPROVED"); const unclear = !leave && resource.data!.leaves.find(row => row.employeeId === employee.id && !row.status);
      return <tr key={employee.id}><td className="min-w-40">{employee.name}</td><td>{leave ? <span>{t("Approved leave · read-only", "Approved chhutti · read-only")} · {leave.payType === "PAID" ? t("Paid", "Paid") : t("Unpaid", "Unpaid")}</span> : unclear ? <span className="text-destructive">{t("Leave status unclear — contact admin", "Leave status unclear — admin se baat karo")}</span> : mark ? statusLabel(mark.status,t) : t("Unmarked", "Mark nahi hua")}</td><td>{!leave && <MarkRow employeeId={employee.id} employeeName={employee.name} date={date} value={effective(employee.id)} disabled={action.busy || date > today()} onChange={status => setPending(current => ({...current, [employee.id]: status}))} save={async status => {await action.run(async () => {await post("/api/workforce/attendance",{employeeId:employee.id,date,status});await resource.reload();},t("Attendance saved and reloaded.", "Attendance save hui aur reload hui."));}} />}</td></tr>;
    })}</DataTable>}
  </Panel>;
}
function MarkRow({employeeId,employeeName,date,value,disabled,onChange,save}:{employeeId:string;employeeName:string;date:string;value:string;disabled:boolean;onChange:(status:string)=>void;save:(status:string)=>Promise<void>}) {
  const {t} = useTranslation();
  return <form className="flex min-w-60 items-center gap-2" onSubmit={e => {e.preventDefault();void save(value);}}><Select aria-label={`${t("Attendance", "Attendance")} ${employeeName} ${date}`} id={`attendance-${employeeId}`} required disabled={disabled} value={value} onChange={e => onChange(e.target.value)}><option value="">{t("Select status", "Status chuno")}</option>{(["PRESENT","HALF_DAY","ABSENT"] as const).map(v => <option key={v} value={v}>{statusLabel(v,t)}</option>)}</Select><Button type="submit" disabled={disabled || !value}>{t("Save", "Save karo")}</Button></form>;
}
function statusLabel(status:string,t:(en:string,hi?:string)=>string) {return status === "PRESENT" ? t("Present", "Present") : status === "HALF_DAY" ? t("Half-day", "Aadha din") : t("Absent", "Absent");}
