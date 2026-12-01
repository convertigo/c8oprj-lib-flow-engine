// date.format in a page (format.browser.js) without timeZone formats in the zone of the browser: a clock showed the UTC
// hour (16:54 for 17:54 in Paris). An explicit timeZone still wins; a value without offset keeps its wall time.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const format = eval('(' + fs.readFileSync(path.join(root, '_flow/blocks/date/format.browser.js'), 'utf8') + ')');
const instant = '2026-12-01T16:54:00Z';
let checks = 0;
function check(zone, input, expected, message) {
  process.env.TZ = zone;
  assert.equal(new Intl.DateTimeFormat().resolvedOptions().timeZone, zone, 'the test sets the zone of the process');
  assert.equal(format(input), expected, message);
  checks++;
}
check('Europe/Paris', { value: instant, pattern: 'HH:mm' }, '17:54', 'the zone of the browser');
check('America/New_York', { value: instant, pattern: 'HH:mm' }, '11:54', 'another browser, another zone');
check('Europe/Paris', { value: Date.parse(instant), pattern: 'H:mm' }, '17:54', 'an epoch too');
check('Europe/Paris', { value: instant, pattern: 'HH:mm', timeZone: 'UTC' }, '16:54', 'an explicit timeZone wins');
check('America/New_York', { value: instant, pattern: 'HH:mm', timeZone: 'Europe/Paris' }, '17:54', 'whatever the browser');
check('America/New_York', { value: '2026-12-01T16:54:00', pattern: 'HH:mm' }, '16:54', 'a wall time has no zone');
check('Asia/Tokyo', { value: '2026-12-01T16:54:00Z', pattern: 'EEEE d MMMM yyyy', locale: 'fr-FR' }, 'mercredi 2 décembre 2026', 'the date of the browser');
const block = fs.readFileSync(path.join(root, '_flow/blocks/date/format.block.js'), 'utf8');
assert.match(block, /Empty reads config\.date\.timeZone on the server, otherwise UTC; in a page, the zone of the browser\./, 'the catalog says so');
console.log(JSON.stringify({ ok: true, checks: checks + 1 }));
