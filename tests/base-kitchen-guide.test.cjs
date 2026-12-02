const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),ts=require('typescript');
require.extensions['.ts']=(m,f)=>m._compile(ts.transpileModule(fs.readFileSync(f,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,f);
const {GUIDE_MODULES}=require('../src/lib/guide-content.ts'),{GUIDE_EXAMPLES}=require('../src/lib/guide-examples.ts');
test('both guide languages direct Semi-FG manufacture to Base Kitchen with dated lots and approved demand, not branch manufacture',()=>{
 for(const language of ['en','hinglish']){
  const example=GUIDE_EXAMPLES['/menu'][language],warehouse=GUIDE_MODULES.find(m=>m.route==='/warehouse');const chapter=language==='en'?warehouse:warehouse.hinglish;
  for(const text of [example.steps.join(' '),[chapter.what,...chapter.how].join(' ')])for(const token of ['Base Kitchen','PREPARED','batch','expiry'])assert.ok(text.includes(token),language+' '+token);
  assert.equal(example.steps.length,4);assert.doesNotMatch(example.steps.join(' '),/In the Semi-FG production & stock panel/);
 }
});
