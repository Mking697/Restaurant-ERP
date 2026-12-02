const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript');
function load(){const file='src/app/warehouse/prepared-batch-panel.tsx';assert.ok(fs.existsSync(file),'prepared lot maintenance UI must exist');const exports={};vm.runInNewContext(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText,{exports,require:()=>new Proxy({},{get:()=>()=>null})});return exports;}
test('Owner prepared reconciliation UI requires exact real lot evidence and scoped product identity',()=>{
 const ui=load(),lots=[{batchNo:'A',qty:'0.101',expiryDate:'2026-12-08'},{batchNo:'B',qty:'0.202',expiryDate:'2026-12-09'}];
 const value=ui.preparedReconcileRequest({warehouseId:'bk'},'source','0.303',lots,'Physical labels and count');
 assert.equal(value.baseKitchenMenuItemId,'source');assert.equal(value.warehouseId,'bk');assert.equal(value.menuItemId,undefined);assert.equal(value.lots.length,2);
 for(const bad of [lots.slice(0,1),[{...lots[0],expiryDate:''},lots[1]],[lots[0],{...lots[1],batchNo:'A'}]])assert.throws(()=>ui.preparedReconcileRequest({branchId:'b'},'dest','0.303',bad,'Evidence'));
 assert.throws(()=>ui.preparedReconcileRequest({branchId:'b'},'dest','0.303',lots,''));
 const branch=ui.preparedReconcileRequest({branchId:'b'},'dest','0.303',lots,'Evidence');assert.equal(branch.menuItemId,'dest');assert.equal(branch.baseKitchenMenuItemId,undefined);
});
