// An object of a step (the values of a record, the headers of a request) is edited field by field: the known fields are
// offered with their help, a source or a text goes in a value, and what is written is the object as its author writes it.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require(process.argv[2] || 'jsdom');
const flow = path.join(__dirname, '../_flow');
const read = file => fs.readFileSync(path.join(flow, file), 'utf8');

// --- the text -------------------------------------------------------------------------------------------------
const templates = (0, eval)(read('modules/template-syntax.js'));
const fields = (0, eval)('(' + read('modules/object-fields.js') + ')')(templates);
const written = ['{}', '{ limit: 200, orderBy: "id", search: input.status }', '{ id }', '{ "a-b": 1, c: [1, 2], d: { e: "x, y" } }',
  '{ a: "http://example.org" }', '{ a: b ? "}" : `x ${ { a: 1 }.a } }` }', "{ a: 4 / 2, b: 'it\\'s, }' }",
  '{\n  note: local.note,\n  filter: {\n    and: [local.somethingVeryLong, local.somethingEvenLonger]\n  }\n}'];
for (const text of written) assert.equal(fields.write(fields.read(text)), text, 'written back as it was: ' + text);
for (const text of ['local.row', '{ a: 1, // one\n b: 2 }', '{ a: [1 /* one */] }', '{ ...row }', '{ [name]: 1 }', '{ a: 1, a: 2 }', '{ a: }',
  '{" k ":2,"limit":1}', '{ " k ": 2, limit: 1 }', '{ "": 1 }', '{"k":1,"k":2,"limit":1}', '{"b":1,"2":1,"1":1}', '{"a":12345678901234567890}', '{"a":1.0}',
  '{ a() { return 1 } }', '{ a: 1 } + 1', '[1]', '"text"', '{"a":"\\\\${x"}', '{ a: "', '{ a: 1']) {
  assert.equal(fields.read(text), null, 'left as a text: ' + text);
}
assert.deepEqual(fields.read(''), []);
assert.deepEqual(fields.read('{"limit":200,"q":"${input.q}","m":"a ${b}","n":{"x":"${y}"},"l":[1,"z"]}').map(field => field.name + '=' + field.text),
  ['limit=200', 'q=input.q', 'm=`a ${b}`', 'n={ x: y }', 'l=[1, "z"]'], 'the stored form reads as the source');

// --- the editor, in its page ------------------------------------------------------------------------------------
const messages = [];
const dom = new JSDOM('<div id="app"></div><script>'
  + [['FlowTemplateSyntax', 'template-syntax'], ['FlowDestinationContract', 'destination-contract'], ['FlowPropertyValueCodec', 'property-value-codec']]
    .map(([name, file]) => `window.${name} = ${read(`modules/${file}.js`)};`).join('\n')
  + `window.FlowObjectFields = (${read('modules/object-fields.js')})(window.FlowTemplateSyntax);`
  + 'window.FlowPropertyValueTypes = { expression: { editor: { valueEncoding: "text" } }, template: { editor: { valueEncoding: "text" } }, value: { type: "unknown", editor: { valueEncoding: "typed", expressions: true } } };</script>'
  + ['literal', 'expression', 'template', 'value', 'fields'].map(name => read(`types/editors/${name}.html`)).join('')
  + `<script>${read('resources/property-editor.js')}</script>`, {
  runScripts: 'dangerously', beforeParse(window) {
    window.HTMLElement.prototype.scrollIntoView = function () {};
    window.flowEditor = {
      receive(message) { messages.push(JSON.parse(message)); },
      request() {
        return JSON.stringify({ ok: true, context: { scopes: { input: { paths: [{ path: 'input.status', type: 'string' }] },
          local: { paths: ['local.row'] } } } });
      }
    };
  }
});
const { document, Event } = dom.window;
const known = { limit: { label: 'Limit', type: 'integer', description: 'Rows of a page.' }, orderBy: { label: 'Sort by', type: 'string', enum: ['id', 'label'] },
  includeTotal: { label: 'Total', type: 'boolean' } };
