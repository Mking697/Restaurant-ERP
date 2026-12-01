const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
require.extensions['.ts'] = (mod, filename) => mod._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, filename);
const { GUIDE_MODULES } = require('../src/lib/guide-content.ts');
const { GUIDE_EXAMPLES } = require('../src/lib/guide-examples.ts');

const htmlPath = path.join(__dirname, '../docs/restaurant-erp-archify.html');
let html = fs.readFileSync(htmlPath, 'utf8');

const modulesLine = 'const MODULES = ' + JSON.stringify(GUIDE_MODULES) + ';';
const examplesLine = 'const EXAMPLES = ' + JSON.stringify(GUIDE_EXAMPLES) + ';';

const lines = html.split('\n');
let modFound = false, exFound = false;
for (let i = 0; i < lines.length; i++) {
  if (lines[i].startsWith('const MODULES = ')) { lines[i] = modulesLine; modFound = true; }
  if (lines[i].startsWith('const EXAMPLES = ')) { lines[i] = examplesLine; exFound = true; }
}
if (!modFound || !exFound) { console.error('Could not find MODULES/EXAMPLES lines'); process.exit(1); }
html = lines.join('\n');
fs.writeFileSync(htmlPath, html);
console.log('Updated archify HTML. modFound=' + modFound + ' exFound=' + exFound);
