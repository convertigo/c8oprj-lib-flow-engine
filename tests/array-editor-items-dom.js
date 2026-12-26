// The list editor edits the items its property describes (items.properties: the columns of a table) one row per item,
// alone or as the Literal mode of a binding. What a person does there (pick a field of the source, type a label, move,
// remove, set an optional field) writes the array itself, and an item keeps every key it held, in their order.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require(process.argv[2] || 'jsdom');
const root = path.join(__dirname, '../_flow/types/editors');
const html = ['literal', 'path', 'array', 'binding'].map(name =>
  fs.readFileSync(path.join(root, name + '.html'), 'utf8')).join('');
const dom = new JSDOM(html, { runScripts: 'dangerously' });
dom.window.scrollTo = () => {};
const { document, Event } = dom.window;

const paths = [
  { path: 'id', type: 'string' }, { path: 'customer', type: 'string' }, { path: 'total', type: 'number' },
  { path: 'address', type: 'object' }, { path: 'address.city', type: 'string' }, { path: 'lines', type: 'array' }
];
const columns = (known) => ({
  label: 'Columns', kind: 'binding', type: 'array', literalType: 'array',
  items: { type: 'object', properties: {
    path: Object.assign({ label: 'Path', kind: 'path', current: 'item', sourceProperty: 'source' }, known ? { paths } : {}),
    label: { label: 'Label', labelOf: 'path' },
    format: { label: 'Format', optional: true, suggestions: ['text', 'badge', 'date', 'number'] },
    align: { label: 'Align', optional: true, enum: ['start', 'center', 'end'] },
    emphasis: { label: 'Emphasis', type: 'boolean', optional: true },
    sortable: { label: 'Sortable', type: 'boolean', default: true, optional: true },
    labels: { label: 'Badge labels', type: 'object', optional: true },
    width: { label: 'Width', type: 'number', optional: true }
  } }
});

function mount(tag) {
  const editor = document.createElement(tag);
  document.body.append(editor);
  const values = [];
  editor.addEventListener('flow-value', event => values.push(event.detail.value));
  return { editor, values, last: () => JSON.parse(values[values.length - 1]) };
}
const all = (editor, selector) => [...editor.shadowRoot.querySelectorAll(selector)];
const one = (editor, selector) => {
  const found = editor.shadowRoot.querySelector(selector);
  assert.ok(found, 'expected ' + selector);
  return found;
};
const field = (editor, index, name) => one(editor, `[data-index="${index}"][data-field="${name}"]`);
function type(input, text) {
  input.value = text;
  input.dispatchEvent(new Event('input', { bubbles: true }));
}
function choose(control, value) {
  if (control.type === 'checkbox') control.checked = value;
  else control.value = value;
  control.dispatchEvent(new Event('change', { bubbles: true }));
}
const chips = editor => all(editor, '[data-add-field]').map(button => button.textContent);

