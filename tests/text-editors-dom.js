// The editors of an expression and of a text have one field each: what is typed and what is picked go in the same text.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require(process.argv[2] || 'jsdom');
const fragment = name => fs.readFileSync(path.join(__dirname, '../_flow/types/editors', name + '.html'), 'utf8');
const dom = new JSDOM('<!doctype html>' + fragment('expression') + fragment('template'), { runScripts: 'dangerously' });
const { document, Event } = dom.window;
dom.window.HTMLElement.prototype.scrollIntoView = function () { throw new Error('the field scrolls out of sight'); };
const context = { scopes: { local: { paths: [{ path: 'local.period', type: 'string' }, { path: 'local.today', type: 'string' }] } } };
function open(name, value) {
	const editor = document.createElement(name);
	document.body.append(editor);
	editor.setState({ value, context, propertyDefinition: { type: 'string' } });
	const root = editor.shadowRoot;
	return { editor, root, field: root.querySelector('textarea'), pick: path => root.querySelector(`[data-path="${path}"]`).click() };
}

const expression = open('flow-expression-editor', 'local.period > "2026"');
assert.equal(expression.root.querySelectorAll('[data-mode]').length, 0, 'no mode to choose');
assert.equal(expression.root.querySelectorAll('input, textarea').length, 1, 'one field');
assert.equal(expression.field.value, 'local.period > "2026"');
expression.field.selectionStart = expression.field.selectionEnd = 3;
const format = expression.root.querySelector('[data-action=format-json]');
assert.equal(format.classList.contains('hidden'), true, 'nothing to format as JSON');
expression.pick('local.today');
assert.equal(expression.editor.value, 'local.today > "2026"', 'the path under the caret is replaced');
expression.field.selectionStart = expression.field.selectionEnd = 3;
expression.root.querySelector('[data-action=nullish]').click();
assert.equal(expression.editor.value, '(local.today ?? ) > "2026"');
let sent = null;
expression.editor.addEventListener('flow-value', event => { sent = event.detail.value; });
expression.field.value = 'input.all &&\n\tlocal.today';
expression.field.dispatchEvent(new Event('input', { bubbles: true }));
assert.equal(sent, 'input.all &&\n\tlocal.today', 'several lines stay in the same field');
expression.field.value = '  ';
expression.field.dispatchEvent(new Event('input', { bubbles: true }));
assert.equal(sent, '');

expression.field.value = '{"a":1}';
expression.field.dispatchEvent(new Event('input', { bubbles: true }));
assert.equal(format.classList.contains('hidden'), false);
format.click();
assert.equal(sent, '{\n  "a": 1\n}');

const template = open('flow-template-editor', 'Due ');
assert.equal(template.root.querySelectorAll('[data-mode]').length, 0, 'no mode to choose');
assert.equal(template.root.querySelectorAll('input, textarea').length, 1, 'one field');
template.pick('local.today');
assert.equal(template.editor.value, 'Due ${local.today}');
assert.equal(template.field.value, 'Due ${local.today}');
console.log('PASS text editors DOM');
