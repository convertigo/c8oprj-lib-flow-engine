// A person changes one step of a Flow written by hand in FlowScript v3, from the tree or the Properties panel of the
// Studio. The mutation is written in the text where its author wrote what changed, in the names of its author, and
// every other line stays as it is, byte for byte: the header, the comments, the blank lines, the const and let names,
// the name of an arrow parameter, a +=, the return { … }, the imports and their aliases, the line ends (CRLF).
// The answer says what was written (sourceEdit): "local" (the text of the property, of the comment or of the name, or
// the statement removed, added or moved), "statement" (the statement that holds the change, written again) or "whole"
// (the whole source written from the tree, when neither reads back as the mutated tree).
// Each case gives the lines that change, and the text obtained reads as the tree of the mutation applied to the tree.
// Every text written is JavaScript, as acorn parses it (the reader accepts a label on a const, JavaScript does not).
var engineDir = new java.io.File(arguments.length ? arguments[0] : "_flow").getCanonicalFile();
var __flowEngineDir = String(engineDir.getAbsolutePath());
var project = java.nio.file.Files.createTempDirectory("flow-v3-local-edit-").toFile();
var __flowProjectDir = String(project.getAbsolutePath());
var files = Packages.org.apache.commons.io.FileUtils;
var checks = 0;
function check(ok, message) { checks++; if (!ok) throw new Error(message); }
function brief(value) { return String(JSON.stringify(value)).substring(0, 2500); }

