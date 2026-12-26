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
// two steps that say the same: the one asked for leaves, with its own comment
var first = "\n    /* first */ .filter(row => row.open)", second = "\n    /* second */ .filter(row => row.open) // end";
var twice = "  const n = input.items" + first + second + "\n    .map(row => row.id)\n  return { n }";
removed("the first of the same", twice, 0, twice.replace(first, ""), { n: [7] });
removed("the second of the same", twice, 1, twice.replace(second, ""), { n: [7] });
removed("both of the same", twice, [1, 0], twice.replace(first + second, ""), { n: [7, 8] });
var ended = "  const n = input.items" + first + second + "\n  return { n }";
removed("the first of the same, no other step", ended, 0, ended.replace(first, ""), { n: [{ id: 7, open: true }] });
// (what ends the line of the statement is the comment of the statement)
removed("the last of the same", ended, 1, ended.replace(second, " // end"), { n: [{ id: 7, open: true }] });
var thrice = "  const n = input.items" + first + second + "\n    /* third */ .filter(row => row.open)\n  return { n }";
removed("the last two of the same", thrice, [2, 1], thrice.replace(second + "\n    /* third */ .filter(row => row.open)", ""), { n: [{ id: 7, open: true }] });
removed("the first and the last of the same", thrice, [2, 0], thrice.replace(first, "").replace("\n    /* third */ .filter(row => row.open)", ""), { n: [{ id: 7, open: true }] });
// a comment a blank line parts from the step is not its own
var apart = twice.replace(first, "\n    // general\n    /* over\n\n    lines */\n" + first);
removed("the first, after a comment apart", apart, 0, apart.replace(first, ""), { n: [7] });
removed("the second, after a comment apart", apart, 1, apart.replace(second, ""), { n: [7] });
// the comment that ends the line of the step before stays there, whatever follows the statement
var noted = "  // above\n  const n = input.items\n    .filter(row => row.open) // open ones\n    .map(row => row.id)\n  return { n }";
[noted, noted.replace("  return", "  // answer\n  return"), noted.replace("  return", "\n  // answer\n  return")].forEach(function (body) {
	removed("the last, after a comment that ends a line", body, 1, body.replace("\n    .map(row => row.id)", ""), { n: [{ id: 7, open: true }] });
});
removed("the last, both with a comment", noted.replace("row.id)", "row.id) // ids"), 1, noted.replace("\n    .map(row => row.id)", " // ids"), { n: [{ id: 7, open: true }] });
var within = "  if (input.items) {\n    result.n = input.items\n      .filter(row => row.open) // open ones\n      .map(row => row.id)\n  }\n  return result";
var inner = api("applyMutation", { target: "flow", name: "Example", flowSource: program(within), mutation: { op: "delete", path: "nodes[0].then[1]" } });
same([inner.ok, inner.source], [true, program(within.replace("\n      .map(row => row.id)", ""))], "the last, at the end of a condition");
var both = api("applyMutation", { target: "flow", name: "Example", flowSource: program(noted), mutations: [{ op: "delete", path: "nodes[1]" }, { op: "replace", path: "nodes[0].comment", value: "new" }] });
same([both.ok, both.source.indexOf("// new") >= 0, both.source.indexOf("// above")], [true, true, -1], "a comment changed with it is written");
// what a property holds is data, even when it looks like a step with a comment
var data = noted.replace("  return { n }", "  const b = [{ block: \"comment\", text: \"old\", comment: \"old\" }]\n  return { n, b }");
[["nodes[1].props.value[0].text", "new", { block: "comment", text: "new", comment: "old" }], ["nodes[1].props.value[0].comment", "new", { block: "comment", text: "old", comment: "new" }],
	["nodes[1].props.value", [{ block: "comment", text: "new" }], { block: "comment", text: "new" }]].forEach(function (change) {
	var out = api("applyMutation", { target: "flow", name: "Example", flowSource: program(data), mutations: [{ op: "delete", path: "nodes[1]" }, { op: "replace", path: change[0], value: change[1] }] });
	same([out.ok, result(out.source)], [true, { n: [{ id: 7, open: true }], b: [change[2]] }], "a step removed and the data " + change[0] + " changed");
});
removed("the last, after a comment on two lines", noted.replace("// open ones", "/* open\n    ones */"), 1, noted.replace("// open ones", "/* open\n    ones */").replace("\n    .map(row => row.id)", ""), { n: [{ id: 7, open: true }] });
var twoNotes = noted.replace("// open ones", "/* open */ // ones");
removed("the last, after two comments on a line", twoNotes, 1, twoNotes.replace("\n    .map(row => row.id)", ""), { n: [{ id: 7, open: true }] });
removed("the first, with two comments on its line", twoNotes, 0, twoNotes.replace("\n    .filter(row => row.open) /* open */ // ones", ""), { n: [7, 8] });
// the same, however the request groups its removals
var last = { op: "delete", path: "nodes[1]" }, renamed = { op: "replace", path: "nodes[0].comment", value: "new" };
[[{ op: "remove", path: "nodes[1]" }], [{ op: "batch", mutations: [last] }], [{ op: "batch", mutations: [{ op: "batch", mutations: [{ op: "remove", path: "nodes[1]" }] }] }]].forEach(function (mutations) {
	var out = api("applyMutation", { target: "flow", name: "Example", flowSource: program(noted), mutations: mutations });
	same([out.ok, out.source], [true, program(noted.replace("\n    .map(row => row.id)", ""))], "removed by " + JSON.stringify(mutations));
});
var grouped = api("applyMutation", { target: "flow", name: "Example", flowSource: program(noted), mutations: [{ op: "batch", mutations: [last, renamed] }] });
same([grouped.ok, /\/\/ new/.test(grouped.source), /above/.test(grouped.source)], [true, true, false], "a batch that also changes a comment");
// a note given to another step in the same request goes to that one
var moved = "  // note B\n  const a = input.items.filter(row => row.open).map(row => row.id)\n  const b = input.items.filter(row => row.open).map(row => row.id)\n  return { a, b }";
var noteMoved = api("applyMutation", { target: "flow", name: "Example", flowSource: program(moved), mutations: [{ op: "delete", path: "nodes[3]" }, { op: "delete", path: "nodes[1]" },
	{ op: "replace", path: "nodes[0].comment", value: "" }, { op: "replace", path: "nodes[1].comment", value: "note B" }] });
