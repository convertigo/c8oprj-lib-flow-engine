// rows.formatCells writes a number column on the decimal text of the value, half away from zero: 1.005 at 2 decimals
// is "1.01" where (1.005).toFixed(2) is "1.00". Checked on the browser peer (generated from _flow/lib/rows.js); the
// Java kernel (Cells.fixed) is held to the same texts by rows-java-parity.js (fixture fixed-decimal-as-written).
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '..');
const formatCells = vm.runInNewContext('(' + fs.readFileSync(path.join(root, '_flow/blocks/rows/formatCells.browser.js'), 'utf8') + ')', { Intl, Date });
const cell = (value, column) => formatCells({ rows: [{ v: value }], columns: [{ name: 'v', type: 'number', ...column }] })[0].v.text;

const cases = [
  // the half an author wrote, which the binary double hides
  [1.005, 2, '1.01'], [-1.005, 2, '-1.01'], [0.005, 2, '0.01'], [2.675, 2, '2.68'], [1.45, 1, '1.5'], [0.1 + 0.2, 2, '0.30'],
  [8.345, 2, '8.35'], [1.0005, 3, '1.001'], ['1.005', 2, '1.01'],
  // carries, small values and the sign
  [9.995, 2, '10.00'], [0.095, 2, '0.10'], [0.995, 2, '1.00'], [5e-7, 6, '0.000001'], [1e-7, 2, '0.00'], [-0.001, 2, '-0.00'],
  [-0.005, 2, '-0.01'], [123.456, 0, '123'], [3.25, 2, '3.25'], [0.5, 2, '0.50'],
  // as toFixed: integers, halves of a unit, digits beyond the written text, very large values
  [2.5, 0, '3'], [-2.5, 0, '-3'], [3.5, undefined, '3.50'], [42, 3, '42.000'], [-7, 0, '-7'], [0, 2, '0.00'], [-0, 2, '0.00'],
  [1.0000000000000002, 20, '1.00000000000000020000'], [2 ** 60, 0, (2 ** 60).toFixed(0)], [1e21, 2, '1e+21'],
];
for (const [value, decimals, expected] of cases) {
  assert.equal(cell(value, decimals === undefined ? {} : { decimals }), expected, `${value} at ${decimals} decimals`);
}
assert.equal(cell(2.5, { type: 'integer' }), '3', 'integer column, 2.5');
assert.equal(cell(-2.5, { type: 'integer' }), '-3', 'integer column, -2.5');
assert.equal(cell(1.005, { type: 'integer' }), '1', 'integer column, 1.005');

// Against an exact reference: the shortest decimal text of the double, rounded half away from zero with BigInt.
function reference(n, digits) {
  if (n === Math.floor(n) || Math.abs(n) >= 1e21) return n.toFixed(digits);
  const [, sign, whole, fraction = '', exponent = '0'] = /^(-?)(\d+)(?:\.(\d+))?(?:e([+-]\d+))?$/.exec(String(n));
  const scale = fraction.length - Number(exponent); // value = sign * figures / 10^scale
  let units = BigInt(whole + fraction), drop = scale - digits;
  if (drop > 0) {
    const unit = 10n ** BigInt(drop), rest = units % unit;
    units = units / unit + (rest * 2n >= unit ? 1n : 0n);
  } else units *= 10n ** BigInt(-drop);
  const text = units.toString().padStart(digits + 1, '0');
  return sign + (digits ? text.slice(0, -digits) + '.' + text.slice(-digits) : text);
}
let seed = 20261128;
const random = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
let checked = 0;
for (let i = 0; i < 20000; i++) {
  const magnitude = Math.floor(random() * 30) - 12, digits = Math.floor(random() * 21);
  const value = (random() < 0.5 ? -1 : 1) * Number((random() * 10 ** magnitude).toPrecision(1 + Math.floor(random() * 17)));
  if (!Number.isFinite(value)) continue;
  assert.equal(cell(value, { decimals: digits }), reference(value, digits), `${value} at ${digits} decimals`);
  checked++;
}
console.log(JSON.stringify({ ok: true, cases: cases.length + 3, random: checked }));