function open(value, definition) {
  messages.length = 0;
  dom.window.receiveFromJava({ mode: 'property', embedded: true, virtualPath: 'nodes[0]', property: 'options', value, definition: { props: {} },
    propertyDefinition: Object.assign({ kind: 'expression', type: 'object', editorClass: 'flow-expression-editor' }, definition) });
  return document.querySelector('[data-key]');
}
const last = () => messages[messages.length - 1];
const all = (editor, selector) => [...editor.shadowRoot.querySelectorAll(selector)];
const one = (editor, selector) => { const found = editor.shadowRoot.querySelector(selector); assert.ok(found, 'expected ' + selector); return found; };
const value = (editor, index) => one(editor, `[data-row="${index}"] [data-value]`);
function type(input, text) { input.value = text; input.dispatchEvent(new Event('input', { bubbles: true })); }
function choose(input, text) { input.value = text; input.dispatchEvent(new Event('change', { bubbles: true })); }
const added = (editor, label) => all(editor, '[data-add]').filter(button => button.textContent === label)[0];

let editor = open('{ limit: 200, search: input.status }', { properties: known });
assert.equal(editor.tagName, 'FLOW-FIELDS-EDITOR');
assert.deepEqual(messages, [], 'opening it changes nothing');
assert.deepEqual(all(editor, '[data-value]').map(input => input.value), ['200', 'input.status']);
assert.deepEqual(all(editor, '[data-add]').map(button => button.textContent), ['Sort by', 'Total', 'Another field'], 'the fields not written yet are offered');
value(editor, 0).dispatchEvent(new Event('focusin', { bubbles: true }));
assert.equal(one(editor, '[part=hint]').textContent, 'Rows of a page.', 'the help of the field edited is told');
type(value(editor, 0), '50');
assert.deepEqual([last().value, last().valid], ['{ limit: 50, search: input.status }', true]);
type(value(editor, 0), '200');
assert.equal(last().value, '{ limit: 200, search: input.status }', 'back to what it was');

added(editor, 'Sort by').click();
assert.equal(last().value, '{ limit: 200, search: input.status }', 'a field without a value is left out');
assert.equal(value(editor, 2).tagName, 'SELECT', 'a field with a known list of values is chosen');
assert.deepEqual([...value(editor, 2).options].map(option => option.textContent), ['', 'id', 'label', 'Another expression…']);
choose(value(editor, 2), '"label"');
assert.equal(last().value, '{ limit: 200, search: input.status, orderBy: "label" }');
choose(value(editor, 2), '?');
assert.equal(value(editor, 2).tagName, 'TEXTAREA', 'or written as any expression');

type(value(editor, 1), 'open orders');
assert.deepEqual([last().valid, last().error], [false, 'This value is not an expression.']);
one(editor, '[data-row="1"] [data-quote]').click();
assert.deepEqual([value(editor, 1).value, last().valid], ['"open orders"', true], 'a text typed without its quotes gets them');
type(value(editor, 1), 'open');
assert.match(one(editor, '[data-row="1"] .status').textContent, /open is no source known here/);
value(editor, 1).dispatchEvent(new Event('focusin', { bubbles: true }));
all(editor, '[data-path]').filter(button => button.dataset.path === 'local.row')[0].click();
assert.equal(value(editor, 1).value, 'local.row', 'a source replaces the one that was there');
one(editor, '[data-row="0"] [data-remove]').click();
assert.equal(last().value, '{ search: local.row, orderBy: "label" }');

// A field of its own, whose name is typed
editor = open('', { kind: 'template', editorClass: 'flow-template-editor' });
assert.equal(editor.tagName, 'FLOW-FIELDS-EDITOR', 'headers still to write are fields');
added(editor, 'Another field').click();
type(value(editor, 0), 'input.status');
assert.deepEqual([last().valid, last().error], [false, 'Give this field a name.']);
type(one(editor, '[data-name]'), 'X-Status');
assert.deepEqual([last().value, last().valid], ['{ "X-Status": input.status }', true]);
added(editor, 'Another field').click();
type(one(editor, '[data-row="1"] [data-name]'), 'X-Status');
assert.equal(last().error, 'X-Status is already there.');