// --- alone -----------------------------------------------------------------------------------------------------
{
  // A list written by hand, with keys the editor does not describe, is read back as its rows.
  const written = [
    { path: 'id', label: 'Order', custom: 1, format: 'badge', tones: { paid: 'success' } },
    { label: 'Client', path: 'customer' },
    'total'
  ];
  const { editor, values, last } = mount('flow-array-editor');
  editor.setState({ value: JSON.stringify(written), propertyDefinition: columns(true) });
  assert.deepEqual(JSON.parse(editor.value), written, 'the list is read as it was written');
  assert.deepEqual(all(editor, '.head').map(cell => cell.textContent), ['Path', 'Label', '']);
  assert.equal(field(editor, 0, 'path').value, 'id');
  assert.equal(field(editor, 0, 'label').value, 'Order');
  assert.equal(field(editor, 1, 'path').value, 'customer');
  assert.equal(one(editor, 'input[data-text]').value, 'total', 'an item that is a text is shown in one box');
  assert.equal(field(editor, 0, 'path').getAttribute('list'), 'flow-array-list-0');
  assert.deepEqual(all(editor, '#flow-array-list-0 option').map(option => option.value), paths.map(entry => entry.path),
    'the path of an item is typed with the fields of the source as suggestions');
  assert.deepEqual(chips(editor), ['total', 'address', 'address.city', 'lines'], 'the fields no item names yet are offered');
  assert.equal(all(editor, '[data-add-all]').length, 0, 'every field at once is offered for an empty list only');
  assert.equal(one(editor, '[data-more="0"]').textContent, 'More (3)', 'the optional and other keys an item holds are counted');
  assert.equal(one(editor, '[data-more="1"]').textContent, 'More');

  // The label of the second column is typed: nothing else changes, in any item.
  values.length = 0;
  type(field(editor, 1, 'label'), 'Customer');
  assert.deepEqual(last(), [written[0], { label: 'Customer', path: 'customer' }, 'total']);
  assert.equal(values[values.length - 1], JSON.stringify([written[0], { label: 'Customer', path: 'customer' }, 'total']),
    'the keys of every item keep their order');

  // Its optional fields: a suggested text, a closed choice, a box, a number, a JSON object.
  one(editor, '[data-more="0"]').click();
  assert.equal(one(editor, '[data-more="0"]').getAttribute('aria-expanded'), 'true');
  assert.equal(one(editor, '.kept').textContent, 'Kept as written: custom, tones');
  assert.equal(field(editor, 0, 'format').value, 'badge');
  assert.equal(field(editor, 0, 'format').getAttribute('list'), 'flow-array-list-2');
  assert.equal(field(editor, 0, 'align').tagName, 'SELECT');
  assert.deepEqual([...field(editor, 0, 'align').options].map(option => option.value), ['', 'start', 'center', 'end']);
  assert.equal(field(editor, 0, 'sortable').checked, true, 'a box shows the default of its field while the item says nothing');
  assert.equal(field(editor, 0, 'emphasis').checked, false);
  choose(field(editor, 0, 'align'), 'end');
  choose(field(editor, 0, 'sortable'), false);
  choose(field(editor, 0, 'emphasis'), true);
  type(field(editor, 0, 'width'), '120');
  type(field(editor, 0, 'labels'), '{"paid":"Paid"}');
  const edited = { path: 'id', label: 'Order', custom: 1, format: 'badge', tones: { paid: 'success' },
    align: 'end', sortable: false, emphasis: true, width: 120, labels: { paid: 'Paid' } };
  assert.deepEqual(last()[0], edited);
  assert.equal(JSON.stringify(last()[0]), JSON.stringify(edited), 'a new key is added after the ones the item held');
  // A text that is not the JSON object its field takes is marked: the item keeps the last one read.
  type(field(editor, 0, 'labels'), '{"paid":');
  assert.ok(field(editor, 0, 'labels').classList.contains('invalid'));
  assert.match(one(editor, '[part=status]').textContent, /Badge labels takes a JSON object/);
  assert.deepEqual(last()[0], edited);
  type(field(editor, 0, 'labels'), '{"paid":"Paid","late":"Late"}');
  assert.ok(!field(editor, 0, 'labels').classList.contains('invalid'));
  assert.deepEqual(last()[0].labels, { paid: 'Paid', late: 'Late' });
  // Back to its default, or emptied, a field leaves the item.
  choose(field(editor, 0, 'sortable'), true);
  choose(field(editor, 0, 'emphasis'), false);
  choose(field(editor, 0, 'align'), '');
  type(field(editor, 0, 'width'), '');
  type(field(editor, 0, 'labels'), '');
  type(field(editor, 0, 'format'), 'dd/MM/yyyy');
  assert.deepEqual(last()[0], { path: 'id', label: 'Order', custom: 1, format: 'dd/MM/yyyy', tones: { paid: 'success' } });
  // A value outside the choices of its field is shown and kept.
  editor.setState({ value: JSON.stringify([{ path: 'id', align: 'justify' }]), propertyDefinition: columns(true) });
  one(editor, '[data-more="0"]').click();
  assert.equal(field(editor, 0, 'align').value, 'justify');
  assert.equal(field(editor, 0, 'align').selectedOptions[0].textContent, 'Legacy value: justify');
  assert.deepEqual(JSON.parse(editor.value), [{ path: 'id', align: 'justify' }]);
  editor.remove();
}

