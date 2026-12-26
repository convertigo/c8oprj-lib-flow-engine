// Every visible property of this library's descriptors has a label and a description a developer can use.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const formulas = /Configures the .* applied when|Chooses the .* strategy applied by|Enables or disables the .* option in|Sets the numeric .* that controls/;

function files(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, {withFileTypes: true}).flatMap(entry => {
    const file = path.join(dir, entry.name);
    return entry.isDirectory() ? files(file) : /\.(block\.js|trait\.js|flow\.svelte)$/.test(entry.name) ? [file] : [];
  });
}

// The _meta literal at the top of a descriptor, without running the rest of the source.
function meta(source) {
  const match = /const\s+_meta\s*=\s*\{/.exec(source);
  if (!match) return null;
  const start = match.index + match[0].length - 1;
  const token = /"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|\/\/[^\n]*|\/\*[\s\S]*?\*\/|[{}]/g;
  token.lastIndex = start;
  for (let depth = 0, found; (found = token.exec(source));) {
    if (found[0] === '{') depth++;
    else if (found[0] === '}' && --depth === 0) return new Function('return ' + source.slice(start, token.lastIndex))();
  }
  throw new Error('unterminated _meta');
}

test('visible properties have a label and a useful description', () => {
  const problems = [];
  let checked = 0;
  for (const file of ['blocks', 'traits', 'frontbuilder/svelte/components'].flatMap(dir => files(path.join(root, '_flow', dir)))) {
    const descriptor = meta(fs.readFileSync(file, 'utf8')) || {};
    for (const [name, property] of Object.entries(descriptor.properties || descriptor.props || {})) {
      if (property.hidden) continue;
      checked++;
      const description = property.description || '';
      const found = [
        !description && 'no description',
        formulas.test(description) && 'empty formula',
        description.includes('|') && '"|" cuts the description',
        (!property.label || property.label === name) && 'label is the key',
        String(property.label).length > 28 && 'the label is a sentence: it belongs to the description',
      ].filter(Boolean);
      if (found.length) problems.push(`${path.relative(root, file)} ${name}: ${found.join(', ')}`);
    }
  }
  assert.ok(checked, 'no property found');
  assert.deepEqual(problems, []);
});
