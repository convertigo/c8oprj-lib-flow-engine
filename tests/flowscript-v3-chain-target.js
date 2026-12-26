// FlowScript v3: const open = xs.filter(…) is one step in the tree, list.filter -> local.open. The last step of a chain
// wrote a hidden local (local.__chain1) that a second step copied into the variable: the tree showed the author two steps
// and a name they never wrote, and a list.filter added from the palette became two steps.
var engineDir = new java.io.File(arguments.length ? arguments[0] : "_flow").getCanonicalFile();
var __flowEngineDir = String(engineDir.getAbsolutePath());
var project = java.nio.file.Files.createTempDirectory("flow-v3-return-call-").toFile();
var __flowProjectDir = String(project.getAbsolutePath());
var files = Packages.org.apache.commons.io.FileUtils;
var Reader = Packages.com.convertigo.libflowengine.FlowScriptV3Reader;
var checks = 0;
function check(ok, message) { checks++; if (!ok) throw new Error(message); }
try {
	var engine = eval(String(files.readFileToString(new java.io.File(engineDir, "Engine.js"), "UTF-8")));
	var bridge = eval(String(files.readFileToString(new java.io.File(engineDir, "modules/flowscript-v3-prototype.js"), "UTF-8")));
	var codeService = eval(String(files.readFileToString(new java.io.File(engineDir, "modules/flow-code-service.js"), "UTF-8")));
	function api(name, request) { return JSON.parse(String(engine[name](JSON.stringify(request)))); }
	function program(body, after) {
		return 'const _flow = { sourceVersion: 3, inputs: { id: { type: "integer" }, name: { type: "string" }, items: { type: "array" } } }\n\n' +
			'const { trim } = flow.import("text")\n\n' +
			'function Example({ input, config, result }) {\n' + body + '\n}\n' + (after || '');
	}
	function runs(label, body, input, expected, after) {
		var code = program(body, after);
		var validation = api("flowSourceValidate", { name: "Example", code: code });
		check(validation.ok, label + " validation: " + JSON.stringify(validation).substring(0, 1200));
		var run = api("flowCodeRun", { name: "Example", code: code, input: input, includeTrace: false });
		check(run.ok && JSON.stringify(run.result) === JSON.stringify(expected), label + " run: " + JSON.stringify(run).substring(0, 1200));
		// the oracle (the bridge, then the v2 parser) reads the same definition
		var lowered = bridge.translate(code);
		check(!lowered.diagnostics.length, label + " bridge: " + JSON.stringify(lowered.diagnostics));
		var oracle = api("flowSourceValidate", { name: "Example", code: lowered.code, skipAnalysis: true });
		check(oracle.ok, label + " oracle: " + JSON.stringify(oracle).substring(0, 1200) + "\n" + lowered.code);
		oracle.definition.flow = Object.assign({}, oracle.definition.flow || {}, { sourceVersion: 3 });
		var direct = JSON.parse(String(Reader.read(code, null)));
		check(codeService.comparableDefinition(oracle.definition) === codeService.comparableDefinition(direct.definition),
			label + " same definition:\n" + codeService.comparableDefinition(oracle.definition) + "\n" + codeService.comparableDefinition(direct.definition));
		// the definition renders back to a v3 source that reads the same (the guard of the code tools)
		var rendered = api("flowCodeMigrateV3", { name: "Example", code: code, rerender: true });
		check(rendered.ok, label + " rendering: " + JSON.stringify(rendered).substring(0, 1200));
		return direct.definition;
	}

	function steps(definition) {
		// the return of an object sets its fields: these steps are left out
		return definition.nodes.filter(function (node) { return !(node.block === "set" && /^result\./.test(node.props.path)); }).map(function (node) { return node.block + " -> " + (node.out || node.props.path || ""); });
	}
	function same(actual, expected, label) { check(JSON.stringify(actual) === JSON.stringify(expected), label + ": " + JSON.stringify(actual)); }
	var rows = { items: [{ id: 3, open: true }, { id: 1, open: false }, { id: 2, open: true }] };

	same(steps(runs("a declared local", '  const open = input.items.filter(row => row.open)\n  return { open }', rows, { open: [{ id: 3, open: true }, { id: 2, open: true }] })),
		["list.filter -> local.open", "return -> "], "one step");
	same(steps(runs("a local assigned", '  let ids = input.items\n  ids = ids.map(row => row.id)\n  return { ids }', rows, { ids: [3, 1, 2] })),
		["set -> local.ids", "list.map -> local.ids", "return -> "], "the list it reads may be the variable it writes");
	same(steps(runs("a field of the result", '  result.ids = input.items.map(row => row.id)', rows, { ids: [3, 1, 2] })),
		["list.map -> result.ids"], "a field of the result");
	same(steps(runs("a chain", '  const ids = input.items.filter(row => row.open).toSorted((a, b) => a.id - b.id).map(row => row.id)\n  return { ids }', rows, { ids: [2, 3] })),
		["list.filter -> local.__chain1", "list.sort -> local.__chain2", "list.map -> local.ids", "return -> "], "only its last step");
	// the expression reads more than the last step: it stays a step
	same(steps(runs("a length", '  const count = input.items.filter(row => row.open).length\n  return { count }', rows, { count: 2 })),
		["list.filter -> local.__chain1", "set -> local.count", "return -> "], "a value read from the step");
	same(steps(runs("a branch", '  const list = input.id ? input.items.filter(row => row.open) : []\n  return { list }', Object.assign({ id: 1 }, rows), { list: [{ id: 3, open: true }, { id: 2, open: true }] }))[0],
		"if -> ", "a branch");

	// the step the palette adds is the one step of the tree, and stays so when it is edited
	var source = program('  return result');
	var item = api("authoringPalette", { target: "flow", name: "Example", flowSource: source, limit: 500 }).items.filter(function (entry) { return entry.id === "flow.block.list.filter"; })[0];
	var added = api("authoringMutate", { target: "flow", name: "Example", flowSource: source, surface: "virtual", action: { id: item.id, targetPath: "nodes[0]", position: "before" } });
	check(added.ok, "added: " + JSON.stringify(added).substring(0, 600));
	var read = api("flowSourceValidate", { name: "Example", code: added.source });
	same(steps(read.definition), ["list.filter -> local.filter", "return -> "], "the step added, " + added.source);

	print("flowscript-v3-chain-target OK (" + checks + " checks)");
} finally {
	files.deleteQuietly(project);
}