{
  // An empty list whose source has a schema: a field is added with a click, or all of them.
  const { editor, values, last } = mount('flow-array-editor');
  editor.setState({ value: '', propertyDefinition: columns(true) });
  assert.equal(editor.value, '[]');
  assert.deepEqual(chips(editor), paths.map(entry => entry.path));
  values.length = 0;
  one(editor, '[data-add-field="customer"]').click();
  assert.deepEqual(last(), [{ path: 'customer', label: 'Customer' }], 'the label is read from the path');
  one(editor, '[data-add-field="address.city"]').click();
  assert.deepEqual(last(), [{ path: 'customer', label: 'Customer' }, { path: 'address.city', label: 'Address city' }]);
  assert.deepEqual(chips(editor), ['id', 'total', 'address', 'lines']);
  // Order: up, down, remove.
  one(editor, '[data-move="-1"][data-index="1"]').click();
  assert.deepEqual(last().map(item => item.path), ['address.city', 'customer']);
  assert.ok(one(editor, '[data-move="-1"][data-index="0"]').disabled && one(editor, '[data-move="1"][data-index="1"]').disabled);
  one(editor, '[data-move="1"][data-index="0"]').click();
  assert.deepEqual(last().map(item => item.path), ['customer', 'address.city']);
  one(editor, '[data-remove="0"]').click();
  assert.deepEqual(last(), [{ path: 'address.city', label: 'Address city' }]);
  one(editor, '[data-remove="0"]').click();
  assert.deepEqual(last(), []);
  // Every field that holds one value, in the order of the schema; an object is listed by its own fields.
  one(editor, '[data-add-all]').click();
  assert.deepEqual(last(), [{ path: 'id', label: 'Id' }, { path: 'customer', label: 'Customer' }, { path: 'total', label: 'Total' },
    { path: 'address.city', label: 'Address city' }]);
  assert.deepEqual(chips(editor), ['address', 'lines']);
  assert.equal(all(editor, '[data-add-all]').length, 0);

  // A row added by hand: nothing is saved until something is typed; its label follows its path until it is typed too.
  one(editor, '[data-add]').click();
  assert.equal(last().length, 4, 'an item with nothing typed is not saved');
  type(field(editor, 4, 'path'), 'customerName');
  assert.equal(field(editor, 4, 'label').value, 'Customer name');
  type(field(editor, 4, 'path'), 'order_id');
  assert.deepEqual(last()[4], { path: 'order_id', label: 'Order id' });
  type(field(editor, 4, 'label'), 'Reference');
  type(field(editor, 4, 'path'), 'reference');
  assert.deepEqual(last()[4], { path: 'reference', label: 'Reference' });
  type(field(editor, 4, 'label'), 'Ref.');
  type(field(editor, 4, 'path'), 'ref');
  assert.deepEqual(last()[4], { path: 'ref', label: 'Ref.' }, 'a label typed by hand is kept');
  // A column made of a template has no path: the emptied field leaves the item.
  type(field(editor, 4, 'path'), '');
  assert.deepEqual(last()[4], { label: 'Ref.' });

  // Its host gives the value back (a binding drawn again): the row being typed stays.
  one(editor, '[data-add]').click();
  editor.setState({ value: editor.value, propertyDefinition: columns(true) });
  assert.equal(all(editor, '[data-field="path"]').length, 6, 'the empty row is still there');
  editor.setState({ value: '[{"path":"id"}]', propertyDefinition: columns(true) });
  assert.equal(all(editor, '[data-field="path"]').length, 1, 'another value replaces the rows');

  // The JSON view shows the same list, one key per line, and reads it back; a text that is no list changes nothing.
  one(editor, '[data-mode="json"]').click();
  const json = one(editor, 'textarea');
  assert.equal(json.value, JSON.stringify([{ path: 'id' }], null, 2));
  type(json, '[{"path":"total","label":"Total","unit":"EUR"}]');
  assert.deepEqual(last(), [{ path: 'total', label: 'Total', unit: 'EUR' }]);
  type(json, '[{"path":');
  assert.match(one(editor, '[part=status]').textContent, /not a JSON array/);
  assert.deepEqual(JSON.parse(editor.value), [{ path: 'total', label: 'Total', unit: 'EUR' }]);
  one(editor, '[data-mode="list"]').click();
  assert.equal(field(editor, 0, 'path').value, 'total');
  one(editor, '[data-mode="list"]').click();
  assert.equal(field(editor, 0, 'path').value, 'total', 'choosing the view already shown changes nothing');
  editor.remove();
}

