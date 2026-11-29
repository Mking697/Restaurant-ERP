const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const React = require('react');

// Execute the actual page handlers with a deterministic hook state boundary.
// This is component behavior evidence, not a browser/visual acceptance claim.
//
// Nov 2026: a branch can no longer buy raw material from a vendor at all —
// the "New Purchase" dialog is now always General Purchase (see
// src/app/purchase/page-content.tsx's poForm.isGeneral comment). The old
// raw-material/approved-indent lookup sub-form (checkbox, "Full indent ID",
// "Approved indent" fields) was removed from this dialog; raw-material
// Indents are now fulfilled via Central Warehouse stock-transfer instead
// (server-side coverage: tests/purchase.integration.cjs,
// src/lib/server/purchase.ts's assertIndentLineFulfillable /
// maybeCloseFulfilledIndent). This file was rewritten to match — it no
// longer tests the retired sub-form.
async function pageHarness(options = {}) {
  const state = [], effects = [], posts = [];
  let cursor = 0, first = true, user = { id: 'owner', ready: true, authenticated: true, role: 'SUPER_ADMIN', branchId: null, moduleAccess: [] };
  const fakeReact = { ...React,
    useState(initial) { const i = cursor++; if (!(i in state)) state[i] = typeof initial === 'function' ? initial() : initial; return [state[i], value => { state[i] = typeof value === 'function' ? value(state[i]) : value; }]; },
    useRef(initial) { const [ref] = fakeReact.useState(() => ({ current: initial })); return ref; },
    useCallback: fn => fn,
    useEffect: fn => { if (first) effects.push(fn); },
  };
  const dependencies = {
    '@/components/vendor-returns-panel': { VendorReturnsPanel: 'VendorReturnsPanel' },
    '@/components/vendor-approval-panel': { VendorApprovalPanel: 'VendorApprovalPanel' },
    '@/components/general-purchase-approvals-panel': { GeneralPurchaseApprovalsPanel: 'GeneralPurchaseApprovalsPanel' },
    '@/components/vendor-return-dispatch-panel': { VendorReturnDispatchPanel: 'VendorReturnDispatchPanel' },
    react: fakeReact,
    'react/jsx-runtime': require('react/jsx-runtime'),
    '@/lib/ui-copy': { useUiCopy: () => en => en },
    '@/lib/current-branch': { useBranches: () => ({ branches: [{ id: 'a', code: 'A', name: 'Branch A' }, { id: 'b', code: 'B', name: 'Branch B' }] }), useSelectedBranchId: () => 'a' },
    '@/lib/current-user': { useCurrentUser: () => user, RequestJsonError: Error, requestJson: async (url, init) => {
      if (options.request) { const value = await options.request(url, init); if (value !== undefined) return value; }
      if (init?.method === 'POST') { posts.push(JSON.parse(init.body)); return { purchaseOrder: { poNumber: 'PO-QA' } }; }
      if (url.includes('approved-indents')) return { indents: [] };
      if (url === '/api/raw-materials') return { rawMaterials: [] };
      if (url === '/api/purchase/vendors?scope=STORE') return { vendors: [{ id: 'v', name: 'Vendor' }] };
      if (url === '/api/purchase/orders') return { purchaseOrders: [] };
      if (url === '/api/purchase/grns') return { grns: [] };
      return { indents: [] };
    } },
    '@/components/toast': { useToast: () => ({ notify: () => {}, notifyError: () => {}, ToastHost: 'ToastHost' }) },
    '@/components/confirm-dialog': { useConfirm: () => ({ confirm: async () => true, ConfirmHost: 'ConfirmHost' }) },
    '@/components/step-indicator': { StepIndicator: 'StepIndicator' },
    '@/lib/utils': { formatInr: String },
    'lucide-react': Object.fromEntries(['Plus', 'Check', 'X', 'Upload', 'PackageCheck', 'FlaskConical', 'Trash2'].map(k => [k, k])),
  };
  for (const [path, names] of Object.entries({
    '@/components/app-shell': ['AppShell'], '@/components/page-header': ['PageHeader'], '@/components/pending-work-widget': ['PendingWorkWidget'], '@/components/ui/button': ['Button'],
    '@/components/ui/card': ['Card', 'CardContent'], '@/components/ui/table': ['Table', 'TableBody', 'TableCell', 'TableHead', 'TableHeader', 'TableRow'],
    '@/components/ui/badge': ['Badge'], '@/components/ui/tabs': ['Tabs', 'TabsContent', 'TabsList', 'TabsTrigger'],
    '@/components/ui/dialog': ['Dialog', 'DialogContent', 'DialogDescription', 'DialogFooter', 'DialogHeader', 'DialogTitle', 'DialogTrigger'],
  })) dependencies[path] = Object.fromEntries(names.map(k => [k, k]));
  const module = { exports: {} };
  const output = ts.transpileModule(fs.readFileSync('src/app/purchase/page-content.tsx', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText;
  vm.runInNewContext(output, { module, exports: module.exports, URLSearchParams, require: name => { assert.ok(name in dependencies, name); return dependencies[name]; } });
  const render = () => { cursor = 0; const tree = module.exports.default(); first = false; return tree; };
  render(); effects.forEach(fn => fn()); await new Promise(resolve => setImmediate(resolve));
  const nodes = (node, predicate) => {
    if (Array.isArray(node)) return node.flatMap(n => nodes(n, predicate));
    if (!node || typeof node !== 'object') return [];
    return [...(predicate(node) ? [node] : []), ...nodes(node.props?.children, predicate)];
  };
  const field = label => {
    const found = nodes(render(), n => n.props?.label === label)[0];
    assert.ok(found, `Missing field: ${label}`);
    return found.props.children;
  };
  const change = (label, value) => field(label).props.onChange({ target: { value } });
  const submit = () => nodes(render(), n => n.type === 'Button' && String(n.props.children).includes('Create (Step 1: Buy)'))[0];
  const button = label => { const node = nodes(render(), n => n.type === 'Button' && String(n.props.children).trim() === label)[0]; assert.ok(node, 'Missing button: '+label); return node; };
  const dialog = () => nodes(render(), n => n.type === 'Dialog')[0];
  return { field, change, submit, posts, nodes, render, button, dialog, setUser: value => { user = { ...user, ...value }; } };
}

test('New Purchase dialog no longer offers a raw-material/indent toggle or lookup — general purchase only', async () => {
  const h = await pageHarness();
  h.dialog().props.onOpenChange(true);
  const tree = h.render();
  assert.equal(h.nodes(tree, n => n.type === 'input' && n.props.type === 'checkbox').length, 0);
  assert.equal(h.nodes(tree, n => n.props?.label === 'Full indent ID').length, 0);
  assert.equal(h.nodes(tree, n => n.props?.label === 'Approved indent').length, 0);
  assert.ok(h.nodes(tree, n => n.props?.label === 'Item description')[0], 'General purchase fields should render by default');
});

test('general purchase submits isGeneralPurchase true with no indentId and no raw-material lines', async () => {
  const h = await pageHarness();
  h.change('Branch', 'a'); h.change('Vendor', 'v'); h.change('Item description', 'Chair repair'); h.change('Amount (TSh)', '500');
  assert.equal(!!h.submit().props.disabled, false);
  await h.submit().props.onClick();
  assert.deepEqual(h.posts, [{ branchId: 'a', vendorId: 'v', isGeneralPurchase: true, lines: [{ itemDescription: 'Chair repair', qty: '1', rate: '500' }] }]);
});

test('general purchase submit stays disabled until branch, vendor, description and amount are all set', async () => {
  const h = await pageHarness();
  assert.equal(!!h.submit().props.disabled, true);
  h.change('Branch', 'a');
  assert.equal(!!h.submit().props.disabled, true);
  h.change('Vendor', 'v');
  assert.equal(!!h.submit().props.disabled, true);
  h.change('Item description', 'Chair repair');
  assert.equal(!!h.submit().props.disabled, true);
  h.change('Amount (TSh)', '500');
  assert.equal(!!h.submit().props.disabled, false);
});

test('purchase dialog translations describe persisted approval-bound purchases in both languages', () => {
  const module = { exports: {} };
  let language = 'en';
  const output = ts.transpileModule(fs.readFileSync('src/lib/ui-copy.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  vm.runInNewContext(output, { module, exports: module.exports, require: name => {
    assert.equal(name, '@/lib/i18n');
    return { useTranslation: () => ({ t: (en, hinglish) => language === 'en' ? en : hinglish ?? en }) };
  } });
  for (language of ['en', 'hinglish']) {
    const text = module.exports.useUiCopy()('Store-related material ya general (non-store) item — dono same 3-step flow follow karte hain.');
    assert.doesNotMatch(text, /demo|No purchase is saved|save nahi hoti/i);
    assert.match(text, /approved indent/i);
  }
});
