// A list declared with [] whose item type cannot be proven (decision of 02/12): the Flow is read and runs as in JavaScript,
// its items are of type unknown, and the validation warns with the proposed type. The type stays required where a field of
// its items is read in the Flow.
var engineDir = new java.io.File(arguments.length ? arguments[0] : "_flow").getCanonicalFile();
var __flowEngineDir = String(engineDir.getAbsolutePath());
var __flowProjectDir = String(java.nio.file.Files.createTempDirectory("flow-v3-untyped-list-").toFile().getAbsolutePath());
var files = Packages.org.apache.commons.io.FileUtils;
var engine = eval(String(files.readFileToString(new java.io.File(engineDir, "Engine.js"), "UTF-8")));
function api(name, request) { return JSON.parse(String(engine[name](JSON.stringify(request)))); }
function check(ok, message) { if (!ok) throw new Error(message); }
function read(code) { return JSON.parse(String(Packages.com.convertigo.libflowengine.FlowScriptV3Reader.read(code, null))); }
function source(lines) { return 'const _flow = { sourceVersion: 3 }\nfunction Example({ input, config, result }) {\n' + lines.join('\n') + '\n}'; }
function untypedLists(definition) {
	var found = [];
	(function visit(value) {
		if (Object.prototype.toString.call(value) === '[object Array]') { value.forEach(visit); return; }
		if (!value || typeof value !== 'object') return;
		if (value.__flowScriptUntypedList) found.push(value);
		Object.keys(value).forEach(function (key) { visit(value[key]); });
	}(definition));
	return found;
}

// 1. const own = [] and own.push(v) of values of unknown type (PCA, 02/12): read, run, and warned at the first such push.
var collect = source([
	'  const parsed = JSON.parse(input.text)',
	'  const own = []',
	'  for (const value of parsed) {',
	'    own.push(value)',
	'  }',
	'  return { own }'
]);
var collected = read(collect);
check(!collected.diagnostics.length, 'untyped list read: ' + JSON.stringify(collected));
var lists = untypedLists(collected.definition);
check(lists.length === 1 && lists[0].block === 'set' && lists[0].__flowScriptUntypedList.line === 6 &&
	/json\.array\(\{ itemType: /.test(lists[0].__flowScriptUntypedList.hint), 'untyped list node: ' + JSON.stringify(lists));
var validation = api('flowSourceValidate', { name: 'Example', code: collect });
var warning = (validation.diagnostics || []).filter(function (d) { return d.code === 'FLOWSCRIPT_V3_UNTYPED_LIST'; })[0];
check(validation.ok && warning && warning.severity === 'warning' && warning.line === 6 && /own/.test(warning.message) && /itemType/.test(warning.hint),
	'untyped list warning: ' + JSON.stringify(validation).substring(0, 1500));
var mixed = '[1,"a",{"b":2},null,[3]]';
var run = api('flowCodeRun', { name: 'Example', code: collect, input: { text: mixed }, includeTrace: false });
check(run.ok && JSON.stringify(run.result) === JSON.stringify({ own: JSON.parse(mixed) }), 'untyped list run: ' + JSON.stringify(run).substring(0, 1500));

// The tree shows it as a list of untyped items.
var tree = JSON.stringify(api('describeTree', { target: 'flow', definition: collected.definition }));
check(tree.indexOf('own = list (untyped items)') >= 0, 'untyped list in the tree: ' + tree.substring(0, 1500));

// 2. A proven item type stays a typed list, without warning.
var proven = source(['  const names = []', '  names.push("a")', '  names.push("b")', '  return { names }']);
var provenRead = read(proven);
check(!provenRead.diagnostics.length && untypedLists(provenRead.definition).length === 0, 'proven list: ' + JSON.stringify(provenRead).substring(0, 800));
var provenValidation = api('flowSourceValidate', { name: 'Example', code: proven });
check(provenValidation.ok && !(provenValidation.diagnostics || []).some(function (d) { return d.code === 'FLOWSCRIPT_V3_UNTYPED_LIST'; }),
	'proven list validation: ' + JSON.stringify(provenValidation).substring(0, 800));

// 3. A field of the items read in the Flow: the type stays required, at the read, with the proposal.
function refusedAt(label, lines, line) {
	var refused = read(source(lines)).diagnostics[0] || {};
	check(refused.code === 'FLOWSCRIPT_V3_UNTYPED_LIST' && refused.line === line && /A field of the items of own is read here/.test(String(refused.hint)) &&
		/json\.array\(\{ itemType: /.test(String(refused.hint)), label + ': ' + JSON.stringify(refused));
}
var head = ['  const parsed = JSON.parse(input.text)', '  const own = []', '  for (const value of parsed) {', '    own.push(value)', '  }'];
refusedAt('arrow field read', head.concat(['  const names = own.map(o => o.name)', '  return { names }']), 8);
refusedAt('loop field read', head.concat(['  let total = 0', '  for (const o of own) {', '    total += o.amount', '  }', '  return { total }']), 10);
refusedAt('index field read', head.concat(['  const first = own[0].name', '  return { first }']), 8);

// 4. Reading the list as a whole (its length, the list itself) needs no item type.
var whole = source(head.concat(['  const count = own.length', '  return { count, own }']));
var wholeRun = api('flowCodeRun', { name: 'Example', code: whole, input: { text: '["x","y"]' }, includeTrace: false });
check(wholeRun.ok && JSON.stringify(wholeRun.result) === JSON.stringify({ count: 2, own: ['x', 'y'] }), 'whole list run: ' + JSON.stringify(wholeRun).substring(0, 1200));
print('flowscript-v3-untyped-list: ok');
