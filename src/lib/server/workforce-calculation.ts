import { HttpError } from './permissions';
import { businessDateString } from './business-calendar';
export function day(value: unknown): string {
 if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value)||value<'1900-01-01'||value>'2199-12-31') throw new HttpError(400,'Invalid date'); const parsed=new Date(value+'T00:00:00Z'); if(!Number.isFinite(parsed.getTime())||parsed.toISOString().slice(0,10)!==value) throw new HttpError(400,'Invalid date'); return value;
}
export function monthRange(value: unknown) {
 if(typeof value!=='string'||!/^\d{4}-(0[1-9]|1[0-2])$/.test(value)) throw new HttpError(400,'Invalid month');
 const start=day(value+'-01'), date=new Date(start+'T00:00:00Z'); date.setUTCMonth(date.getUTCMonth()+1); date.setUTCDate(0);
 return {start,end:date.toISOString().slice(0,10),calendarDays:date.getUTCDate()};
}
export function days(start:string,end:string) { const result:string[]=[]; for(let d=new Date(start+'T00:00:00Z');d.toISOString().slice(0,10)<=end;d.setUTCDate(d.getUTCDate()+1)) result.push(d.toISOString().slice(0,10)); return result; }
// Dec 2026 (branch-transfer continuity): small date-math helper shared by
// workforce.ts's split-branch payroll proration (clamping a virtual
// leftOn to the day before a transfer's effectiveDate).
export function addDays(date:string,delta:number):string { const d=new Date(date+'T00:00:00Z'); d.setUTCDate(d.getUTCDate()+delta); return d.toISOString().slice(0,10); }
export function paise(value:unknown) { if(typeof value!=='string'||!/^\d{1,9}(\.\d{1,2})?$/.test(value)) throw new HttpError(400,'Rate must be a positive INR decimal string'); const [a,b='']=value.split('.'); const n=BigInt(a)*BigInt(100)+BigInt(b.padEnd(2,'0')); if(n<=BigInt(0)) throw new HttpError(400,'Rate must be positive'); return n; }
export function money(n:bigint){ return `${n/BigInt(100)}.${String(n%BigInt(100)).padStart(2,'0')}`; }
export type Employee = {id:string;branchId:string;name:string;employmentType:string;joinedOn:string;leftOn:string|null};
export type Rate={effectiveFrom:string;rate:string;employmentType:string};
export type Mark={date:string;status:string};
export type Leave={startDate:string;endDate:string;status:string;payType:string|null};
// GAP-008 (October 31, 2026): Tanzania EAT, delegating to the canonical
// src/lib/server/business-calendar.ts definition — kept under this name
// (despite no longer being India-coded) to avoid touching every payroll/
// attendance caller in this same pass; behavior is fully Tanzania EAT.
export function businessDate(now=new Date()) { return businessDateString(now); }
export type BranchTransfer={fromBranchId:string;toBranchId:string;effectiveDate:string};
// branchId stores the last scheduled destination; the timeline is authoritative
// for every dated read/write, including dates before the first transfer.
export function employeeBranchOn(e:Pick<Employee,'branchId'>,transfers:BranchTransfer[],date:string){
 const ordered=[...transfers].sort((a,b)=>a.effectiveDate.localeCompare(b.effectiveDate));
 let branch=ordered[0]?.fromBranchId??e.branchId;
 for(const transfer of ordered){if(transfer.effectiveDate>date)break;branch=transfer.toBranchId;}
 return branch;
}
export function calculatePayroll(e:Employee,rates:Rate[],marks:Mark[],leaves:Leave[],month:string,today=businessDate(),includesDate=(date:string)=>true){
 const {start,end,calendarDays}=monthRange(month); const applicable=rates.filter(r=>r.effectiveFrom<=end).sort((a,b)=>a.effectiveFrom.localeCompare(b.effectiveFrom));
 const denominator=BigInt(2*calendarDays),rounded=(n:bigint)=>(n+denominator/2n)/denominator;
 let cumulative=0n,allocated=0n;
 let presentDays=0,halfDays=0,paidLeaveDays=0,unpaidDays=0,units=0; const missingDates:string[]=[];
 const segments=new Map<string,{effectiveFrom:string;rate:string;employmentType:string;payableHalfUnits:number}>();
 for(const date of days(start,end)){
  if(date>today||date<e.joinedOn||(e.leftOn&&date>e.leftOn)) continue;
  const rate=[...applicable].reverse().find(r=>r.effectiveFrom<=date); if(!rate) throw new HttpError(409,'Compensation history missing');
  const mark=marks.find(m=>m.date===date), leave=leaves.find(l=>l.status==='APPROVED'&&l.startDate<=date&&l.endDate>=date); let u=0;
  if(mark&&leave) throw new HttpError(409,'Conflicting attendance and leave');
  if(leave){if(leave.payType==='PAID'&&rate.employmentType==='ON_ROLL')u=2;}
  else if(mark?.status==='PRESENT')u=2;else if(mark?.status==='HALF_DAY')u=1;
  const before=rounded(cumulative);cumulative+=paise(rate.rate)*BigInt(u)*BigInt(rate.employmentType==='OFF_ROLL'?calendarDays:1);
  if(!includesDate(date))continue;
  allocated+=rounded(cumulative)-before;
  if(leave){if(u)paidLeaveDays++;else unpaidDays++;}
  else if(mark?.status==='PRESENT')presentDays++;else if(mark?.status==='HALF_DAY')halfDays++;else if(mark?.status==='ABSENT')unpaidDays++;else missingDates.push(date);
  units+=u;
  const segment=segments.get(rate.effectiveFrom)??{...rate,payableHalfUnits:0};segment.payableHalfUnits+=u;segments.set(rate.effectiveFrom,segment);
 }
 const amount=money(allocated), last=applicable.at(-1);
 return {employeeId:e.id,employeeName:e.name,branchId:e.branchId,employmentType:last?.employmentType??e.employmentType,rate:last?.rate??'0.00',calendarDays,presentDays,halfDays,paidLeaveDays,unpaidDays,missingDates,payableUnits:String(units/2),amount,status:'DRAFT' as 'DRAFT'|'FINAL',rateSegments:[...segments.values()],leftOn:e.leftOn};
}
// Dec 2026 (Owner-requested): aggregate attendance-completeness summary for
// the branch+month payroll preview, shown as a prominent non-blocking banner
// above Finalize (payroll-panel.tsx) so a gap isn't noticed only via each
// employee row's own collapsed "Unmarked dates" detail. Computed from the
// SAME per-employee rows already produced by calculatePayroll — never
// re-derives attendance independently — so it can never drift from the
// per-row missingDates/allocatedDates already used to gate finalization.
// allocatedDates is every calendar day actually attributable to that
// employee at this branch for the month (bounded by joinedOn/leftOn/branch
// transfers and "up to today" for the current month); markedDays/
// totalExpectedDays are counted at (employee x calendar day) granularity
// per the spec, while missingDates is deduped/sorted calendar dates (a date
// missing for several employees is still one date to go fix).
export function attendanceCompleteness(rows:{missingDates:string[];allocatedDates:string[]}[]) {
 const totalExpectedDays=rows.reduce((n,r)=>n+r.allocatedDates.length,0);
 const missingCount=rows.reduce((n,r)=>n+r.missingDates.length,0);
 const missingDates=[...new Set(rows.flatMap(r=>r.missingDates))].sort();
 return {markedDays:totalExpectedDays-missingCount,totalExpectedDays,missingDates};
}
