const ts=require('typescript'),fs=require('node:fs'),test=require('node:test'),assert=require('node:assert/strict');
require.extensions['.ts']=(m,f)=>m._compile(ts.transpileModule(fs.readFileSync(f,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,f);
const w=require('../src/lib/server/workforce-calculation.ts');
test('effective-dated branch history handles past, future, multiple and returning transfers',()=>{
 const e={branchId:'A'}, transfers=[{fromBranchId:'A',toBranchId:'B',effectiveDate:'2025-03-10'},{fromBranchId:'B',toBranchId:'A',effectiveDate:'2025-04-15'}];
 assert.equal(w.employeeBranchOn(e,transfers,'2025-02-01'),'A');assert.equal(w.employeeBranchOn(e,transfers,'2025-03-10'),'B');assert.equal(w.employeeBranchOn(e,transfers,'2025-04-15'),'A');
});
test('split payroll allocates each day once and retains exact monthly rounding',()=>{
 const e={id:'e',branchId:'B',name:'X',employmentType:'ON_ROLL',joinedOn:'2025-01-01',leftOn:null};const rates=[{effectiveFrom:e.joinedOn,rate:'100.01',employmentType:'ON_ROLL'}];const marks=w.days('2025-01-01','2025-01-31').map(date=>({date,status:'PRESENT'}));
 const a=w.calculatePayroll({...e,branchId:'A'},rates,marks,[],'2025-01','2026-01-01',date=>date<'2025-01-16');const b=w.calculatePayroll(e,rates,marks,[],'2025-01','2026-01-01',date=>date>='2025-01-16');
 assert.equal(a.presentDays,15);assert.equal(b.presentDays,16);assert.equal(a.amount,'48.39');assert.equal(b.amount,'51.62');});
const Module=require('node:module'),path=require('node:path'),originalLoad=Module._load;
Module._load=function(name,parent,isMain){if(name==='@/db/client')return {db:{}};if(name.startsWith('@/'))return originalLoad.call(this,path.join(__dirname,'../src',name.slice(2)),parent,isMain);return originalLoad.call(this,name,parent,isMain);};
test('bank reconciliation uses next EAT midnight cutoff and accepts an overdraft statement',async()=>{
 const a=require('../src/lib/server/accounts-ledger.ts'),{PgDialect}=require('drizzle-orm/pg-core');
 const parsed=a.parseBankReconciliationInput({branchId:'A',statementDate:'2025-01-31',enteredBalanceTsh:'-10.25'});assert.equal(parsed.enteredBalanceTsh,'-10.25');
 const filters=[];const queue=[[{id:'bank',code:'1020'}],[{balance:'15.00'}]];const tx={select:()=>({from:()=>({where:condition=>{filters.push(new PgDialect().sqlToQuery(condition));return Promise.resolve(queue.shift());}})})};
 assert.equal(await a.computeBankBalanceAsOf(tx,'A','2025-01-31'),'15.00');
 assert.ok(filters.some(f=>f.params.some(v=>v==='2025-01-31T21:00:00.000Z'||(v instanceof Date&&v.toISOString()==='2025-01-31T21:00:00.000Z'))));
 assert.ok(filters.some(f=>f.params.includes('A')));
});