{
  // The schema of the source is not known: no field is offered, each path is typed.
  const { editor, last } = mount('flow-array-editor');
  editor.setState({ value: '', propertyDefinition: columns(false) });
  assert.deepEqual(chips(editor), []);
  assert.equal(all(editor, '[data-add-all]').length, 0);
  assert.match(one(editor, '[part=fields]').textContent, /fields of the items of source are not known here: type the path/);
  one(editor, '[data-add]').click();
  assert.equal(field(editor, 0, 'path').getAttribute('list'), null);
  type(field(editor, 0, 'path'), 'customer');
  assert.deepEqual(last(), [{ path: 'customer', label: 'Customer' }]);

  // A value that is no list is said and kept: it opens as its text, and only a list typed there replaces it.
  editor.setState({ value: 'id, customer', propertyDefinition: columns(false) });
  assert.equal(editor.value, 'id, customer');
  assert.match(one(editor, '[part=status]').textContent, /This value is edited as a text/);
  assert.equal(one(editor, 'textarea').value, 'id, customer');
  assert.ok(one(editor, '[data-add]').disabled);
  one(editor, '[data-add]').click();
  one(editor, '[data-mode=list]').click();
  assert.equal(editor.value, 'id, customer');
  type(one(editor, 'textarea'), '[]');
  assert.equal(editor.value, '[]');
  assert.ok(!one(editor, '[data-add]').disabled);
  one(editor, '[data-mode=list]').click();
  one(editor, '[data-add]').click();
  assert.equal(all(editor, '[data-field="path"]').length, 1);
  editor.remove();
}

{
  // An optional field that names a path of the source (the condition of a row action) suggests the fields while it
  // is typed; no item is made of a field of the source.
  const { editor, last } = mount('flow-array-editor');
  editor.setState({ value: '', propertyDefinition: { kind: 'binding', type: 'array', literalType: 'array', items: { type: 'object', properties: {
    id: { label: 'Id' },
    label: { label: 'Label', labelOf: 'id' },
    variant: { label: 'Variant', optional: true, enum: ['secondary', 'primary'] },
    when: { label: 'When', kind: 'path', current: 'item', sourceProperty: 'source', optional: true, paths }
  } } } });
  assert.ok(one(editor, '[part=fields]').classList.contains('hidden'));
  assert.deepEqual(chips(editor), []);
  one(editor, '[data-add]').click();
  type(field(editor, 0, 'id'), 'open');
  assert.deepEqual(last(), [{ id: 'open', label: 'Open' }]);
  one(editor, '[data-more="0"]').click();
  assert.equal(field(editor, 0, 'when').getAttribute('list'), 'flow-array-list-3');
  assert.deepEqual(all(editor, '#flow-array-list-3 option').map(option => option.value), paths.map(entry => entry.path));
  type(field(editor, 0, 'when'), 'total');
  choose(field(editor, 0, 'variant'), 'primary');
  assert.deepEqual(last(), [{ id: 'open', label: 'Open', when: 'total', variant: 'primary' }]);
  editor.remove();
}

