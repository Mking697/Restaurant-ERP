const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),ts=require('typescript');
require.extensions['.ts']=(mod,file)=>mod._compile(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,file);
const {GUIDE_MODULES}=require('../src/lib/guide-content.ts'),{GUIDE_EXAMPLES}=require('../src/lib/guide-examples.ts');
test('Warehouse and Accounts guidance distinguishes legacy expected vendor claims from received money, and /purchase documents the retired flow, in both languages',()=>{
 for(const language of ['en','hinglish']){
  // Dec 2026 restructure: real vendor buying (and its FAIL/PARTIAL quality ->
  // Vendor Claim nuance) moved from /warehouse to its own /purchasing page.
  const purchasing=GUIDE_MODULES.find(m=>m.route==='/purchasing'),accounts=GUIDE_MODULES.find(m=>m.module==='ACCOUNTS_EXPENSES'),purchase=GUIDE_MODULES.find(m=>m.module==='PURCHASE_ORDER'&&m.route==='/purchase');
  const w=language==='en'?purchasing:purchasing.hinglish,a=language==='en'?accounts:accounts.hinglish,p=language==='en'?purchase:purchase.hinglish;
  assert.match(w.what,/refund|claim/i);
  assert.match(a.what,/VENDOR_REFUNDS/);assert.match(a.what,/read.only|read-only/i);assert.match(a.what,/legacy|historical/i);
  assert.match(p.what,/RETIRED/);assert.match(p.what,/Indent/);
  assert.match(GUIDE_EXAMPLES['/accounts'][language].result,/VENDOR_REFUNDS/);
 }
});
