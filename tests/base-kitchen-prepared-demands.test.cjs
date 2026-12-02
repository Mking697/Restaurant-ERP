const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript');
test('prepared pending demand retains transit authorization and records shortfall without reopening dispatch capacity',()=>{
 const file='src/lib/server/base-kitchen-prepared-demands.ts';assert.ok(fs.existsSync(file),'prepared demand reader must exist');
 const exports={};vm.runInNewContext(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports,require:n=>n==='./production-quantity'?require('../src/lib/server/production-quantity.ts'):new Proxy({},{get:()=>({})})});
 const rows=exports.summarizePreparedDemands([{indentId:'ind',indentLineId:'line',branchId:'b',branchName:'B',menuItemId:'gravy',name:'Gravy',unit:'kg',qty:'10.000'}],[{indentLineId:'line',qtyDispatched:'6.000',qtyReceived:'4.000',status:'RECEIVED'},{indentLineId:'line',qtyDispatched:'4.000',qtyReceived:null,status:'DISPATCHED'}]);
 assert.equal(rows[0].qtyRemaining,'0.000');assert.equal(rows[0].qtyShort,'2.000');assert.equal(rows[0].qtyReceived,'4.000');assert.equal(rows[0].qtyDispatched,'10.000');
});
test('prepared demand reader does not bound parent indents before filtering prepared current work',async()=>{
 const table=name=>new Proxy({_table:name},{get:(t,k)=>k in t?t[k]:{key:k}}), indents=table('indents'),indentLines=table('lines');
 const parents=Array.from({length:200},(_,i)=>({id:'new-raw-'+i}));
 const demand={indentId:'old',indentLineId:'line',branchId:'b',branchName:'B',menuItemId:'gravy',name:'Gravy',unit:'kg',qty:'1.000'};
 const tx={select(){let source;const q={from(t){source=t._table;return q},where(){return q},innerJoin(){return q},orderBy(){return q},limit(){return q},then(a,b){return Promise.resolve(source==='indents'?parents:source==='lines'?[demand]:[]).then(a,b)}};return q}};
 let parentRead=false;const select=tx.select;tx.select=()=>{const q=select();const from=q.from;q.from=t=>{if(t._table==='indents')parentRead=true;return from(t)};return q};
 const exports={};const orm={and:()=>null,eq:()=>null,inArray:()=>null,desc:()=>null,asc:()=>null};
 vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/lib/server/base-kitchen-prepared-demands.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports,require:n=>n==='drizzle-orm'?orm:n==='./permissions'?{assertBaseKitchenAccess:()=>{}}:n==='./production-quantity'?require('../src/lib/server/production-quantity.ts'):n.endsWith('/purchase')?{indents,indentLines}:new Proxy({},{get:(_,k)=>table(k)})});
 await exports.listBaseKitchenPreparedDemands(tx,{});assert.equal(parentRead,false,'older prepared work must not be crowded out by newer RAW-only parents');
});
require.extensions['.ts']=(m,f)=>m._compile(ts.transpileModule(fs.readFileSync(f,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,f);