{
  // A list of texts (no described item) is edited as before.
  const { editor, last } = mount('flow-array-editor');
  editor.setState({ value: '["a"," b ","a"]', propertyDefinition: { kind: 'array', items: { kind: 'text', type: 'string', trim: true, unique: true } } });
  assert.equal(editor.value, '["a","b"]');
  assert.equal(all(editor, '.row input').length, 3);
  one(editor, '[data-add]').click();
  type(one(editor, '[data-index="3"]'), 'c');
  assert.deepEqual(last(), ['a', 'b', 'c']);
  one(editor, '[data-remove="0"]').click();
  assert.deepEqual(last(), ['b', 'a', 'c']);
  one(editor, '[data-mode="list"]').click();
  assert.deepEqual(JSON.parse(editor.value), ['b', 'a', 'c'], 'choosing the view already shown keeps the items');
  one(editor, '[data-mode="json"]').click();
  type(one(editor, 'textarea'), 'x, y');
  assert.deepEqual(last(), ['x', 'y']);
  assert.ok(one(editor, '[part=fields]').classList.contains('hidden'));
  editor.remove();
}

// --- as the Literal mode of a binding ------------------------------------------------------------------------------
{
  const replySource = { category: 'local', name: 'reply', scopeId: 'home' };
  const bindingSources = [{ category: 'local', id: 'reply', label: 'page.reply', source: replySource, schema: { type: 'object' }, paths: [] }];
  const definition = Object.assign(columns(true), { bindingSources });
  const { editor, values, last } = mount('flow-binding-editor');
  const list = () => one(editor, 'flow-array-editor');
  const modes = () => all(editor, '.modes [data-mode]').map(button => button.textContent);

  // A literal array opens on its rows, and opening writes nothing.
  const stored = { mode: 'literal', value: [{ path: 'id', label: 'Id', custom: 1 }, { path: 'customer', label: 'Customer' }] };
  editor.setState({ value: JSON.stringify(stored), propertyDefinition: definition });
  assert.equal(values.length, 0, 'opening does not emit an edit');
  assert.equal(editor.value, JSON.stringify(stored));
  assert.deepEqual(modes(), ['Literal', 'Source', 'Compose']);
  assert.ok(one(editor, '[data-mode="literal"]').classList.contains('active'));
  assert.ok(one(editor, '[data-list-hint]').classList.contains('hidden'));
  assert.equal(field(list(), 0, 'path').value, 'id');
  assert.equal(field(list(), 1, 'label').value, 'Customer');
  // An edit writes the binding with the array itself, not its text.
  type(field(list(), 1, 'label'), 'Client');
  assert.deepEqual(last(), { mode: 'literal', value: [{ path: 'id', label: 'Id', custom: 1 }, { path: 'customer', label: 'Client' }] });
  assert.equal(editor.valid, true);
  one(list(), '[data-add-field="total"]').click();
  assert.deepEqual(last().value[2], { path: 'total', label: 'Total' });
  assert.ok(Array.isArray(last().value));

  // Without a value, the list opens on its items too: nothing is written until one is added.
  values.length = 0;
  editor.setState({ value: '', propertyDefinition: definition });
  assert.equal(values.length, 0);
  assert.equal(editor.value, '');
  assert.equal(editor.valid, true);
  assert.ok(one(editor, '[data-mode="literal"]').classList.contains('active'));
  assert.deepEqual(chips(list()), paths.map(entry => entry.path));
  one(list(), '[data-add-all]').click();
  assert.deepEqual(last(), { mode: 'literal', value: [{ path: 'id', label: 'Id' }, { path: 'customer', label: 'Customer' },
    { path: 'total', label: 'Total' }, { path: 'address.city', label: 'Address city' }] });

  // A list read from a source is left to the Source mode, which says so; Literal starts an empty list.
  const bound = { mode: 'source', source: replySource, path: [{ kind: 'property', name: 'columns' }] };
  values.length = 0;
  editor.setState({ value: JSON.stringify(bound), propertyDefinition: definition });
  assert.equal(values.length, 0);
  assert.equal(editor.value, JSON.stringify(bound));
  assert.ok(one(editor, '[data-mode="source"]').classList.contains('active'));
  assert.match(one(editor, '[data-list-hint]').textContent, /This list is read from the value chosen here\. Literal lists its items one by one\./);
  assert.ok(!one(editor, '[data-list-hint]').classList.contains('hidden'));
  one(editor, '[data-mode="literal"]').click();
  assert.deepEqual(last(), { mode: 'literal', value: [] });
  assert.deepEqual(chips(list()), paths.map(entry => entry.path));

  // Compose keeps its texts: a list is not a part of a composition.
  const composed = { mode: 'expression', parts: [{ kind: 'source', source: replySource, path: [] }, { kind: 'expression', expression: '.filter(Boolean)' }] };
  values.length = 0;
  editor.setState({ value: JSON.stringify(composed), propertyDefinition: definition });
  assert.equal(values.length, 0);
  assert.equal(editor.value, JSON.stringify(composed));
  assert.match(one(editor, '[data-list-hint]').textContent, /computed by this composition/);
  assert.equal(one(editor, '[data-add-part="literal"]').textContent, 'Add text');
  one(editor, '[data-add-part="literal"]').click();
  assert.equal(all(editor, '[data-parts] flow-array-editor').length, 0);
  assert.equal(all(editor, '[data-parts] input[data-part-value]').length, 2);

  // A text property is not concerned: no hint, its literal is the text editor.
  editor.setState({ value: JSON.stringify(bound), propertyDefinition: { kind: 'binding', type: 'string', bindingSources } });
  assert.ok(one(editor, '[data-list-hint]').classList.contains('hidden'));
  editor.setState({ value: '', propertyDefinition: { kind: 'binding', type: 'string', bindingSources } });
  assert.ok(one(editor, '[data-mode="source"]').classList.contains('active'), 'an empty text still opens on the sources');
  editor.remove();
}

