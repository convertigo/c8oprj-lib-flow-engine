// A step removed from a chain, input.items.filter(...).map(...), leaves the others joined: the next one read a value no step
// gave any more, and the Flow answered nothing, with a mere warning. The rest of the text stays as its author wrote it.
var engineDir = new java.io.File(arguments.length ? arguments[0] : "_flow").getCanonicalFile();
var __flowEngineDir = String(engineDir.getAbsolutePath()), files = Packages.org.apache.commons.io.FileUtils;
var __flowProjectDir = String(java.nio.file.Files.createTempDirectory("flow-chain-step-removed-").toFile().getAbsolutePath());
var engine = eval(String(files.readFileToString(new java.io.File(engineDir, "Engine.js"), "UTF-8"))), checks = 0;
function same(actual, expected, message) {
	checks++;
	if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(message + ": " + JSON.stringify(actual) + "\nexpected " + JSON.stringify(expected));
}
function api(name, request) { return JSON.parse(String(engine[name](JSON.stringify(request)))); }
var HEAD = "// module note\nconst _flow = { sourceVersion: 3, inputs: { items: { type: \"array\" } } }\n\n// function note\nfunction Example({ input, config, result }) {\n";
function program(body) { return HEAD + body + "\n}\n"; }
function result(source) {
	var out = api("flowCodeRun", { name: "Example", code: source, input: { items: [{ id: 7, open: true }, { id: 8, open: false }] }, includeTrace: false });
	return out.ok ? out.result : out.error;
}
function without(body, places, end) {
	return api("applyMutation", { target: "flow", name: "Example", flowSource: program(body).replace(/\n/g, end || "\n"),
		mutations: [].concat(places).map(function (place) { return { op: "delete", path: "nodes[" + place + "]" }; }) });
}
function removed(label, body, places, expected, gives) {
	["\n", "\r\n"].forEach(function (end) {
		var out = without(body, places, end);
		same([out.ok, out.ok ? out.source.replace(/\r\n/g, "\n") : out.error], [true, program(expected)], label);
		same(out.source.replace(/\r\n/g, "").indexOf(end === "\n" ? "\r" : "\n"), -1, label + ": the line ends stay");
		same(result(out.source), gives, label + ": what it gives");
	});
}
var two = "  const open = input.items.filter(row => row.open).map(row => row.id)\n  return { open }";
same(result(program(two)), { open: [7] }, "the whole chain");
removed("the first of two", two, 0, "  const open = input.items.map(row => row.id)\n  return { open }", { open: [7, 8] });
removed("the last of two", two, 1, "  const open = input.items.filter(row => row.open)\n  return { open }", { open: [{ id: 7, open: true }] });
var three = "  // kept\n  const n = input.items.filter(row => row.open).map(row => row.id).slice(0, 1)\n  return { n }";
removed("the first of three", three, 0, "  // kept\n  const n = input.items.map(row => row.id).slice(0, 1)\n  return { n }", { n: [7] });
removed("the second of three", three, 1, "  // kept\n  const n = input.items.filter(row => row.open).slice(0, 1)\n  return { n }", { n: [{ id: 7, open: true }] });
removed("the last of three", three, 2, "  // kept\n  const n = input.items.filter(row => row.open).map(row => row.id)\n  return { n }", { n: [7] });
removed("two of three", three, [2, 0], "  // kept\n  const n = input.items.map(row => row.id)\n  return { n }", { n: [7, 8] });
removed("before a length", "  const n = input.items.filter(row => row.open).length\n  return { n }", 0, "  const n = input.items.length\n  return { n }", { n: 2 });
removed("the list of a loop", "  for (const row of input.items.filter(row => row.open)) {\n    result.a = row.id\n  }\n  return result", 0,
	"  for (const row of input.items) {\n    result.a = row.id\n  }\n  return result", { a: 8 });
// a list with an operator keeps its brackets
removed("a list that is an expression", "  const n = (input.items || []).filter(row => row.open).length\n  return { n }", 0, "  const n = (input.items || []).length\n  return { n }", { n: 2 });
// in a condition, either step
var asked = "  if (input.items.filter(row => row.open).map(row => row.id).length > 1) {\n    // why\n    result.many = true\n  }\n  return result";
removed("the first, in a condition", asked, 0, asked.replace(".filter(row => row.open)", ""), { many: true });
removed("the last, in a condition", asked, 1, asked.replace(".map(row => row.id)", ""), {});
var single = "  if (input.items.filter(row => row.open).length > 1) {\n    result.many = true\n  }\n  return result";
removed("the only one, in a condition", single, 0, single.replace(".filter(row => row.open)", ""), { many: true });
// on several lines, a comment goes with the step it is beside
var laid = "  const n = input.items\n    .filter(row => row.open) // open ones\n    /* keep map */ .map(row => row.id)\n    // two at most\n    .slice(0, 2)\n  return { n }";
removed("the first, on its line", laid, 0, laid.replace("\n    .filter(row => row.open) // open ones", ""), { n: [7, 8] });
removed("the second, on its line", laid, 1, laid.replace("\n    /* keep map */ .map(row => row.id)", ""), { n: [{ id: 7, open: true }] });
removed("the last, on its line", laid, 2, laid.replace("\n    // two at most\n    .slice(0, 2)", ""), { n: [7] });
removed("text that looks like a step", "  const n = input.items.filter(row => row.id !== \").map(\").map(row => row.id)\n  return { n }", 0,
	"  const n = input.items.map(row => row.id)\n  return { n }", { n: [7, 8] });
// a step that makes the value the next one reads, a call for instance, is not left out alone
var called = "  const n = date.today({}).slice(0, 1)\n  return { n }", alone = without(called, 0);
same([alone.ok, (alone.error || {}).code], [false, "FLOW_STEP_READ"], "a call the next step reads");
// a move is no removal
var moved = api("applyMutation", { target: "flow", name: "Example", flowSource: program("  const a = 1\n" + two), mutation: { op: "move", from: "nodes[0]", path: "nodes", index: 2 } });
same([moved.ok, result(moved.source)], [true, { open: [7] }], "a move leaves the chain as it is: " + moved.source);
print("flowscript-chain-step-removed OK (" + checks + " checks)");
