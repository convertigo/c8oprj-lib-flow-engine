// A step of a chain that is not active, input.items.filter(...).map(...), leaves its list through, as the menu says: "Skip this
// Flow node as if it was absent". The next step read a value no step gave any more, and the Flow answered nothing.
var engineDir = new java.io.File(arguments.length ? arguments[0] : "_flow").getCanonicalFile();
var __flowEngineDir = String(engineDir.getAbsolutePath()), files = Packages.org.apache.commons.io.FileUtils;
var __flowProjectDir = String(java.nio.file.Files.createTempDirectory("flow-chain-step-disabled-").toFile().getAbsolutePath());
var engine = eval(String(files.readFileToString(new java.io.File(engineDir, "Engine.js"), "UTF-8"))), checks = 0;
function same(actual, expected, message) {
	checks++;
	if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(message + ": " + JSON.stringify(actual) + "\nexpected " + JSON.stringify(expected));
}
function api(name, request) { return JSON.parse(String(engine[name](JSON.stringify(request)))); }
function program(body, helper) {
	return "// module note\nconst _flow = { sourceVersion: 3, inputs: { items: { type: \"array\" } } }\n\n// function note\nfunction Example({ input, config, result }) {\n"
		+ body + "\n}\n" + (helper || "");
}
function result(source) {
	var out = api("flowCodeRun", { name: "Example", code: source, input: { items: [{ id: 7, open: true }, { id: 8, open: false }] }, includeTrace: false });
	return out.ok ? out.result : out.error;
}
function active(source, path, enabled) {
	return api("applyMutation", { target: "flow", name: "Example", flowSource: source, mutation: { op: "setEnabled", path: path, enabled: enabled } });
}
function skipped(label, body, path, gives, helper) {
	var source = program(body, helper), all = result(source), off = active(source, path, false);
	same([off.ok, off.error], [true, undefined], label);
	same(result(off.source), gives, label + ": what it gives");
	["// module note", "// function note"].forEach(function (note) { same(off.source.indexOf(note) >= 0, true, label + ": " + note); });
	var checked = api("flowSourceValidate", { code: off.source, name: "Example" });
	same([checked.ok, (checked.warnings || []).map(function (warning) { return warning.code; })], [true, []], label + ": no warning");
	var on = active(off.source, path, true);
	same([on.ok, result(on.source)], [true, all], label + ": active again");
}
var open = { id: 7, open: true }, shut = { id: 8, open: false };
var two = "  const kept = input.items.filter(row => row.open).map(row => row.id)\n  return { kept }";
skipped("the first of two", two, "nodes[0]", { kept: [7, 8] });
skipped("the last of two", two, "nodes[1]", { kept: [open] });
var three = "  // lead\n  const kept = input.items.filter(row => row.open).map(row => row.id).slice(0, 1)\n  return { kept }";
skipped("the first of three", three, "nodes[0]", { kept: [7] });
skipped("the second of three", three, "nodes[1]", { kept: [open] });
skipped("the last of three", three.replace(".filter(row => row.open)", ".toSorted((a, b) => b.id - a.id)"), "nodes[2]", { kept: [8, 7] });
skipped("a sort", "  const kept = input.items.toSorted((a, b) => b.id - a.id).map(row => row.id)\n  return { kept }", "nodes[0]", { kept: [7, 8] });
skipped("before a length", "  const n = input.items.filter(row => row.open).length\n  return { n }", "nodes[0]", { n: 2 });
skipped("before a find", "  const one = input.items.filter(row => !row.open).find(row => row.id)\n  return { one }", "nodes[0]", { one: open });
skipped("in a condition", "  if (input.items.filter(row => row.open).map(row => row.id).length > 1) {\n    result.many = true\n  }\n  return result", "nodes[0]", { many: true });
skipped("the list of a loop", "  for (const row of input.items.filter(row => row.open)) {\n    result.last = row.id\n  }\n  return result", "nodes[0]", { last: 8 });
skipped("in a block", "  if (input.items.length) {\n    const kept = input.items.filter(row => row.open).map(row => row.id)\n    result.kept = kept\n  }\n  return result", "nodes[0].then[0]", { kept: [7, 8] });
skipped("a list with an operator", two.replace("input.items", "(input.items || [])"), "nodes[0]", { kept: [7, 8] });
skipped("a written list", "  const kept = [1, 2, 3].filter(n => n > 1).map(n => n + 4)\n  return { kept }", "nodes[0]", { kept: [5, 6, 7] });
skipped("after a slice", "  const kept = input.items.filter(row => row.open).slice(0, 1).map(row => row.id)\n  return { kept }", "nodes[1]", { kept: [open] });
skipped("the item of a loop", "  for (const item of input.items) {\n    result.kept = input.items.filter(row => row.id === item.id).map(row => row.id)\n  }\n  return result", "nodes[0].nodes[1]", { kept: [7, 8] });
var helper = "\nfunction pick({ rows }) {\n  // helper note\n  return rows.filter(row => row.open).map(row => row.id)\n}\n", asks = "  const kept = pick({ rows: input.items })\n  return { kept }";
skipped("the first, in a function of the Flow", asks, "helpers[0].nodes[0]", { kept: [7, 8] }, helper);
skipped("the last, in a function of the Flow", asks, "helpers[0].nodes[1]", { kept: [open] }, helper);
// both at once
var source = active(active(program(two), "nodes[0]", false).source, "nodes[1]", false).source;
same(result(source), { kept: [open, shut] }, "no step of the chain");
// a step that is no part of a chain does not run, and a value set from one is not set
source = active(program("  const kept = input.items.filter(row => row.open)\n  return { kept }"), "nodes[0]", false).source;
same(result(source).kept === undefined || result(source).kept === null, true, "a list under its own name");
source = active(program("  const kept = input.items.filter(row => row.open)\n  result.ids = kept.map(row => row.id)\n  return result"), "nodes[1]", false).source;
same(result(source), {}, "a result field alone");
// the value of a call is no list: it is not run, nothing goes through
source = active(program("  const year = date.today({}).slice(0, 4)\n  return { year }"), "nodes[0]", false).source;
same(/\d/.test(JSON.stringify(result(source).year || "")), false, "a call");
print("flowscript-chain-step-disabled OK (" + checks + " checks)");
