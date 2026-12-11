import { check, date, index, jsonb, numeric, pgEnum, pgTable, text, timestamp, uniqueIndex } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { branches } from './platform';
import { users } from './auth';
export const employmentTypeEnum=pgEnum('employment_type',['ON_ROLL','OFF_ROLL']);
export const attendanceStatusEnum=pgEnum('attendance_status',['PRESENT','HALF_DAY','ABSENT']);
export const leaveStatusEnum=pgEnum('leave_status',['PENDING','APPROVED','REJECTED']);
export const leavePayTypeEnum=pgEnum('leave_pay_type',['PAID','UNPAID']);
export const employees=pgTable('employees',{
 id:text('id').primaryKey(),branchId:text('branch_id').notNull().references(()=>branches.id),userId:text('user_id').references(()=>users.id),name:text('name').notNull(),employmentType:employmentTypeEnum('employment_type').notNull(),joinedOn:date('joined_on').notNull(),leftOn:date('left_on'),createdById:text('created_by_id').notNull().references(()=>users.id),createdAt:timestamp('created_at',{withTimezone:true}).notNull().defaultNow(),
},t=>[uniqueIndex('employees_user_unique').on(t.userId),index('employees_branch_idx').on(t.branchId),check('employees_dates',sql`${t.leftOn} is null or ${t.leftOn} >= ${t.joinedOn}`)]);
export const employeeCompensation=pgTable('employee_compensation',{
 id:text('id').primaryKey(),branchId:text('branch_id').notNull().references(()=>branches.id),employeeId:text('employee_id').notNull().references(()=>employees.id),effectiveFrom:date('effective_from').notNull(),employmentType:employmentTypeEnum('employment_type').notNull(),rate:numeric('rate',{precision:14,scale:2}).notNull(),createdById:text('created_by_id').notNull().references(()=>users.id),createdAt:timestamp('created_at',{withTimezone:true}).notNull().defaultNow(),
},t=>[uniqueIndex('employee_compensation_effective_unique').on(t.employeeId,t.effectiveFrom),check('compensation_rate_positive',sql`${t.rate}>0`)]);
export const workforceAttendance=pgTable('workforce_attendance',{
 id:text('id').primaryKey(),branchId:text('branch_id').notNull().references(()=>branches.id),employeeId:text('employee_id').notNull().references(()=>employees.id),date:date('date').notNull(),status:attendanceStatusEnum('status').notNull(),note:text('note').notNull().default(''),markedById:text('marked_by_id').notNull().references(()=>users.id),updatedAt:timestamp('updated_at',{withTimezone:true}).notNull().defaultNow(),
},t=>[uniqueIndex('attendance_employee_day_unique').on(t.employeeId,t.date),index('attendance_branch_date_idx').on(t.branchId,t.date)]);
export const workforceLeaves=pgTable('workforce_leaves',{
 id:text('id').primaryKey(),branchId:text('branch_id').notNull().references(()=>branches.id),employeeId:text('employee_id').notNull().references(()=>employees.id),startDate:date('start_date').notNull(),endDate:date('end_date').notNull(),reason:text('reason').notNull(),status:leaveStatusEnum('status').notNull().default('PENDING'),payType:leavePayTypeEnum('pay_type'),reviewNote:text('review_note').notNull().default(''),requestedById:text('requested_by_id').notNull().references(()=>users.id),reviewedById:text('reviewed_by_id').references(()=>users.id),createdAt:timestamp('created_at',{withTimezone:true}).notNull().defaultNow(),reviewedAt:timestamp('reviewed_at',{withTimezone:true}),
},t=>[index('leaves_branch_idx').on(t.branchId),check('leave_dates',sql`${t.endDate} >= ${t.startDate}`),check('leave_approval_pay',sql`(${t.status}='APPROVED' and ${t.payType} is not null) or (${t.status}<>'APPROVED' and ${t.payType} is null)`)]);
// Dec 2026 (Owner-requested, real-use audit): branch-transfer continuity.
// A SAME employee record can move to a new branch mid-month; this table is
// the append-only audit history of every such move (never mutated/deleted).
// employees.branchId is the latest scheduled destination, NOT a dated
// allocation. Every dated reader/writer resolves the full timeline. Original
// attendance/compensation/payroll rows keep their own branch IDs unchanged.
export const employeeBranchTransfers=pgTable('employee_branch_transfers',{
 id:text('id').primaryKey(),employeeId:text('employee_id').notNull().references(()=>employees.id),
 fromBranchId:text('from_branch_id').notNull().references(()=>branches.id),toBranchId:text('to_branch_id').notNull().references(()=>branches.id),
 effectiveDate:date('effective_date').notNull(),actorId:text('actor_id').notNull().references(()=>users.id),createdAt:timestamp('created_at',{withTimezone:true}).notNull().defaultNow(),
},t=>[index('employee_branch_transfers_employee_idx').on(t.employeeId),index('employee_branch_transfers_effective_idx').on(t.fromBranchId,t.toBranchId,t.effectiveDate)]);
export const payrollRuns=pgTable('payroll_runs',{
 id:text('id').primaryKey(),branchId:text('branch_id').notNull().references(()=>branches.id),month:text('month').notNull(),finalizedById:text('finalized_by_id').notNull().references(()=>users.id),finalizedAt:timestamp('finalized_at',{withTimezone:true}).notNull().defaultNow(),
 // Dec 2026 (Owner-requested): finalize was previously a permanent one-way
 // door — no way to correct a wrong attendance/rate after the month closed.
 // reversedAt/reversedById mirror the branchExpenses void convention (keep
 // the original finalized record for audit, never delete/mutate it in place
 // — see assertReturnNotSettled/voidExpenseChanges for the same shape).
 // Owner-only (assertOwner); reversing reopens the month for attendance/rate
 // correction (openInterval/payroll() both ignore a reversed run) and posts
 // an exact reversing ledger entry (postPayrollReversalJournal) so the
 // Balance Sheet never keeps a phantom salary expense for a voided run.
 reversedAt:timestamp('reversed_at',{withTimezone:true}),reversedById:text('reversed_by_id').references(()=>users.id),
},t=>[uniqueIndex('payroll_branch_month_unique').on(t.branchId,t.month).where(sql`${t.reversedAt} is null`)]);
// FINAL snapshots are immutable; financial readers must join the active run
// (reversedAt IS NULL), never sum the retained reversed evidence.
export const payrollSnapshots=pgTable('payroll_snapshots',{
 id:text('id').primaryKey(),runId:text('run_id').notNull().references(()=>payrollRuns.id),branchId:text('branch_id').notNull().references(()=>branches.id),employeeId:text('employee_id').notNull().references(()=>employees.id),month:text('month').notNull(),amount:numeric('amount',{precision:16,scale:2}).notNull(),snapshot:jsonb('snapshot').notNull().$type<Record<string,unknown>>(),
// One active run per branch/month; historical reversed runs and their
// snapshots remain immutable. A correction gets a NEW run and journal key.
},t=>[uniqueIndex('payroll_employee_run_unique').on(t.employeeId,t.runId),index('payroll_snapshot_branch_month_idx').on(t.branchId,t.month),check('payroll_amount_nonnegative',sql`${t.amount}>=0`)]);