same([noteMoved.ok, /\n  const a = [^\n]*\n  \/\/ note B\n  const b = /.test(noteMoved.source), noteMoved.source.split("note B").length], [true, true, 2], "a note moved to the other chain");
// many at once, in one chain and in two
var five = [1, 2, 3, 4, 5].map(function (n) { return "\n    /* f" + n + " */ .filter(row => row.open)"; });
removed("four of five", "  const n = input.items" + five.join("") + "\n  return { n }", [4, 3, 1, 0], "  const n = input.items" + five[2] + "\n  return { n }", { n: [{ id: 7, open: true }] });
var pair = noted.replace("  return { n }", "  const m = input.items\n    .filter(row => !row.open) // closed ones\n    .map(row => row.id)\n  return { n, m }");
removed("one in each of two statements", pair, [3, 1], pair.replace(/\n    \.map\(row => row\.id\)/g, ""), { n: [{ id: 7, open: true }], m: [{ id: 8, open: false }] });
removed("text that looks like a step", "  const n = input.items.filter(row => row.id !== \").map(\").map(row => row.id)\n  return { n }", 0,
	"  const n = input.items.map(row => row.id)\n  return { n }", { n: [7, 8] });
// the last one, over more than the step before: what it worked on takes its place
var sliced = "  const n = input.items.filter(row => row.open).slice(0, 1).map(row => row.id)\n  return { n, size: n.length }";
removed("the last, after a slice", sliced, 1, sliced.replace(".map(row => row.id)", ""), { n: [{ id: 7, open: true }], size: 1 });
var joined = "  const n = input.items.filter(row => row.open).concat([]).map(row => row.id)\n  result.ids = n\n  return result";
removed("the last, after a concat", joined, 1, joined.replace(".map(row => row.id)", ""), { ids: [{ id: 7, open: true }] });
var parts = "  const n = \"a-b\".split(\"-\").filter(part => part).map(part => part + 1)\n  return { n }";
removed("the first, over a split", parts, 0, parts.replace(".filter(part => part)", ""), { n: ["a1", "b1"] });
var split = "  const day = date.today({}).split(\"-\").map(part => part)\n  return { size: day.length }";
removed("the only one, over a call", split, 1, split.replace(".map(part => part)", ""), { size: 3 });
var written = "  const n = [1, 2, 3].filter(n => n > 1).map(n => n + 4)\n  return { n }";
removed("the first, over a written list", written, 0, written.replace(".filter(n => n > 1)", ""), { n: [5, 6, 7] });
var maps = "  const n = input.items.map(row => row.id).map(id => id + 2)\n  return { n }";
removed("the last of two alike", maps, 1, maps.replace(".map(id => id + 2)", ""), { n: [7, 8] });
// the item of a loop, which only the step removed read
var looped = "  // each\n  for (const item of input.items) {\n    const n = input.items.filter(row => row.id === item.id).map(row => row.id)\n    result.n = n\n  }\n  return result";
var inside = without(looped, 0).ok && api("applyMutation", { target: "flow", name: "Example", flowSource: program(looped), mutation: { op: "delete", path: "nodes[0].nodes[1]" } });
same([inside.source, result(inside.source)], [program(looped.replace(".filter(row => row.id === item.id)", "")), { n: [7, 8] }], "the step that read the item of a loop");
["some(row => row.id > 0)", "find(row => row.id > 0)"].forEach(function (call) {
	var asked = without("  // kept\n  const n = input.items.filter(row => row.open)." + call + "\n  return { n }", 1);
	same([asked.sourceEdit, asked.source.indexOf("// kept") > 0 && asked.source.indexOf("// module note") === 0], ["statement", true], call);
});
// a step that makes the value the next one reads, a call for instance, is not left out alone
var called = "  const n = date.today({}).slice(0, 1)\n  return { n }", alone = without(called, 0);
same([alone.ok, (alone.error || {}).code], [false, "FLOW_STEP_READ"], "a call the next step reads");
[{ op: "remove", path: "nodes[0]" }, { op: "batch", mutations: [{ op: "delete", path: "nodes[0]" }] }].forEach(function (mutation) {
	var out = api("applyMutation", { target: "flow", name: "Example", flowSource: program(called), mutation: mutation });
	same([out.ok, (out.error || {}).code], [false, "FLOW_STEP_READ"], "the same, by " + mutation.op);
});
// a move is no removal
var moved = api("applyMutation", { target: "flow", name: "Example", flowSource: program("  const a = 1\n" + two), mutation: { op: "move", from: "nodes[0]", path: "nodes", index: 2 } });
same([moved.ok, result(moved.source)], [true, { open: [7] }], "a move leaves the chain as it is: " + moved.source);
print("flowscript-chain-step-removed OK (" + checks + " checks)");