// --- in the page the Studio hosts --------------------------------------------------------------------------------
{
  const flow = path.join(__dirname, '../_flow');
  const read = file => fs.readFileSync(path.join(flow, file), 'utf8');
  const types = { binding: { type: 'object', editor: { tag: 'flow-binding-editor', valueEncoding: 'json' } } };
  const messages = [];
  const page = new JSDOM('<div id="app"></div><script>window.FlowPropertyValueCodec = '
    + read('modules/property-value-codec.js') + ';window.FlowPropertyValueTypes = ' + JSON.stringify(types) + ';</script>'
    + ['literal', 'path', 'array', 'binding'].map(name => read('types/editors/' + name + '.html')).join('')
    + '<script>' + read('resources/property-editor.js') + '</script>', {
    runScripts: 'dangerously', beforeParse(window) {
      window.HTMLElement.prototype.scrollIntoView = function () {};
      window.flowEditor = { receive(message) { messages.push(JSON.parse(message)); } };
    }
  });
  // The picker of the Columns of a table that has none yet, as the Studio opens it.
  page.window.receiveFromJava({ mode: 'property', embedded: true, property: 'columns', value: '',
    propertyDefinition: Object.assign(columns(true), { bindingSources: [] }) });
  assert.deepEqual(messages, [], 'opening tells nothing');
  const binding = page.window.document.querySelector('flow-binding-editor');
  const list = () => one(binding, 'flow-array-editor');
  one(list(), '[data-add-field="id"]').click();
  assert.deepEqual([messages.at(-1).type, messages.at(-1).valid, messages.at(-1).error], ['value', true, '']);
  assert.deepEqual(JSON.parse(messages.at(-1).value), { mode: 'literal', value: [{ path: 'id', label: 'Id' }] });
  // The host draws its editor again with the value it holds (a theme of the viewer): the rows being edited stay.
  one(list(), '[data-add]').click();
  one(list(), '[data-more="0"]').click();
  const sent = messages.length;
  page.window.flowSetContext({ tokens: [] });
  assert.equal(messages.length, sent, 'drawing again is not an edit');
  assert.equal(all(list(), '[data-field="path"]').length, 2, 'the row with nothing typed yet is still there');
  assert.equal(one(list(), '[data-more="0"]').getAttribute('aria-expanded'), 'true');
  const typed = field(list(), 1, 'path');
  typed.value = 'total';
  typed.dispatchEvent(new page.window.Event('input', { bubbles: true }));
  assert.deepEqual(JSON.parse(messages.at(-1).value).value, [{ path: 'id', label: 'Id' }, { path: 'total', label: 'Total' }]);
}

