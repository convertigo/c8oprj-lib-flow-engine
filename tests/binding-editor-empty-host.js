const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {JSDOM} = require(process.argv[2] || 'jsdom');
const root = path.join(__dirname, '../_flow');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const types = { binding:{type:'object',editor:{tag:'flow-binding-editor',valueEncoding:'json'}} };
const messages = [];
const dom = new JSDOM('<div id="app"></div><script>window.FlowPropertyValueCodec = '
  + read('modules/property-value-codec.js') + ';window.FlowPropertyValueTypes = ' + JSON.stringify(types) + ';</script>'
  + ['literal', 'path', 'binding'].map(name => read('types/editors/' + name + '.html')).join('')
  + '<script>' + read('resources/property-editor.js') + '</script>', {
  runScripts:'dangerously', beforeParse(window) {
    window.HTMLElement.prototype.scrollIntoView = function () {};
    window.flowEditor = {receive(message) {messages.push(JSON.parse(message));}};
  }
});
const {document,Event} = dom.window;
const local = {source:{category:'local',name:'myMCP',scopeId:'home'},label:'page.myMCP',schema:{type:'string'},paths:[]};
// A binding property not set opens in its picker without becoming a value, nor an invalid one.
dom.window.receiveFromJava({mode:'property',embedded:true,property:'classes',value:'',
  propertyDefinition:{kind:'binding',type:'object'},bindingSources:[local]});
assert.deepEqual(messages, [], 'opening tells nothing');
const editor = document.querySelector('flow-binding-editor');
assert.ok(editor, 'the binding editor of the property');
const select = editor.shadowRoot.querySelector('[data-source]');
assert.match(select.selectedOptions[0].textContent, /Choose a value/);
// The host keeps the value it holds: neither the editor's normalized rendering nor an
// initialization event from a child reaches it.
for (const value of [
  '~/product/77/',
  '@route.params.id',
  'A plain literal',
  '0',
  'false',
  JSON.stringify({value:'Title',mode:'literal'}, null, 2),
  JSON.stringify({mode:'expression',expression:'1 + 2'}),
  JSON.stringify({path:[],source:local.source,mode:'source'})
]) {
  messages.length = 0;
  dom.window.receiveFromJava({mode:'property',embedded:true,property:'text',value,
    propertyDefinition:{kind:'binding',type:'object'},bindingSources:[local]});
  assert.equal(document.querySelector('flow-binding-editor').value, value, 'opening preserves the exact host value');
  const active = document.querySelector('flow-binding-editor').shadowRoot.querySelector('[data-mode].active');
  active.click();
  assert.deepEqual(messages, [], 'reselecting the mode does not mark the host dirty');
}
// Authored writes go through the transport codec, even when a custom editor claims they are valid.
messages.length = 0;
document.querySelector('flow-binding-editor').dispatchEvent(new dom.window.CustomEvent('flow-value', {
  detail:{value:'not encoded JSON',valid:true},bubbles:true
}));
assert.equal(messages.at(-1).valid, false);
assert.match(messages.at(-1).error, /valid object/);
dom.window.receiveFromJava({mode:'property',embedded:true,property:'classes',value:'',
  propertyDefinition:{kind:'binding',type:'object'},bindingSources:[local]});
// Choosing a value makes it the value of the property.
messages.length = 0;
const currentSelect = document.querySelector('flow-binding-editor').shadowRoot.querySelector('[data-source]');
currentSelect.value = '0';
currentSelect.dispatchEvent(new Event('change', {bubbles:true}));
const chosen = JSON.parse(messages.at(-1).value);
assert.deepEqual(chosen.source, local.source);
assert.equal(messages.at(-1).valid, true);
dom.window.close();
console.log('binding editor empty host: an empty binding opens empty and valid, a chosen value is set');
