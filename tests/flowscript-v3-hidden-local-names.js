// FlowScript v3: the hidden locals of a reading never take a name the source already holds. The reader lifts a list
// method chain, a returned block call, a counted loop with continue… into hidden locals (local.__chain<N>,
// local.__count<N>, local.__caught<N>), and a rendering writes under its name each one it cannot fold into a statement:
// when a mutation writes the whole Flow again (here its tree is given, without the text of its author), return
// text.trim({ … }) is stored as local.__chain1 = text.trim({ … }) and return local.__chain1. The reader numbered its hidden locals from 1 whatever
// the source held: a chain written afterwards before that return was lifted into local.__chain1 again, and the Flow
// returned the filtered list instead of the trimmed text, without any error. A reading skips the names of its source,
// and the nodes keep the names the tree shows for them when the Flow is written again.
var engineDir = new java.io.File(arguments.length ? arguments[0] : "_flow").getCanonicalFile();
var __flowEngineDir = String(engineDir.getAbsolutePath());
var project = java.nio.file.Files.createTempDirectory("flow-v3-hidden-local-names-").toFile();
var __flowProjectDir = String(project.getAbsolutePath());
var files = Packages.org.apache.commons.io.FileUtils;
var Reader = Packages.com.convertigo.libflowengine.FlowScriptV3Reader;
var checks = 0;
function check(ok, message) { checks++; if (!ok) throw new Error(message); }
function brief(value) { return String(JSON.stringify(value)).substring(0, 2000); }

