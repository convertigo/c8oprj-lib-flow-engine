// Opening an editor is not an edit: whatever the type of the property, the host is told nothing until the person changes
// something, and a value that only reads otherwise (spaces, line breaks) is the value the property already has.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require(process.argv[2] || 'jsdom');
const flow = path.join(__dirname, '../_flow');
const read = file => fs.readFileSync(path.join(flow, file), 'utf8');
const editors = fs.readdirSync(path.join(flow, 'types/editors')).map(file => path.basename(file, '.html'));
const types = {}, tags = {};
for (const name of editors) {
  const text = read(`types/${name}.type.yaml`);
  tags[name] = /component: "([\w-]+)"/.exec(text)[1];
  types[name] = { type: /^type: "?(\w+)/m.exec(text)[1], editor: { valueEncoding: (/valueEncoding: (\w+)/.exec(text) || [])[1] } };
}
const messages = [];
const dom = new JSDOM('<div id="app"></div><script>'
  + [['FlowTemplateSyntax', 'template-syntax'], ['FlowDestinationContract', 'destination-contract'], ['FlowSchemaContract', 'schema-contract'],
    ['FlowPropertyValueCodec', 'property-value-codec']].map(([name, file]) => `window.${name} = ${read(`modules/${file}.js`)};`).join('\n')
  + `window.FlowObjectFields = (${read('modules/object-fields.js')})(window.FlowTemplateSyntax);`
  + `window.FlowPropertyValueTypes = ${JSON.stringify(types)};</script>`
  + editors.map(name => read(`types/editors/${name}.html`)).join('')
  + `<script>${read('resources/property-editor.js')}</script>`, {
  runScripts: 'dangerously', beforeParse(window) {
    window.HTMLElement.prototype.scrollIntoView = function () {};
    window.flowEditor = {
      receive(message) { messages.push(JSON.parse(message)); },
      request(message) {
        const name = JSON.parse(message).name;
        return JSON.stringify({ ok: true, context: { scopes: { config: { paths: [{ path: 'config.mail', type: 'object' }] }, local: { paths: [{ path: 'local.item', type: 'object' }] } } },
          requestables: { projects: [] }, icons: [], bindingSources: [], name });
      }
    };
  }
});
const { document, Event } = dom.window;
const open = (kind, type, value) => {
  messages.length = 0;
  dom.window.receiveFromJava({ mode: 'property', embedded: true, virtualPath: 'nodes[0]', property: 'values', value,
    definition: { props: {} }, propertyDefinition: { kind, type, editorClass: tags[kind] } });
  return document.querySelector('[data-key]');
};
const object = '{"item":"${local.item.key.id}","state":"PENDING"}';
const values = {
  array: ['', '["a","b"]', '[{"path":"id"}]'], binding: ['', '{"mode":"literal","value":"Title"}'], boolean: ['', 'true', 'false'],
  color: ['', 'primary', '#ff0000'], configOverrides: ['', '{"crm":{"baseUrl":"x"}}'], expression: ['', 'local.item', 'true', object, '[1,2]'],
  icon: ['', 'mdi:home'], literal: ['', '7', '{"a":1}'], markdown: ['', '# Title'], path: ['', 'local.item'],
  projectConfig: ['', '{"crm":{"baseUrl":{"type":"text","value":"x"}}}'], fields: ['', object], requestable: ['', '.Orders'], schema: ['', '{"type":"object","properties":{"id":{"type":"string"}}}', '{'],
  selector: ['', 'channel.item'], template: ['', 'Hello ${local.item}', object], text: ['', 'Some text'],
  theme: ['', '{"name":"Night"}'], value: ['', '7', '${local.item}', object]
};
assert.deepEqual(Object.keys(values).sort(), editors.slice().sort(), 'every editor is opened');
for (const kind of editors) {
  for (const value of values[kind]) {
    const type = value === object ? 'object' : types[kind].type;
    const editor = open(kind, type, value);
    assert.ok(editor && editor.setState, `${kind} has its editor`);
    let events = 0;
    for (const name of ['flow-value', 'flow-values']) editor.addEventListener(name, () => events++);
    assert.deepEqual(messages, [], `opening ${kind} on ${JSON.stringify(value)} sends nothing`);
    dom.window.flowSetContext({ tokens: [] });
    dom.window.receiveFlowData({ bindingSourcesLoading: false });
    assert.deepEqual(messages, [], `refreshing ${kind} on ${JSON.stringify(value)} sends nothing`);
    assert.equal(events, 0, `${kind} tells no edit of its own when its state is set`);
  }
}
// One entry changed, then put back: the property has its first value again, in the words of its host.
const editor = open('expression', 'unknown', object);
const area = editor.shadowRoot.querySelector('textarea');
const type = text => { area.value = text; area.dispatchEvent(new Event('input', { bubbles: true, composed: true })); };
const shown = area.value;
type(shown.replace('PENDING', 'DONE'));
assert.deepEqual(JSON.parse(messages.at(-1).value), { item: '${local.item.key.id}', state: 'DONE' });
type(shown);
assert.equal(messages.at(-1).value, object, 'the same object written on other lines is no change');
type(shown.replace('PENDING', 'DONE').replace(/\n/g, ''));
assert.match(messages.at(-1).value, /DONE/);
// what a step reads most comes first, whatever the order of the host
const picker = open('expression', 'unknown', 'local.item').shadowRoot.textContent;
assert.ok(picker.indexOf('local.item') < picker.lastIndexOf('config.mail'), 'the variables are before the configuration');
dom.window.close();
console.log('editors open DOM: opening or refreshing an editor sends nothing, an equal value is no change');
