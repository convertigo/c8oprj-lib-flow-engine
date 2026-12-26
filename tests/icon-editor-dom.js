// The icon of a page is picked among the Ionicons, drawn: alone, or as the Literal mode of a binding. The icon in place is
// seen first, a word finds the others, and the name alone is written.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require(process.argv[2] || 'jsdom');
const root = path.join(__dirname, '../_flow/types/editors');
const html = ['literal', 'path', 'icon', 'binding'].map(name => fs.readFileSync(path.join(root, name + '.html'), 'utf8')).join('');
const dom = new JSDOM(html, { runScripts: 'dangerously' });
dom.window.scrollTo = () => {};
const { document, Event } = dom.window;
const asked = [];
const names = Array.from({ length: 200 }, (_, index) => 'icon-' + index).concat('star-outline');
dom.window.flowHost = { request(name, payload) {
  asked.push([name, payload.provider]);
  return name === 'icons' ? { ok: true, icons: (payload.provider === 'ionicons' ? names : ['mdi:power']).map(id => ({ id, iconData: 'data:,' })) } : { ok: true, bindingSources: [] };
} };
const mount = (tag, state) => {
  const editor = document.createElement(tag), values = [];
  document.body.append(editor);
  editor.addEventListener('flow-value', event => values.push(event.detail.value));
  editor.setState(state);
  return { editor, values };
};
const ids = view => [...view.querySelectorAll('[data-icon]')].map(button => button.dataset.icon);

const single = mount('flow-icon-editor', { value: 'star-outline', propertyDefinition: { kind: 'binding', type: 'string', literalType: 'icon' } });
let view = single.editor.shadowRoot;
assert.equal(ids(view)[0], 'star-outline', 'the icon in place is seen first');
assert.equal(ids(view).length, 120);
assert.match(view.querySelector('[part=meta]').textContent, /120 icons of 201: type a word/);
const filter = view.querySelector('[part=filter]');
filter.value = 'icon-19'; filter.dispatchEvent(new Event('input', { bubbles: true }));
assert.equal(ids(view).length, 11);
view.querySelector('[data-icon="icon-190"] img').click();
assert.deepEqual(single.values, ['icon-190']);
assert.deepEqual(asked, [['icons', 'ionicons']], 'the icons of the blocks are not asked');

const bound = mount('flow-binding-editor', { value: 'star-outline', propertyDefinition: { kind: 'binding', type: 'string', literalType: 'icon' } });
const picker = bound.editor.shadowRoot.querySelector('flow-icon-editor');
assert.ok(picker, 'the Literal mode of a binding shows the icons');
picker.shadowRoot.querySelector('[data-icon="icon-3"]').click();
assert.deepEqual(JSON.parse(bound.values.at(-1)), { mode: 'literal', value: 'icon-3' });

const empty = mount('flow-binding-editor', { value: '', propertyDefinition: { kind: 'binding', type: 'string', literalType: 'icon' } });
assert.ok(empty.editor.shadowRoot.querySelector('flow-icon-editor'), 'an icon not chosen yet opens on the icons');
assert.deepEqual([empty.values, empty.editor.value], [[], ''], 'nothing is written until one is picked');

const block = mount('flow-icon-editor', { value: 'mdi:power', propertyDefinition: { kind: 'icon', type: 'string' } });
assert.deepEqual(ids(block.editor.shadowRoot), ['mdi:power']);
console.log('icon-editor-dom: OK');