try {
	var engine = eval(String(files.readFileToString(new java.io.File(engineDir, "Engine.js"), "UTF-8")));
	function api(name, request) { return JSON.parse(String(engine[name](JSON.stringify(request)))); }
	// One Flow name per case: a run keeps its code as the draft of that name.
	function flow(name, lines) {
		return 'const _flow = { sourceVersion: 3, inputs: { name: { type: "string" }, items: { type: "array" } } }\n\n' +
			'function ' + name + '({ input, config, result }) {\n' + lines.map(function (line) { return "  " + line + "\n"; }).join("") + '}\n';
	}
	function read(code) {
		var direct = JSON.parse(String(Reader.read(code, null)));
		check(!direct.diagnostics.length, "the source is read: " + brief(direct.diagnostics) + "\n" + code);
		return direct.definition;
	}
	var people = { name: " Ada ", items: [{ name: "a", active: true }, { name: "b", active: false }, { name: "c", active: true }] };
	function run(label, name, code, expected, input) {
		var validation = api("flowSourceValidate", { name: name, code: code });
		check(validation.ok, label + " validation: " + brief(validation) + "\n" + code);
		var out = api("flowCodeRun", { name: name, code: code, input: input || people, includeTrace: false });
		check(out.ok && JSON.stringify(out.result) === JSON.stringify(expected), label + " returns " + JSON.stringify(expected) + ": " + brief(out) + "\n" + code);
	}
	// The lines an author writes in the code, before the last line that starts with a text.
	function typed(code, before, lines) {
		var at = code.lastIndexOf(before);
		check(at > 0, "the source holds " + JSON.stringify(before) + ":\n" + code);
		var indent = /[ ]*$/.exec(code.substring(0, at))[0];
		return code.substring(0, at) + lines.map(function (line) { return line + "\n" + indent; }).join("") + code.substring(at);
	}
	// Every node of a definition, in order, as "name block" with the path it writes.
	function nodes(definition) {
		var all = [];
		(function walk(list) {
			(list || []).forEach(function (node) {
				all.push({ shown: node.id + " " + node.block, block: node.block, error: (node.props || {}).error,
					writes: node.out !== undefined ? node.out : node.block === "set" ? node.props.path : undefined });
				Object.keys(node).forEach(function (key) { if (key !== "props" && Array.isArray(node[key])) walk(node[key]); });
			});
		})(definition.nodes);
		return all;
	}
	function writers(definition, path) {
		return nodes(definition).filter(function (node) { return node.writes === path; }).map(function (node) { return node.block; }).join();
	}
	var palette = api("authoringPalette", { target: "flow", name: "Palette", flowSource: flow("Palette", ["return result"]) });
	var paletteSet = JSON.parse(palette.items.filter(function (item) { return item.id === "flow.block.set"; })[0].virtualPrototype.definition);
	// The tree of a text: a mutation given with it, and not with the text, writes the whole Flow again.
	function tree(name, code) {
		var validation = api("flowSourceValidate", { name: name, code: code, skipAnalysis: true });
		check(validation.ok, name + " is read: " + brief(validation));
		return validation.definition;
	}
	// A set added from the palette at the end of the Flow (before its final return): the Flow is written again.
	function added(name, code) {
		var out = api("applyMutation", { target: "flow", name: name, definition: tree(name, code), includeTree: false, mutation: { op: "append", path: "nodes", value: paletteSet } });
		check(out.ok && out.source.indexOf('result.value = ""') > 0, "a block is added to " + name + ": " + brief(out));
		return out.source;
	}
	var actives = "input.items.filter(item => item.active).map(item => item.name)";

	// 1. A returned block call. A property of the call is changed in the Studio: the text of its author keeps the call in
	// its return, and the Flow written again names the hidden local.
	var born = flow("Trimmed", ["return text.trim({ text: input.name })"]);
	run("the returned call", "Trimmed", born, "Ada");
	var kept = api("applyMutation", { target: "flow", name: "Trimmed", flowSource: born, includeTree: false,
		mutation: { op: "replace", nodeId: "__chain1", property: "text", value: '${input.name + "!"}' } });
	check(kept.ok && kept.sourceEdit === "local" && kept.source === born.replace("input.name }", 'input.name + "!" }'), "the text of the author keeps its returned call: " + brief(kept));
	var changed = api("applyMutation", { target: "flow", name: "Trimmed", definition: tree("Trimmed", born), includeTree: false,
		mutation: { op: "replace", nodeId: "__chain1", property: "text", value: '${input.name + "!"}' } });
	check(changed.ok && changed.source.indexOf("  local.__chain1 = text.trim(") > 0 && changed.source.indexOf("  return local.__chain1\n") > 0,
		"the changed Flow names its hidden local: " + brief(changed));
	run("the changed call", "Trimmed", changed.source, "Ada !");
	// The author then writes a chain on a list before the return: it was lifted into local.__chain1 too.
	var chained = typed(changed.source, "return ", ["const names = " + actives, "result.count = names.length"]);
	run("a chain written before the return of a hidden local", "Trimmed", chained, "Ada !");
	var definition = read(chained);
	check(writers(definition, "local.__chain1") === "text.trim" && writers(definition, "local.__chain2") === "list.filter" && writers(definition, "local.__chain3") === "list.map",
		"the steps of the chain skip the hidden local of the source: " + brief(nodes(definition)));

	// 2. A returned chain. A block added from the palette goes before the return, which now reads a hidden local by its name.
	var listed = flow("Listed", ["return " + actives]);
	run("the returned chain", "Listed", listed, ["a", "c"]);
	var listedStored = added("Listed", listed);
	check(listedStored.indexOf("  return local.__chain2\n") > 0, "the returned chain is named: " + listedStored);
	run("the returned chain after the block", "Listed", listedStored, ["a", "c"]);
	run("a second chain written before the return of the first", "Listed",
		typed(listedStored, "return ", ["const others = input.items.filter(item => !item.active).map(item => item.name)", "result.count = others.length"]), ["a", "c"]);

	// 3. The names of the nodes, which the tree shows, stay when the Flow is written again: the hidden locals the text
	// does not name are numbered as when the author wrote them, and a hidden local keeps the node that writes it. A text
	// written by the Studio is written again as it is.
	[
		["Listed", listed],
		["Filtered", flow("Filtered", ["return input.items.filter(item => item.active)"])],
		// a chain before the hidden local the text names
		["Counted", flow("Counted", ["const names = " + actives, "result.count = names.length", "return text.trim({ text: input.name })"])],
		// a chain after it: the chain stays a chain (read back into the named hidden local, it was written as two block calls)
		["Measured", flow("Measured", ["const size = text.trim({ text: input.name }).length", "const names = " + actives, "return { size, names }"])]
	].forEach(function (item) {
		var name = item[0], author = item[1], stored = added(name, author), again = added(name, stored);
		[[author, stored], [stored, again]].forEach(function (pair) {
			var shown = nodes(read(pair[1])).map(function (node) { return node.shown; });
			nodes(read(pair[0])).forEach(function (node) {
				check(shown.indexOf(node.shown) >= 0, name + " keeps its node " + node.shown + ": " + shown.join(", ") + "\n" + pair[1]);
			});
		});
		var rendered = api("flowCodeMigrateV3", { name: name, code: stored, rerender: true });
		check(rendered.ok && rendered.code === stored, name + " is written again as it is: " + brief(rendered) + "\n" + stored);
	});
	check(added("Measured", flow("Measured", ["const size = text.trim({ text: input.name }).length", "const names = " + actives, "return { size, names }"]))
		.indexOf("  local.names = " + actives + "\n") > 0, "a chain after a named hidden local stays a chain");

	// 4. The counter of a counted loop with continue (local.__count<N>): a second such loop written in the body of the
	// first took the same counter, and the first loop stopped after one pass.
	var counted = flow("Looped", ["let total = 0", "for (let i = 0; i < input.items.length; i++) {", "  if (!input.items[i].active) {", "    continue", "  }", "  total += 1", "}", "return { total }"]);
	var two = { name: "", items: [{ active: true }, { active: true }] };
	run("the counted loop", "Looped", counted, { total: 2 }, two);
	var countedStored = added("Looped", counted);
	check(countedStored.indexOf("local.__count1 = Number(local.__count1) + 1") > 0, "the counter is named: " + countedStored);
	var nested = typed(countedStored, "local.total = local.total + (1)", ["for (let j = 0; j < 2; j++) {", "  if (j == 0) {", "    continue", "  }", "  local.total = local.total + 10", "}"]);
	run("a counted loop written in the body of the first", "Looped", nested, { total: 22, value: "" }, two);

	// 5. The error local of a catch without parameter, when the Flow has its own error (local.__caught<N>).
	var caught = added("Caught", flow("Caught", ['let error = "none"', "try {", '  throw { code: "A", message: "first" }', "} catch {", "  result.first = error", "}"]));
	check(caught.indexOf('error: "local.__caught1"') > 0, "the error local is named: " + caught);
	var errors = nodes(read(typed(caught, "result.value = ", ["try {", '  throw { code: "B", message: "second" }', "} catch {", "  result.second = local.error", "}"])))
		.filter(function (node) { return node.block === "try"; }).map(function (node) { return node.error; });
	check(errors.join() === "local.__caught1,local.__caught2", "a second catch without parameter has its own error local: " + errors.join());

	print("flowscript-v3-hidden-local-names: " + checks + " checks passed");
} finally {
	files.deleteQuietly(project);
}
