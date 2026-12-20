// A person changes one step of a Flow written by hand in FlowScript v3, from the tree or the Properties panel of the
// Studio. The mutation is written in the text where its author wrote what changed, in the names of its author, and
// every other line stays as it is, byte for byte: the header, the comments, the blank lines, the const and let names,
// the name of an arrow parameter, a +=, the return { … }, the imports and their aliases, the line ends (CRLF).
// The answer says what was written (sourceEdit): "local" (the text of the property, of the comment or of the name, or
// the statement removed, added or moved), "statement" (the statement that holds the change, written again) or "whole"
// (the whole source written from the tree, when neither reads back as the mutated tree).
// Each case gives the lines that change, and the text obtained reads as the tree of the mutation applied to the tree.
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
	function api(name, request) { return JSON.parse(String(engine[name](JSON.stringify(request)))); }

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

	// 1. The Flow of the report: the value of result.count, changed in the Properties panel.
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

	// A block of the palette. Before a step, it is a new line. Dropped on the Flow, it goes before its return, after the
	// result fields: the statement of the return is written again, as an object while it holds only result fields, and
	// as result fields and a return when it holds another step.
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
	dropped("a block dropped before a step", "http.get", "nodes[1]", "before", "local", [], ['  http.get({ allowFileUrl: false, url: "" })']);
	dropped("an assignment dropped on the Flow", "set", "nodes", "inside", "statement", ["  return { orders, count: orders.length }"], ['  return { orders: orders, count: orders.length, value: "" }']);
	dropped("a block dropped on the Flow", "log", "nodes", "inside", "statement", ["  return { orders, count: orders.length }"],
		["  result.orders = orders", "  result.count = orders.length", '  log({ level: "info", logger: "context", message: "" })', "  return"]);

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

		// What has no place of its own in the text: the statement that holds it is written again, and it alone.
		statement("a property the call did not have", set("nodes[0].props.headers", { Accept: "application/json" }),
			["  const page = http.get({ url: `${config.base}/orders` })"], ['  const page = http.get({ url: `${config.base}/orders`, headers: { Accept: "application/json" } })']);
		statement("another value in place of a +=", set("nodes[4].nodes[0].props.value", "${current.amount}"), [ADD], ["    total = order.amount"]);
		// JavaScript has no label on a const: the name of the step is an attribute of its call
		statement("a declared call renamed", set("nodes[5].id", "cleaned"), [WHO], ['  const who = clean({ $$id: "cleaned", text: input.name })']);
		statement("a returned field deleted", { op: "delete", path: "nodes[8]" }, [RETURN], ["  return { orders: orders, total: total }"]);
		statement("a returned field made inactive", set("nodes[8].disabled", true), [RETURN], ["  result.orders = orders", "  // @disabled", "  result.count = orders.length", "  result.total = total", "  return"]);

		// What the rest of the text reads under its name: the whole source is written from the tree, as before.
		[
			["the name of a local read further", set("nodes[3].props.path", "local.sum")],
			["a declaration read further, deleted", { op: "delete", path: "nodes[5]" }],
			["a let renamed", set("nodes[3].id", "start")]
		].forEach(function (item) {
			var whole = from(author(), item[0], item[1], "whole").source;
			check(whole.indexOf("local.total = local.total + (current.amount)") < 0 && whole.indexOf("local.orders = ") > 0 && whole.indexOf(" clean") < 0, name + ": " + item[0] + " writes the tree:\n" + whole);
		});
	});

	// 3. The places of the text are read for the edit only: the definition of a validation holds none.
	check(JSON.stringify(definitionOf("Replay", replay)).indexOf("__flowScriptAt") < 0, "the definition of a validation holds no place");

	print("flowscript-v3-local-edit: " + checks + " checks passed");
} finally {
	files.deleteQuietly(project);
}
