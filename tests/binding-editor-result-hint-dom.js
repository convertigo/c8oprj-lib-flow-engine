const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require(process.argv[2] || 'jsdom');
const root = path.join(__dirname, '../_flow/types/editors');
const html = ['literal', 'path', 'binding'].map(name =>
  fs.readFileSync(path.join(root, name + '.html'), 'utf8')).join('');
const dom = new JSDOM(html, { runScripts: 'dangerously' });
const { document } = dom.window;
dom.window.scrollTo = () => {};
dom.window.HTMLElement.prototype.scrollIntoView = function () {};
const editor = document.createElement('flow-binding-editor');
document.body.append(editor);
editor.flowHost = { request: () => ({}), requestAsync: () => {} };

// The State a call writes to, when the Flow it calls never ran in the Studio: the engine lists no path, or those its
// code tells, and says how the real ones get known (pathsHint). The picker showed "No known path yet." and nothing to
// do about it. Three states: no path known, paths read from the code, paths learned from a run.
const replySource = { category: 'local', name: 'reply', scopeId: 'home' };
const why = 'No result schema is known for the Flow ListOrders yet: run it once in the Execution tab, then open this picker again.';
const hint = () => editor.shadowRoot.querySelector('[data-source-hint]').textContent;
const pathEditor = () => editor.shadowRoot.querySelector('flow-path-editor').shadowRoot;
const pathButtons = () => [...pathEditor().querySelectorAll('button[data-path]')].map(button => button.getAttribute('data-path'));
const empty = () => { const node = pathEditor().querySelector('.empty'); return node ? node.textContent : ''; };
// The sentence above the listed paths, and what follows it in the list.
const above = () => { const node = pathEditor().querySelector('[data-paths-hint]'); return node ? node.textContent : ''; };

editor.setState({ virtualPath: 'frontends.svelte.page.table', property: 'source',
  value: { mode: 'source', source: replySource, path: [] },
  bindingSources: [{ category: 'local', id: 'reply', label: 'page.reply', source: replySource, schema: { type: 'object' }, paths: [], pathsHint: why }] });
assert.match(hint(), /No result schema is known for the Flow ListOrders yet: run it once in the Execution tab/);
assert.match(hint(), /type the property path, or keep its root value/, 'a path can still be typed');
assert.deepEqual(pathButtons(), []);
assert.equal(empty(), why, 'the list of paths says why it is empty and what to do');
assert.equal(above(), '');

// A list of values that are only proposed leaves the field to type another one, and follows what is typed there.
editor.setState({ virtualPath: 'frontends.svelte.page.avatar', property: 'customSize', value: { mode: 'literal', value: '37px' },
  propertyDefinition: { kind: 'binding', type: 'string', enum: ['2rem', '3rem'], freeText: true } });
const proposed = editor.shadowRoot.querySelector('[data-literal-choice]'), typed = editor.shadowRoot.querySelector('[data-child="literal"]');
assert.equal(proposed.classList.contains('hidden') || typed.classList.contains('hidden'), false, 'the list and the field are both there');
assert.equal(proposed.selectedOptions[0].textContent, 'Another value');
typed.dispatchEvent(new dom.window.CustomEvent('flow-value', { bubbles: true, composed: true, detail: { value: '3rem', textLiteral: true } }));
assert.equal(proposed.selectedOptions[0].textContent, '3rem');
proposed.value = '0';
proposed.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
assert.equal(JSON.parse(JSON.stringify(editor._binding)).value, '2rem');
editor.setState({ virtualPath: 'frontends.svelte.page.badge', property: 'tone', value: { mode: 'literal', value: 'old' },
  propertyDefinition: { kind: 'binding', type: 'string', enum: ['info', 'danger'] } });
assert.equal(typed.classList.contains('hidden'), true, 'a closed list takes no other value');
assert.equal(proposed.selectedOptions[0].textContent, 'Legacy value: old');

// The result of a Flow read from its code only: its paths are listed, under the sentence that says they are a reading
// of the code and what gives the real ones. A human must not take "orders: integer" for the truth.
const fromCode = 'The result of the Flow ListOrders is read from its code only: run it once in the Execution tab to get its real paths.';
editor.setState({ virtualPath: 'frontends.svelte.page.table1', property: 'source',
  value: { mode: 'source', source: replySource, path: [] },
  bindingSources: [{ category: 'local', id: 'reply', label: 'page.reply', source: replySource, schema: { type: 'object' },
    paths: [{ path: 'orders', type: 'integer' }, { path: 'total', type: 'integer' }], pathsOrigin: 'code', pathsHint: fromCode }] });
assert.equal(above(), fromCode, 'the paths read from the code say so');
assert.deepEqual(pathButtons(), ['orders', 'total'], 'the paths read from the code stay listed');
assert.ok(pathEditor().querySelector('[data-paths-hint]').compareDocumentPosition(pathEditor().querySelector('button[data-path]'))
  & dom.window.Node.DOCUMENT_POSITION_FOLLOWING, 'the sentence is above the paths');
assert.equal(empty(), '');
assert.match(hint(), /Choose a property from this source/);

// A single property was listed under a title of the same name: a click on the title chose nothing. The field left empty
// keeps the whole value, and says it.
assert.equal(pathEditor().querySelector('.group'), null, 'the properties of a value have no title');
assert.equal(pathEditor().querySelector('input').placeholder, 'The whole value');
assert.equal(pathEditor().querySelector('.hint:not([data-paths-hint])').textContent, '', 'one sentence helps, under the list');

// Once the Flow ran, the engine lists the paths and gives no hint: the usual sentence is back.
editor.setState({ virtualPath: 'frontends.svelte.page.table2', property: 'source',
  value: { mode: 'source', source: replySource, path: [] },
  bindingSources: [{ category: 'local', id: 'reply', label: 'page.reply', source: replySource, schema: { type: 'object' },
    paths: [{ path: 'orders', type: 'array' }, { path: 'orders[0].amount', type: 'number' }], pathsOrigin: 'learned' }] });
assert.match(hint(), /Choose a property from this source/);
assert.deepEqual(pathButtons(), ['orders', 'orders[0].amount']);
assert.equal(empty(), '');
assert.equal(above(), '', 'a learned result says nothing above its paths');

// A source without schema and without hint keeps its sentence.
editor.setState({ virtualPath: 'frontends.svelte.page.table3', property: 'source',
  value: { mode: 'source', source: replySource, path: [] },
  bindingSources: [{ category: 'local', id: 'reply', label: 'page.reply', source: replySource, schema: { type: 'object' }, paths: [] }] });
assert.match(hint(), /^No schema is known for this value/);
assert.equal(empty(), 'No known path yet.');

// The path editor alone (another host) keeps its own words without the reason.
const alone = document.createElement('flow-path-editor');
document.body.append(alone);
alone.setState({ value: '', context: { scopes: { source: { paths: [] } } } });
assert.equal(alone.shadowRoot.querySelector('.empty').textContent, 'No known path yet.');
assert.equal(alone.shadowRoot.querySelector('[data-paths-hint]'), null);

console.log('binding-editor-result-hint-dom OK');