// The stored form of a value: the engine reads the text of its author
editor = open('{"status":"${input.status}"}', { kind: 'value', editorClass: 'flow-value-editor' });
assert.equal(value(editor, 0).value, 'input.status');
type(value(editor, 0), 'local.row');
assert.deepEqual([last().value, last().valid], ['{ status: local.row }', true]);

// The whole text, and back
one(editor, '[data-mode=text]').click();
const whole = one(editor, 'flow-value-editor');
assert.equal(whole.value, '{ status: local.row }');
whole._value = '{ ...local.row }';
whole.emit();
assert.equal(last().value, '{ ...local.row }');
one(editor, '[data-mode=fields]').click();
assert.match(one(editor, '[part=text]').textContent, /stays edited as a text/);
assert.equal(one(editor, 'flow-value-editor').value, '{ ...local.row }');

// An object of a page that reads its sources is kept as an expression: its fields are shown, not this envelope
for (const kind of ['object', 'fields']) {
  const page = open(JSON.stringify({ mode: 'expression', expression: '{item:route.params.id}' }), { kind, editorClass: 'flow-fields-editor' });
  assert.deepEqual(all(page, '[data-row]').map(row => [row.querySelector('[data-name]').value, row.querySelector('[data-value]').value]), [['item', 'route.params.id']]);
}
// The object of a step shows its expressions as its source does
for (const kind of ['object', 'fields']) {
  const step = open('{"status":"${input.status}","at":"PENDING"}', { kind, editorClass: 'flow-fields-editor' });
  assert.deepEqual(all(step, '[data-row]').map(row => [row.querySelector('[data-name]').value, row.querySelector('[data-value]').value]), [['status', 'input.status'], ['at', '"PENDING"']], kind);
}
// An object of a step with these names, or this envelope with another key, is an object as any other
for (const [text, kind, names] of [['{"mode":"expression","expression":"{ a: 1 }","extra":false}', 'expression', ['mode', 'expression', 'extra']],
  ['{"mode":"expression","expression":"{ a: 1 }"}', 'expression', ['mode', 'expression']],
  ['{"mode":"expression","expression":"{ a: 1 }","extra":false}', 'object', ['mode', 'expression', 'extra']]]) {
  const step = open(text, { kind, editorClass: 'flow-fields-editor' });
  assert.deepEqual(all(step, '[data-name]').map(input => input.value), names, kind + ' ' + text);
}
// Its text shows all of it, and a text is laid out again only when this changes no value
for (const [text, shown] of [['{"mode":"expression","expression":"{ a: 1 }","extra":false}', /"extra": false/], ['{"a":9007199254740993,"limit":1}', /^\{"a":9007199254740993,"limit":1\}$/],
  ['{"k":1,"k":2,"limit":1}', /"k":1,"k":2/]]) {
  const step = open(text, { kind: 'object', editorClass: 'flow-fields-editor' });
  one(step, '[data-mode=text]').click();
  assert.match(one(step, 'flow-expression-editor').shadowRoot.querySelector('textarea').value, shown);
}
// An object the fields would not write back as it reads opens as its text, which nothing changes
for (const text of ['{ " k ": 2, limit: 1 }', '{"k":1,"k":2,"limit":1}', '{"a":12345678901234567890,"b":1}']) {
  const kept = open(text, { kind: 'object', editorClass: 'flow-fields-editor' });
  assert.equal(all(kept, '[data-row]').length, 0, text);
  assert.equal(kept.value, text);
  assert.deepEqual(messages, [], 'opening it changes nothing');
}
// What the object it goes with declares is told, none included
assert.equal(one(open('', { kind: 'template', properties: {} }), '[part=add] .hint').textContent, 'None is declared.');
assert.equal(one(open('', { kind: 'template' }), '[part=add] .hint').textContent, 'No field yet.');

// Another value keeps its editor
assert.equal(open('local.row').tagName, 'FLOW-EXPRESSION-EDITOR');
assert.equal(open('').tagName, 'FLOW-EXPRESSION-EDITOR', 'an object of a step before is chosen as an expression');
assert.equal(open('{ a: 1 }', { type: 'unknown' }).tagName, 'FLOW-EXPRESSION-EDITOR');
console.log('fields-editor-dom OK');