// --- the sections of a view: each holds a list of fields ----------------------------------------------------------
{
  const sections = { label: 'Sections', type: 'array', items: { type: 'object', properties: {
    label: { label: 'Label' },
    fields: { label: 'Fields', type: 'array', current: 'item', sourceProperty: 'entity', paths: [{ path: 'title' }, { path: 'state' }, { path: 'due' }] }
  } } };
  const { editor, last } = mount('flow-array-editor');
  editor.setState({ value: JSON.stringify([{ label: 'Main', fields: ['title', { path: 'state', label: 'Step' }] }]), propertyDefinition: sections });
  assert.deepEqual(chips(editor), [], 'a section is not made of one field');
  assert.deepEqual(all(editor, '[data-remove-name]').map(button => button.textContent), ['title \u00d7', 'state \u00d7']);
  assert.deepEqual([...one(editor, '[data-add-name]').options].map(option => option.value), ['', 'due'], 'the fields not listed yet');
  choose(one(editor, '[data-add-name]'), 'due');
  assert.deepEqual(last(), [{ label: 'Main', fields: ['title', { path: 'state', label: 'Step' }, 'due'] }]);
  one(editor, '[data-remove-name="0"]').click();
  assert.deepEqual(last(), [{ label: 'Main', fields: [{ path: 'state', label: 'Step' }, 'due'] }]);
  editor.setState({ value: JSON.stringify([{ label: 'Main', fields: ['values.state', { field: 'title' }] }, {}]), propertyDefinition: sections });
  assert.deepEqual([...one(editor, '[data-index="0"][data-add-name]').options].map(option => option.value), ['', 'due'], 'a field read through the row is listed too');
  one(editor, '[data-add]').click();
  choose(one(editor, '[data-index="0"][data-add-name]'), 'due');
  assert.deepEqual(last(), [{ label: 'Main', fields: ['values.state', { field: 'title' }, 'due'] }, {}], 'an empty section of the value stays, the one just added is not saved');
}

// --- the options of a list may be plain texts: each is edited in place, beside options with a value and a label --------
{
  const options = { label: 'Options', kind: 'binding', type: 'array', literalType: 'array', items: { type: 'object', properties: {
    value: { label: 'Value' }, label: { label: 'Label', labelOf: 'value' }, tone: { label: 'Tone', optional: true, enum: ['info', 'danger'] }
  } } };
  const { editor, last } = mount('flow-array-editor');
  editor.setState({ value: JSON.stringify(['Open', { value: 'done', label: 'Done' }, 7]), propertyDefinition: options });
  type(one(editor, '[data-text][data-index="0"]'), 'Opened');
  assert.deepEqual(last(), ['Opened', { value: 'done', label: 'Done' }, 7]);
  assert.equal(one(editor, 'input[readonly]').value, '7', 'an item that is neither a text nor an object is kept as written');
  one(editor, '[data-add]').click();
  type(field(editor, 3, 'value'), 'late');
  assert.equal(field(editor, 3, 'label').value, 'Late', 'the label is read from the value');
  assert.deepEqual(last(), ['Opened', { value: 'done', label: 'Done' }, 7, { value: 'late', label: 'Late' }]);
}