try {
	var engine = eval(String(files.readFileToString(new java.io.File(engineDir, "Engine.js"), "UTF-8")));
	load(new java.io.File(engineDir.getParentFile(), "tests/support/javascript-parser.js"));
	var javascript = javascriptParser();
	function api(name, request) {
		var out = JSON.parse(String(engine[name](JSON.stringify(request))));
		if (out.ok && typeof out.source === "string" && /^(applyMutation|authoringMutate)$/.test(name)) {
			var error = javascript.error(out.source);
			check(error === null, "the text written is JavaScript (" + error + "):\n" + out.source);
		}
		return out;
	}

	// The lines that differ between two texts, each with its line end: the lines taken away, the lines put in their place.
	function changed(before, after) {
		var a = before.split("\n"), b = after.split("\n"), head = 0, tail = 0;
		while (head < a.length && head < b.length && a[head] === b[head]) head++;
		while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
		return [a.slice(head, a.length - tail), b.slice(head, b.length - tail)];
	}
	function sorted(value) {
		if (Array.isArray(value)) return value.map(sorted);
		if (!value || typeof value !== "object") return value;
		var out = {};
		Object.keys(value).sort().forEach(function (key) { out[key] = sorted(value[key]); });
		return out;
	}
	// The nodes a tree shows: path, block, name and definition, whatever the order of its keys ("Is active" checked and
	// an empty comment say nothing).
	function shown(children) {
		var all = [];
		(function walk(list) {
			(list || []).forEach(function (node) {
				if (node.kind === "node") {
					var definition = JSON.parse(node.definition);
					if (definition.disabled === false) delete definition.disabled;
					if (definition.comment === "") delete definition.comment;
					all.push(node.path + " " + node.type + " " + node.name + " " + JSON.stringify(sorted(definition)));
				}
				walk(node.children);
			});
		})(children);
		return all.join("\n");
	}
	function read(name, source) {
		var tree = api("describeTree", { target: "flow", name: name, flowSource: source });
		check(tree.ok !== false && Array.isArray(tree.children), name + " is read: " + brief(tree) + "\n" + source);
		return shown(tree.children);
	}
	function definitionOf(name, source) {
		var validation = api("flowSourceValidate", { name: name, code: source, skipAnalysis: true });
		check(validation.ok && validation.definition, name + " is valid: " + brief(validation) + "\n" + source);
		return validation.definition;
	}
	function lineEnd(source) { return source.indexOf("\r\n") >= 0 ? "\r" : ""; }
	// The answer of a mutation: its kind, the lines it changes, and a text that reads as the tree of the answer.
	function written(label, name, source, out, kind, removed, added) {
		check(out.ok && out.sourceEdit === kind, label + " is written as " + kind + ": " + (out.ok ? out.sourceEdit + "\n" + out.source : brief(out)));
		var end = lineEnd(source), lines = changed(source, out.source);
		if (removed) {
			check(JSON.stringify(lines) === JSON.stringify([removed.map(function (line) { return line + end; }), added.map(function (line) { return line + end; })]),
				label + " changes these lines only: " + JSON.stringify(lines) + "\n" + out.source);
		}
		check(end ? out.source.replace(/\r\n/g, "").search(/[\r\n]/) < 0 : out.source.indexOf("\r") < 0, label + " keeps the line ends of the text: " + JSON.stringify(out.source));
		check(shown(out.children) === read(name, out.source), label + " reads as the tree of the answer:\n" + shown(out.children) + "\n--- read\n" + read(name, out.source) + "\n" + out.source);
		return out.source;
	}
	// A mutation of the Studio on the text of a Flow. The tree it must read as is also the one of the same mutation on
	// the Flow given by its tree, without its text.
	function edited(label, name, source, mutation, kind, removed, added) {
		var mutations = Array.isArray(mutation) ? mutation : [mutation];
		var out = api("applyMutation", { target: "flow", name: name, flowSource: source, mutations: mutations });
		var text = written(label, name, source, out, kind, removed, added);
		var applied = api("applyMutation", { target: "flow", name: name, definition: definitionOf(name, source), mutations: mutations });
		check(applied.ok && shown(applied.children) === read(name, text), label + " reads as the mutated tree: " + (applied.ok ? shown(applied.children) : brief(applied)) + "\n--- read\n" + read(name, text));
		return text;
	}
	function node(name, source, path) {
		var found = null;
		(function walk(nodes) {
			(nodes || []).forEach(function (item) {
				if (item.path === path && item.kind === "node") found = item;
				walk(item.children);
			});
		})(api("describeTree", { target: "flow", name: name, flowSource: source }).children);
		check(found, name + " has a node at " + path);
		return found;
	}

	// 0. A step takes the place a host asks next to another one or in it: by default after it, and before a return.
	var A = '  log({ message: "a" })', B = '  log({ message: "b" })', IF_ON = "  if (input.on) {", C = '    log({ message: "c" })', D = '  log({ message: "d" })';
	var steps = ["const _flow = { sourceVersion: 3, inputs: { on: { type: \"boolean\" } } }", "", "function Steps({ input, config, result }) {",
		A, B, IF_ON, C, "  }", D, "  return { ok: true }", "}", ""].join("\n");
	function transferred(source, transfer) {
		return api("authoringMutate", { target: "flow", name: "Steps", flowSource: source, surface: "virtual", transfer: Object.assign({ traits: ["flow.node"] }, transfer) });
	}
	function placed(label, from, target, position, removed, added, selected) {
		var out = transferred(steps, { move: true, sourcePath: from, targetPath: target, position: position });
		written(label, "Steps", steps, out, "local", removed, added);
		check(out.selectionMutationPath === selected, label + " is selected: " + out.selectionMutationPath);
	}
	placed("a step moved after a later one", "nodes[1]", "nodes[2]", "auto", [B, IF_ON, C, "  }"], [IF_ON, C, "  }", B], "nodes[2]");
	placed("a step moved before another", "nodes[3]", "nodes[0]", "before", [A, B, IF_ON, C, "  }", D], [D, A, B, IF_ON, C, "  }"], "nodes[0]");
	placed("a step moved at the end of a later branch", "nodes[1]", "nodes[2].then", "auto", [B, IF_ON, C], [IF_ON, C, "  " + B], "nodes[1].then[1]");
	placed("a step dropped on another one", "nodes[3]", "nodes[2]", "inside", ["  }", D], ["  " + D, "  }"], "nodes[2].then[1]");
	placed("a step moved out of a branch", "nodes[2].then[0]", "nodes[2]", "after", [C, "  }"], ["  }", C.substring(2)], "nodes[3]");
	placed("a step moved on the Flow", "nodes[1]", "nodes", "inside", [B, IF_ON, C, "  }", D], [IF_ON, C, "  }", D, B], "nodes[3]");
	placed("a step moved on a return", "nodes[1]", "nodes[5]", "after", [B, IF_ON, C, "  }", D], [IF_ON, C, "  }", D, B], "nodes[3]");
	var itself = transferred(steps, { move: true, sourcePath: "nodes[2]", targetPath: "nodes[2].then", position: "inside" });
	check(!itself.ok && /into itself/.test(brief(itself.error)), "a step does not move into itself: " + brief(itself));
	check(!transferred(steps, { move: true, sourcePath: "nodes[1]", targetPath: "nodes[0]", position: "after" }).ok, "a step already at its place does not move");
	// a branch that has no step yet takes one
	var otherwise = transferred(steps, { move: true, sourcePath: "nodes[1]", targetPath: "nodes[2].else", position: "inside" });
	check(!otherwise.ok || otherwise.selectionMutationPath === "nodes[1].else[0]", "a step moved in an empty branch: " + brief(otherwise));
	// a step pasted from its source keeps the steps of its branches, which its definition in the tree leaves out
	var condition = node("Steps", steps, "nodes[2]");
	written("a step pasted with its branches", "Steps", steps, transferred(steps, { sourcePath: "nodes[2]", targetPath: "nodes[3]", position: "auto", name: condition.name,
		value: JSON.parse(condition.definition), flowSource: steps }), "local", [], [IF_ON, C, "  }"]);
	var typed = steps.replace(B, '  local.b = { __typename: "Order" }'), typedStep = node("Steps", typed, "nodes[1]");
	check(transferred(typed, { sourcePath: "nodes[1]", targetPath: "nodes[2]", position: "auto", name: typedStep.name, value: JSON.parse(typedStep.definition),
		flowSource: typed }).source.split("__typename").length === 3, "a pasted step keeps the names of its data that start with two underscores");
	// Move up and Move down of the menu: the statement return is an end
	function sibling(path, id) {
		return api("contextAction", { flowName: "Steps", flowSource: steps, targetObject: { kind: "node", path: path }, action: { id: id } });
	}
	check(brief(sibling("nodes[1]", "object.moveUp").mutation) === '{"op":"move","from":"nodes[1]","path":"nodes","index":0,"selectionMutationPath":"nodes[0]"}',
		"Move up: " + brief(sibling("nodes[1]", "object.moveUp")));
	[["nodes[0]", "object.moveUp"], ["nodes[3]", "object.moveDown"], ["nodes[5]", "object.moveUp"], ["nodes[2].then[0]", "object.moveDown"]].forEach(function (end) {
		var kept = sibling(end[0], end[1]);
		check(kept.ok && !kept.mutation && /already at this end/.test(kept.message), end.join(" ") + " is an end: " + brief(kept));
	});

	// 1. The value of result.count changed in the Properties panel.
	var replay = 'const _flow = { sourceVersion: 3, inputs: { minTotal: { type: "number", default: 0 }, limit: { type: "integer", default: 10 } } }\n\n' +
		'function Replay({ input, config, result }) {\n' +
		'  const all = [{ id: 1, customer: "Ada", total: 1200.5 }, { id: 2, customer: "Bob", total: 80 }]\n' +
		'  const orders = all.filter(order => order.total >= input.minTotal)\n' +
		'  return { orders, count: orders.length }\n}\n';
	check(node("Replay", replay, "nodes[4]").name === "count", "the step result.count of the Flow: " + read("Replay", replay));
	var counted = edited("the value of result.count", "Replay", replay, { op: "replace", path: "nodes[4].props.value", value: "${local.orders.length * 1}" }, "local",
		["  return { orders, count: orders.length }"], ["  return { orders, count: orders.length * 1 }"]);
	check(counted === replay.replace("count: orders.length }", "count: orders.length * 1 }"), "the rest of the text is the text of its author:\n" + counted);
	var ran = api("flowCodeRun", { name: "Replay", code: counted, input: { minTotal: 100 }, includeTrace: false });
	check(ran.ok && ran.result.count === 1 && ran.result.orders.length === 1, "the edited Flow runs: " + brief(ran));

	// A block of the palette. Before a step, it is a new line. Dropped on the Flow, it is a new line before the
	// statement return { … }, which stays as its author wrote it; an assignment of a result field is one more field of
	// the object returned, and the statement is written again.
	var palette = api("authoringPalette", { target: "flow", name: "Replay", flowSource: replay });
	function entry(block) {
		var found = palette.items.filter(function (item) { return item.id === "flow.block." + block; })[0];
		check(found && found.insert, "the palette has " + block);
		return found;
	}
	function dropped(label, block, targetPath, position, kind, removed, added) {
		var out = api("authoringMutate", { target: "flow", name: "Replay", flowSource: replay, surface: "virtual", action: { id: entry(block).id, targetPath: targetPath, position: position } });
		return written(label, "Replay", replay, out, kind, removed, added);
	}
	dropped("a block dropped before a step", "http.get", "nodes[1]", "before", "local", [], ['  local.get = http.get({ allowFileUrl: false, url: "" })']);
	dropped("an assignment dropped on the Flow", "set", "nodes", "inside", "statement", ["  return { orders, count: orders.length }"], ['  return { orders: orders, count: orders.length, value: "" }']);
	var logged = dropped("a block dropped on the Flow", "log", "nodes", "inside", "local", [], ['  log({ level: "info", logger: "context", message: "" })']);
	check(logged === replay.replace("  return {", '  log({ level: "info", logger: "context", message: "" })\n  return {'), "the block is the line before the return:\n" + logged);

	['return /* keep */ { count: orders.length }', 'return { first: text.trim({ text: " one " }) }'].forEach(function (statement) {
		var source = replay.replace("return { orders, count: orders.length }", statement);
		var out = api("applyMutation", { target: "flow", name: "Replay", flowSource: source,
			mutation: { op: "append", path: "nodes", value: { block: "log", props: { message: "inserted" } } } });
		var result = written("a log appended before an authored return", "Replay", source, out, "local");
		check(result === source.replace("  " + statement, '  log({ message: "inserted" })\n  ' + statement),
			"the return and the rest of the text stay as written:\n" + result);
	});

	var footer = replay.replace("  return { orders, count: orders.length }\n", "  return { orders, count: orders.length }\n  // Footer\n");
	var beforeFooter = api("applyMutation", { target: "flow", name: "Replay", flowSource: footer,
		mutation: { op: "append", path: "nodes", value: { block: "log", props: { message: "inserted" } } } });
	check(written("a log appended before a return with a footer", "Replay", footer, beforeFooter, "local") ===
		footer.replace("  return {", '  log({ message: "inserted" })\n  return {'), "the footer stays after the intact return");

	["\n", "\r\n"].forEach(function (eol) {
		[false, true].forEach(function (withReturn) {
			var last = '  log({ message: "first" }); // belongs to first';
			var source = ['const _flow = { sourceVersion: 3 }', 'function Inline({ input, config, result }) {',
				last + (withReturn ? eol + '  return { value: 1 }' : ''), '}', ''].join(eol);
			var out = api("applyMutation", { target: "flow", name: "Inline", flowSource: source,
				mutation: { op: "append", path: "nodes", value: { block: "log", props: { message: "second" } } } });
			check(written("a log appended after an inline comment", "Inline", source, out, "local") ===
				source.replace(last, last + eol + '  log({ message: "second" })'), "the original line keeps its comment");
		});
	});

	var leadingInline = 'const _flow = { sourceVersion: 3 }\nfunction Inline({ input, config, result }) {\n' +
		'  first: log({ message: "first" }); // belongs to first\n  second: log({ message: "second" });\n}\n';
	var afterDelete = edited("a statement removed before its inline comment", "Inline", leadingInline,
		{ op: "delete", path: "nodes[0]" }, "whole");
	check(afterDelete.indexOf('// belongs to first\n\n  second:') >= 0, "the rendered comment stays separate from the following step");

	// A text cannot hold a result field assigned beside a returned object: with an assignment of a result field added
	// among its steps, every return { … } of the Flow is written as result fields and a return, and nothing else is.
	var early = 'const _flow = { sourceVersion: 3, inputs: { rows: { type: "array" } } }\n\nfunction Early({ input, config, result }) {\n' +
		'  const rows = input.rows\n  if (rows.length == 0) {\n    // nothing to count\n    return { count: 0, empty: true }\n  }\n' +
		'  let total = 0\n  for (const row of rows) {\n    if (row.skip) {\n      continue\n    }\n    total += row.amount\n  }\n  return { count: rows.length, total }\n}\n';
	var assigned = api("authoringMutate", { target: "flow", name: "Early", flowSource: early, surface: "virtual", action: { id: entry("set").id, targetPath: "nodes[3]", position: "before" } });
	written("an assignment of a result field dropped among the steps", "Early", early, assigned, "statement");
	check(assigned.source === early.replace("    return { count: 0, empty: true }\n", "    result.count = 0\n    result.empty = true\n    return\n")
		.replace("  for (const row", '  result.value = ""\n  for (const row').replace("  return { count: rows.length, total }\n", "  result.count = rows.length\n  result.total = total\n  return\n"),
		"the returned objects become result fields, the rest of the text stays:\n" + assigned.source);

	// 2. A Flow with the forms of an author: a comment above the header, an import under another name, a call declared
	// with const, a filter with its own parameter name, a let, a comment between two statements, a +=, a statement that
	// ends with a semicolon, a template, a return { … } with short and named fields. With LF and with CRLF line ends.
	var lines = [
		"// Orders of a customer, with their total.",
		'const _flow = { sourceVersion: 3, inputs: { minTotal: { type: "number", default: 0 }, name: { type: "string", default: " Ada " } } }',
		"",
		'const { trim: clean } = flow.import("text")',
		"",
		"function Orders({ input, config, result }) {",
		"  const page = http.get({ url: `${config.base}/orders` })",
		"  const orders = page.body.filter(order => order.total >= input.minTotal)",
		"  let total = 0",
		"",
		"  // the sum of the amounts",
		"  for (const order of orders) {",
		"    total += order.amount",
		"  }",
		"  const who = clean({ text: input.name });",
		"  if (total > 1000) {",
		"    log({ message: `big ${who}` })",
		"  }",
		"  return { orders, count: orders.length, total }",
		"}",
		""
	];
	var SUM = "  // the sum of the amounts", FOR = "  for (const order of orders) {", ADD = "    total += order.amount", WHO = "  const who = clean({ text: input.name });";
	var IF = "  if (total > 1000) {", LOG = "    log({ message: `big ${who}` })", RETURN = "  return { orders, count: orders.length, total }";
	var logged = { block: "log", props: { message: "${local.total}" } };
	[lines.join("\n"), lines.join("\r\n")].forEach(function (text) {
		// One Flow per case, as each one starts from the text of its author: the engine keeps the names the tree showed
		// for the steps of a Flow.
		var flows = 0;
		function author() {
			var name = (lineEnd(text) ? "OrdersCrlf" : "Orders") + (++flows);
			return { name: name, source: text.replace("function Orders(", "function " + name + "(") };
		}
		function from(flow, label, mutation, kind, removed, added) { return { name: flow.name, author: flow.author || flow.source, source: edited(label, flow.name, flow.source, mutation, kind, removed, added) }; }
		function local(label, mutation, removed, added) { return from(author(), label, mutation, "local", removed, added); }
		function statement(label, mutation, removed, added) { return from(author(), label, mutation, "statement", removed, added); }
		function set(path, value) { return { op: "replace", path: path, value: value }; }
		var first = author(), name = first.name, orders = first.source;
		var tree = read(name, orders).split("\n");
		check(tree.length === 13 && /^nodes\[4\] forEach /.test(tree[4]) && tree[4].indexOf('"comment":"the sum of the amounts"') > 0 && !/ comment /.test(tree.join("\n"))
			&& /^nodes\[8\] set count /.test(tree[10]), name + ": the comment above a statement is its comment, with any line end:\n" + tree.join("\n"));

		// the value or the destination of an assignment
		local("the value of a returned field", set("nodes[8].props.value", "${local.orders.length * 1}"), [RETURN], ["  return { orders, count: orders.length * 1, total }"]);
		local("a text as the value of a returned field", set("nodes[8].props.value", "none"), [RETURN], ['  return { orders, count: "none", total }']);
		local("the value of a field written by its name alone", set("nodes[9].props.value", "${local.total * 2}"), [RETURN], ["  return { orders, count: orders.length, total: total * 2 }"]);
		local("the destination of a returned field", set("nodes[8].props.path", "result.size"), [RETURN], ["  return { orders, size: orders.length, total }"]);
		local("the destination of a field written by its name alone", set("nodes[9].props.path", "result.sum"), [RETURN], ["  return { orders, count: orders.length, sum: total }"]);
		local("the value of a let", set("nodes[3].props.value", 10), ["  let total = 0"], ["  let total = 10"]);
		local("an object as the value of a let", set("nodes[3].props.value", { a: "${local.orders.length}", b: [1, "x"] }), ["  let total = 0"], ['  let total = { a: orders.length, b: [1, "x"] }']);
		local("the value added by a +=", set("nodes[4].nodes[0].props.value", "${local.total + (current.amount * 2)}"), [ADD], ["    total += order.amount * 2"]);
		// the properties of a block call, of a list method, of a loop, of a condition
		local("the URL of an HTTP call", set("nodes[0].props.url", "${config.base}/v2/orders"), ["  const page = http.get({ url: `${config.base}/orders` })"], ["  const page = http.get({ url: `${config.base}/v2/orders` })"]);
		local("the test of a filter", set("nodes[1].props.where", "current.total > input.minTotal && current.paid"),
			["  const orders = page.body.filter(order => order.total >= input.minTotal)"], ["  const orders = page.body.filter(order => order.total > input.minTotal && order.paid)"]);
		local("the list of a filter", set("nodes[1].props.items", "local.page.rows"),
			["  const orders = page.body.filter(order => order.total >= input.minTotal)"], ["  const orders = page.rows.filter(order => order.total >= input.minTotal)"]);
		local("the list of a loop", set("nodes[4].props.items", "local.orders.slice(0, 3)"), [FOR], ["  for (const order of orders.slice(0, 3)) {"]);
		local("a property of an imported block", set("nodes[5].props.text", '${input.name + "!"}'), [WHO], ['  const who = clean({ text: input.name + "!" });']);
		local("a condition", set("nodes[6].props.condition", "local.total > 500 && local.orders.length > 0"), [IF], ["  if (total > 500 && orders.length > 0) {"]);
		local("a template", set("nodes[6].then[0].props.message", "total ${local.total} for ${local.who}"), [LOG], ["    log({ message: `total ${total} for ${who}` })"]);
		// several properties applied together
		var together = from(author(), "three properties", [set("nodes[8].props.value", "${local.orders.length + 1}"), set("nodes[6].props.condition", "local.total > 5"), set("nodes[0].props.url", "${config.base}/o")], "local");
		check(together.source === together.author.replace("/orders`", "/o`").replace("total > 1000", "total > 5").replace("count: orders.length,", "count: orders.length + 1,"),
			together.name + ": three properties change three places:\n" + together.source);

		// a comment, "Is active", the name of a step
		local("a comment changed", set("nodes[4].comment", "the sum\nof all amounts"), [SUM], ["  // the sum", "  // of all amounts"]);
		local("a comment added", set("nodes[6].comment", "only the big ones"), [], ["  // only the big ones"]);
		local("a comment emptied", set("nodes[4].comment", ""), [SUM], []);
		var inactive = local("a step made inactive", set("nodes[6].disabled", true), [], ["  // @disabled"]);
		check(from(inactive, "a step made active again", set("nodes[6].disabled", false), "local", ["  // @disabled"], []).source === inactive.author, inactive.name + ": active again, the text is the text of its author");
		local("a step with a comment made inactive", set("nodes[4].disabled", true), [], ["  // @disabled"]);
		var named = local("a step renamed", set("nodes[6].id", "bigOnes"), [IF], ["  bigOnes: if (total > 1000) {"]);
		from(named, "a step renamed again", set("nodes[6].id", "huge"), "local", ["  bigOnes: if (total > 1000) {"], ["  huge: if (total > 1000) {"]);
		local("an assignment renamed", set("nodes[4].nodes[0].id", "sum"), [ADD], ["    sum: total += order.amount"]);
		// The name of a const or a let is the name of its local: renamed, its declaration and each read of it take the new
		// name (a field written by its name alone keeps its key), and the tree shows the local under that name.
		function declared(label, path, from, to, removed, added) {
			var flow = author(), out = api("applyMutation", { target: "flow", name: flow.name, flowSource: flow.source, mutation: set(path, to) });
			var result = written(label, flow.name, flow.source, out, "local", removed, added);
			check(JSON.stringify(out.renamedNodes) === JSON.stringify([{ from: from, to: to }]), flow.name + ": " + label + " is reported: " + brief(out.renamedNodes));
			var tree = read(flow.name, result);
			check(node(flow.name, result, path.replace(/\.id$/, "")).name === to && !new RegExp("local\\." + from + "(?![\\w$])").test(tree) && tree.indexOf("local." + to) > 0,
				flow.name + ": " + label + " is the local renamed in the tree:\n" + tree);
			return result;
		}
		var started = declared("a let renamed", "nodes[3].id", "total", "start", ["  let total = 0", "", SUM, FOR, ADD, "  }", WHO, IF, LOG, "  }", RETURN],
			["  let start = 0", "", SUM, FOR, "    start += order.amount", "  }", WHO, "  if (start > 1000) {", LOG, "  }", "  return { orders, count: orders.length, total: start }"]);
		// the tree keeps the names of the steps of a Flow from one change to the next: a let may be shown under another
		// name than its own, and renamed all the same
		var shifted = author();
		check(api("applyMutation", { target: "flow", name: shifted.name, flowSource: shifted.source, mutation: set("nodes[3].props.path", "local.sum") }).ok, shifted.name + ": a change before");
		var shown3 = node(shifted.name, shifted.source, "nodes[3]").name;
		var again = written("a let shown under another name, renamed", shifted.name, shifted.source,
			api("applyMutation", { target: "flow", name: shifted.name, flowSource: shifted.source, mutation: set("nodes[3].id", "start") }), "local");
		check(shown3 !== "total" && again === started.replace(/function \w+\(/, "function " + shifted.name + "("), shifted.name + ": the let shown as " + shown3 + " is renamed:\n" + again);
		declared("a declared call renamed", "nodes[5].id", "who", "cleaned", [WHO, IF, LOG], ["  const cleaned = clean({ text: input.name });", IF, "    log({ message: `big ${cleaned}` })"]);
		declared("a declared list renamed", "nodes[2].id", "orders", "paid",
			["  const orders = page.body.filter(order => order.total >= input.minTotal)", "  let total = 0", "", SUM, FOR, ADD, "  }", WHO, IF, LOG, "  }", RETURN],
			["  const paid = page.body.filter(order => order.total >= input.minTotal)", "  let total = 0", "", SUM, "  for (const order of paid) {", ADD, "  }", WHO, IF, LOG, "  }",
				"  return { orders: paid, count: paid.length, total }"]);

		// a step deleted, moved (up, down, into another step, out of it), added, pasted
		local("a step deleted", { op: "delete", path: "nodes[6]" }, [IF, LOG, "  }"], []);
		local("a step deleted with its comment", { op: "delete", path: "nodes[4]" }, [SUM, FOR, ADD, "  }"], []);
		local("a child deleted", { op: "delete", path: "nodes[6].then[0]" }, [LOG], []);
		local("a step moved up", { op: "move", from: "nodes[5]", path: "nodes", index: 4 }, [SUM, FOR, ADD, "  }", WHO], [WHO, SUM, FOR, ADD, "  }"]);
		local("a step moved down with its comment", { op: "move", from: "nodes[4]", path: "nodes", index: 5 }, [SUM, FOR, ADD, "  }", WHO], [WHO, SUM, FOR, ADD, "  }"]);
		local("a step moved into another step", { op: "move", from: "nodes[5]", path: "nodes[5].then", index: 0 }, [WHO, IF], [IF, "  " + WHO]);
		local("a child moved out of its step", { op: "move", from: "nodes[6].then[0]", path: "nodes", index: 7 }, [LOG, "  }"], ["  }", LOG.substring(2)]);
		local("a step added between two steps", { op: "insert", path: "nodes", index: 6, value: logged }, [], ["  log({ message: total })"]);
		local("a step added at the end of a loop", { op: "append", path: "nodes[4].nodes", value: { block: "log", props: { message: "${current.id}" } } }, [], ["    log({ message: order.id })"]);
		var copied = node(name, orders, "nodes[6].then[0]");
		var pasted = api("authoringMutate", { target: "flow", name: name, flowSource: orders, surface: "virtual",
			transfer: { sourcePath: "nodes[6].then[0]", targetPath: "nodes[6]", position: "after", name: copied.name, traits: JSON.parse(copied.info).traits, value: JSON.parse(copied.definition) } });
		written("a step pasted after another", name, orders, pasted, "local", [], ["  log({ message: `big ${who}` })"]);

		// A step added without a place is the line before the statement return { … }, which stays as its author wrote it:
		// dropped from the palette or pasted on the Flow, appended or inserted without an index by an agent. The tree is
		// the one of the step inserted before the first field of the object.
		function atTheEnd(label, request, value, line) {
			var flow = author(), end = lineEnd(flow.source);
			var out = api(request.mutations ? "applyMutation" : "authoringMutate", Object.assign({ target: "flow", name: flow.name, flowSource: flow.source, surface: "virtual" }, request));
			var result = written(label, flow.name, flow.source, out, "local", [], [line]);
			check(result === flow.source.replace(RETURN, line + end + "\n" + RETURN), flow.name + ": " + label + " is the line before the return:\n" + result);
			// a pasted step takes a name of its own: its place is the one of its selection
			if (!value) return out;
			var inserted = api("applyMutation", { target: "flow", name: flow.name, definition: definitionOf(flow.name, flow.source), mutation: { op: "insert", path: "nodes", index: 7, value: value } });
			check(inserted.ok && shown(inserted.children) === read(flow.name, result), flow.name + ": " + label + " reads as the step inserted before the first field: " + brief(inserted) + "\n" + result);
			return out;
		}
		atTheEnd("a step appended", { mutations: [{ op: "append", path: "nodes", value: logged }] }, logged, "  log({ message: total })");
		atTheEnd("a step inserted without an index", { mutations: [{ op: "insert", path: "nodes", value: logged }] }, logged, "  log({ message: total })");
		var onFlow = atTheEnd("a block of the palette dropped on the Flow", { action: { id: entry("log").id, targetPath: "nodes", position: "inside" } }, entry("log").insert,
			'  log({ level: "info", logger: "context", message: "" })');
		check(onFlow.selectionMutationPath === "nodes[7]", name + ": the block dropped on the Flow is selected: " + onFlow.selectionMutationPath);
		var onFlowPasted = atTheEnd("a step pasted on the Flow", { transfer: { sourcePath: "nodes[6].then[0]", targetPath: "nodes", name: copied.name, traits: JSON.parse(copied.info).traits, value: JSON.parse(copied.definition) } },
			null, "  log({ message: `big ${who}` })");
		check(onFlowPasted.selectionMutationPath === "nodes[7]", name + ": the step pasted on the Flow is selected: " + onFlowPasted.selectionMutationPath);
		var two = author();
		var both = written("two steps appended together", two.name, two.source, api("applyMutation", { target: "flow", name: two.name, flowSource: two.source,
			mutations: [{ op: "append", path: "nodes", value: logged }, { op: "append", path: "nodes", value: { block: "log", props: { message: "end" } } }] }),
			"local", [], ["  log({ message: total })", '  log({ message: "end" })']);
		check(both === two.source.replace(RETURN, "  log({ message: total })" + lineEnd(text) + '\n  log({ message: "end" })' + lineEnd(text) + "\n" + RETURN), two.name + ": two steps appended are two lines before the return:\n" + both);

		// What has no place of its own in the text: the statement that holds it is written again, and it alone.
		statement("a property the call did not have", set("nodes[0].props.headers", { Accept: "application/json" }),
			["  const page = http.get({ url: `${config.base}/orders` })"], ['  const page = http.get({ url: `${config.base}/orders`, headers: { Accept: "application/json" } })']);
		statement("another value in place of a +=", set("nodes[4].nodes[0].props.value", "${current.amount}"), [ADD], ["    total = order.amount"]);
		// JavaScript has no label on a const: a name the text holds already is an attribute of its call
		statement("a declared call renamed to a name of the text", set("nodes[5].id", "order"), [WHO], ['  const who = clean({ $$id: "order", text: input.name })']);
		statement("a returned field deleted", { op: "delete", path: "nodes[8]" }, [RETURN], ["  return { orders: orders, total: total }"]);
		// a result field added without a place is one more field of the object returned
		statement("a result field appended", { op: "append", path: "nodes", value: { block: "set", props: { path: "result.who", value: "${local.who}" } } }, [RETURN],
			["  return { orders: orders, count: orders.length, total: total, who: who }"]);
		statement("a returned field made inactive", set("nodes[8].disabled", true), [RETURN], ["  result.orders = orders", "  // @disabled", "  result.count = orders.length", "  result.total = total", "  return"]);

		// What the rest of the text reads under its name: the whole source is written from the tree, as before.
		[
			["the name of a local read further", set("nodes[3].props.path", "local.sum")],
			["a declaration read further, deleted", { op: "delete", path: "nodes[5]" }],
			["a let renamed to a name of the text", set("nodes[3].id", "order")]
		].forEach(function (item) {
			var whole = from(author(), item[0], item[1], "whole").source;
			check(whole.indexOf("local.total = local.total + (current.amount)") < 0 && whole.indexOf("local.orders = ") > 0 && whole.indexOf(" clean") < 0, name + ": " + item[0] + " writes the tree:\n" + whole);
		});
	});

	// 3. A let renamed where the text reads it in every form: a condition, a template, a key of its name, a field written
	// by its name alone, a nested object, a condition in an object. A key, a string and a comment keep the old name.
	var tricky = 'const _flow = { sourceVersion: 3, inputs: { count: { type: "integer" } } }\n\nfunction Tricky({ input, config, result }) {\n' +
		'  let n = input.count\n  const label = n > 1 ? `${n} items` : "one"\n  const pair = { n, other: { n: n }, m: n ? n : 0 }\n  // n is the count\n  return { n, label: "n", pair }\n}\n';
	var everyForm = written("a let read in every form, renamed", "Tricky", tricky, api("applyMutation", { target: "flow", name: "Tricky", flowSource: tricky,
		mutation: { op: "replace", path: "nodes[0].id", value: "total" } }), "local");
	check(everyForm === tricky.replace("let n =", "let total =").replace("n > 1 ? `${n} items`", "total > 1 ? `${total} items`")
		.replace("{ n, other: { n: n }, m: n ? n : 0 }", "{ n: total, other: { n: total }, m: total ? total : 0 }").replace("return { n,", "return { n: total,"),
		"each read of the let takes its new name, and nothing else:\n" + everyForm);

	[
		'  const same = function n(x) { return x };\n  return { n, x: same(n) }',
		'  n: log({ message: n });\n  return { value: n }'
	].forEach(function (body) {
		var source = 'const _flow = { sourceVersion: 3 }\nfunction Scopes({ input, config, result }) {\n  const n = 2\n' + body + '\n}\n';
		var result = edited("a node named like a separate binding", "Scopes", source, { op: "replace", path: "nodes[0].id", value: "amount" }, "whole");
		check(/\bamount:\s*local\.n\s*=\s*2/.test(result) && !/function amount\(/.test(result),
			"the tree rename keeps the local destination and does not rename a function");
	});

	var legacy = 'const _flow = { sourceVersion: 3, inputs: { count: { type: "integer", default: 1 } } }\n' +
		'function Legacy({ input, config, result }) {\n  old: /* keep */ const n = 2\n  return { n }\n}\n';
	[
		{ op: "replace", path: "nodes[0].props.value", value: 3 },
		{ op: "replace", path: "nodes[0].id", value: "edited" },
		{ op: "replace", path: "flow.inputs.count.default", value: 4 }
	].forEach(function (mutation) {
		var source = edited("an edit to source with a labelled declaration", "Legacy", legacy, mutation, "whole");
		check(!/\b(?:old|edited):\s*(?:\/\*.*?\*\/\s*)?const\b/.test(source), "the whole render replaces the legacy declaration");
	});

	// A text of sourceVersion 2 is edited the same way where both versions read it alike: one rule changed is one line of
	// the comparison. A form that only version 2 has (try({ … })) is written again, as before.
	var rules = "const _flow = {\n  sourceVersion: 2,\n  inputs: { note: { type: \"string\" } },\n}\n\nfunction Rules({ input, config, result }) {\n" +
		"  local.note = typeof input.note === \"string\" ? input.note.trim() : \"\"\n  \n  if (!input.note) throw { code: \"EMPTY\", message: \"No note\" }\n" +
		"  // the length of the column\n  if (local.note.length > 500) {\n    throw { code: \"LONG\", message: \"Too long\" }\n  }\n  return { note: local.note, size: local.note.length }\n}\n";
	edited("a rule of a version 2 text", "Rules", rules, { op: "replace", path: "nodes[2].props.condition", value: "local.note.length > 1000" }, "local",
		["  if (local.note.length > 500) {"], ["  if (local.note.length > 1000) {"]);
	var rules2 = rules.replace("Rules(", "Rules2(");
	written("a step added to a version 2 text", "Rules2", rules2, api("applyMutation", { target: "flow", name: "Rules2", flowSource: rules2,
		mutation: { op: "append", path: "nodes", value: { block: "log", props: { message: "done" } } } }), "local",
		[], ["  log({ message: \"done\" })"]);
	var trying = rules.replace("Rules(", "Rules3(").replace("  return {", "  try({\n    $$$$try: function () {\n      log({ message: local.note })\n    },\n    $$$$catch: function () {\n      log({ message: \"failed\" })\n    },\n  })\n  return {");
	// (a version 2 text only: JavaScript has no try({ … }))
	var beside = JSON.parse(String(engine.applyMutation(JSON.stringify({ target: "flow", name: "Rules3", flowSource: trying,
		mutation: { op: "replace", path: "nodes[2].props.condition", value: "local.note.length > 1000" } }))));
	check(beside.ok && beside.sourceEdit === "whole" && beside.source.indexOf("local.note.length > 1000") > 0, "a rule beside a form of version 2 only: " + brief(beside));

	// 4. The places of the text are read for the edit only: the definition of a validation holds none.
	check(JSON.stringify(definitionOf("Replay", replay)).indexOf("__flowScriptAt") < 0, "the definition of a validation holds no place");

	// Force one sample's mutations to fail the syntax check and observe the measure's exit status.
	var root = engineDir.getParentFile();
	var measureRoot = new java.io.File(project, "measure");
	var fixture = new java.io.File(measureRoot, "node_modules/acorn/dist/acorn.js");
	var cases = JSON.parse(String(files.readFileToString(new java.io.File(root, "docs/flowscript-v3-rendering-cases.json"), "UTF-8"))).cases;
	var sample = cases.filter(function (item) { return item.id === "N-SET"; })[0];
	files.writeStringToFile(fixture, "exports.parse = function (code) { if (code !== " + JSON.stringify(sample.v3) +
		") throw new Error('forced syntax refusal'); };", "UTF-8");
	var command = new java.util.ArrayList();
	[new java.io.File(java.lang.System.getProperty("java.home"), "bin/java"), "-Djava.io.tmpdir=" + project,
		"-cp", java.lang.System.getProperty("java.class.path"), "org.mozilla.javascript.tools.shell.Main", "-version", "200",
		new java.io.File(root, "tools/flowscript-v3-local-edit-measure.js"), engineDir, "render:N-SET"].forEach(function (part) {
		command.add(new java.lang.String(String(part)));
	});
	var log = new java.io.File(measureRoot, "output.txt");
	var measure = new java.lang.ProcessBuilder(command).redirectErrorStream(true).redirectOutput(log);
	measure.environment().put("FLOW_FRONTBUILDER_RESOURCE_ROOT", String(measureRoot));
	var status = measure.start().waitFor();
	var output = String(files.readFileToString(log, "UTF-8"));
	check(status === 1 && /texts written that are not JavaScript \(acorn\): [1-9]/.test(output), "the measure fails on an Acorn refusal:\n" + output);

	print("flowscript-v3-local-edit: " + checks + " checks passed");
} finally {
	files.deleteQuietly(project);
}