// --- a list written another way than its rows would write it is kept as its text, and an edit keeps the types ---------
{
  const options = { kind: 'binding', type: 'array', literalType: 'array', items: { type: 'object', properties: { value: { label: 'Value' }, label: { label: 'Label' } } } };
  for (const text of ['[...options]', '[{"value":1,"value":2}]', '[{"value":12345678901234567890}]', '[{"b":1,"2":1,"1":1}]', '[{"value":1.0}]']) {
    const { editor, values } = mount('flow-array-editor');
    editor.setState({ value: text, propertyDefinition: options });
    one(editor, '[data-add]').click();
    one(editor, '[data-mode=list]').click();
    assert.equal(editor.value, text);
    assert.deepEqual(values, [], 'nothing is written: ' + text);
    assert.equal(one(editor, 'textarea').value, text);
    editor.remove();
  }
  for (const [held, other, written] of [[7, '8', 8], [false, 'true', true], [null, 'x', 'x'], [' x ', 'y', 'y'], ['7', '8', '8'], [7, 'seven', 'seven'], [7, '08', '08'], [{ a: 1 }, '{"a":2}', { a: 2 }]]) {
    const { editor, last } = mount('flow-array-editor');
    editor.setState({ value: JSON.stringify([{ value: held, label: 'One' }]), propertyDefinition: options });
    const input = field(editor, 0, 'value'), text = input.value;
    type(input, other);
    assert.deepEqual(last()[0].value, written, 'typed over ' + JSON.stringify(held));
    type(input, '');
    type(input, text);
    assert.deepEqual(last(), [{ label: 'One', value: held }], 'back to ' + JSON.stringify(held));
    editor.remove();
  }
  // the types stay after the JSON view, and after a list typed there
  for (const held of [7, false, null]) {
    const { editor, last } = mount('flow-array-editor');
    editor.setState({ value: JSON.stringify([{ value: held, label: 'One' }]), propertyDefinition: options });
    const text = field(editor, 0, 'value').value;
    one(editor, '[data-mode=json]').click();
    one(editor, '[data-mode=list]').click();
    type(field(editor, 0, 'value'), 'other');
    type(field(editor, 0, 'value'), text);
    assert.deepEqual(last(), [{ label: 'One', value: held }].map(item => JSON.parse(JSON.stringify({ value: item.value, label: item.label }))), 'after the JSON view: ' + held);
    one(editor, '[data-mode=json]').click();
    type(one(editor, 'textarea'), '[{"value":12}]');
    one(editor, '[data-mode=list]').click();
    type(field(editor, 0, 'value'), '13');
    assert.deepEqual(last(), [{ value: 13 }]);
    editor.remove();
  }
  // a list of texts: a value that is no list of texts is kept too
  for (const text of ['[...names]', '["a",7]']) {
    const { editor, values } = mount('flow-array-editor');
    editor.setState({ value: text, propertyDefinition: { type: 'array', items: { type: 'string' } } });
    one(editor, '[data-add]').click();
    assert.equal(editor.value, text);
    assert.deepEqual(values, []);
    editor.remove();
  }
}

// --- a field listed by two items is said, and kept ----------------------------------------------------------------
{
  const { editor } = mount('flow-array-editor');
  editor.setState({ value: JSON.stringify([{ path: 'id' }, { path: 'total' }, { path: 'id' }]), propertyDefinition: columns(true) });
  assert.match(one(editor, '[part=status]').textContent, /3 item\(s\)\. Listed twice: id\./);
  one(editor, '[data-remove="2"]').click();
  assert.equal(one(editor, '[part=status]').textContent, '2 item(s)');
}

// --- a list of names proposes those it knows ----------------------------------------------------------------------
{
  const { editor, last } = mount('flow-array-editor');
  editor.setState({ value: '["name"]', propertyDefinition: { type: 'array', items: { type: 'string', enum: ['id', 'name', 'owner'] } } });
  const offered = () => [...editor.shadowRoot.querySelectorAll('[data-add-text]')].map((button) => button.textContent);
  assert.deepEqual(offered(), ['id', 'owner'], 'the names not listed yet are offered');
  one(editor, '[data-add-text="owner"]').click();
  assert.deepEqual(last(), ['name', 'owner']);
  assert.deepEqual(offered(), ['id']);
  assert.equal(one(editor, 'input[data-index="1"]').getAttribute('list'), 'flow-array-names');
  type(one(editor, 'input[data-index="1"]'), 'other');
  assert.deepEqual(last(), ['name', 'other'], 'another name is typed');
}

console.log('array-editor-items-dom OK');
