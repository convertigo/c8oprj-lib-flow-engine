// A person adds a block of the authoring palette to a Flow written in FlowScript v3: the palette value is a flat node
// (its default properties beside block, an implicit name), a v3 definition reads the properties under props, and the
// v3 writer accepts a text only when reading it gives back the definition. The value takes the read shape when the
// mutation is applied, for insert and append, at the root and in a slot, by applyMutation and by the action the
// Studio sends (authoringMutate). A v2 Flow keeps the value as given. In both, a block appended to a list that ends
// with a return goes before it, and a copied node pasted beside its original keeps an implicit name. In a v3 text the
// block is written at its place and the rest of the text stays as its author wrote it (its return result, and its
// return { … }: the block goes before the statement, not between the fields of the object and the return). Each v3
// text written is JavaScript.
var engineDir = new java.io.File(arguments.length ? arguments[0] : "_flow").getCanonicalFile();
var __flowEngineDir = String(engineDir.getAbsolutePath());
var __flowProjectDir = String(java.nio.file.Files.createTempDirectory("flow-v3-palette-insert-").toFile().getAbsolutePath());
var files = Packages.org.apache.commons.io.FileUtils;
// A block of the project with a property named as a generic slot (fields) and a default that is null.
files.writeStringToFile(new java.io.File(__flowProjectDir, "_flow/blocks/demo/pick.block.js"), [
	'const _meta = {',
	'  "sourceVersion": 2,',
	'  "description": "Picks fields of rows.",',
	'  "properties": {',
	'    "rows": { "type": "array" },',
	'    "fields": { "type": "array", "default": ["id"] },',
	'    "limit": { "type": "integer", "default": null },',
	'    "strict": { "type": "boolean", "default": false }',
	'  },',
	'  "outputs": { "out": { "type": "object", "properties": { "count": { "type": "integer" } } } }',
	'}',
	'function pick({ input, config, result }) {',
	'  return { count: input.fields.length }',
	'}',
	''
].join("\n"), "UTF-8");
var engine = eval(String(files.readFileToString(new java.io.File(engineDir, "Engine.js"), "UTF-8")));
// every v3 text written is JavaScript, as acorn parses it
load(new java.io.File(engineDir.getParentFile(), "tests/support/javascript-parser.js"));
var javascript = javascriptParser();
function api(name, request) {
	var out = JSON.parse(String(engine[name](JSON.stringify(request))));
	if (out.ok && typeof out.source === "string" && /sourceVersion: 3/.test(out.source) && /^(applyMutation|authoringMutate)$/.test(name)) {
		var error = javascript.error(out.source);
		check(error === null, "the text written is JavaScript (" + error + "):\n" + out.source);
	}
	return out;
}
function check(ok, message) { if (!ok) throw new Error(message); }
function brief(value) { return JSON.stringify(value).substring(0, 1500); }

function flowSource(name, version, body) {
	return "const _flow = { sourceVersion: " + version + " }\n\nfunction " + name + "({ input, config, result }) {\n" + body + "}\n";
}
function sourceOf(name, version, header, body) {
	return "const _flow = { sourceVersion: " + version + ", " + header + " }\n\nfunction " + name + "({ input, config, result }) {\n" + body + "}\n";
}
function mutate(name, source, mutation) {
	return api("applyMutation", { target: "flow", name: name, flowSource: source, includeTree: false, mutation: mutation });
}
// What the Studio sends for a palette entry dropped on a node of the tree.
function drop(name, source, id, targetPath, position, targetSlotId) {
	var action = { id: id, targetPath: targetPath, position: position || "inside" };
	if (targetSlotId) action.targetSlotId = targetSlotId;
	return api("authoringMutate", { target: "flow", name: name, flowSource: source, surface: "virtual", includeTree: false, action: action });
}
// The node the tree shows at a path, read from the written text.
function readNode(name, source, path) {
	var found = null;
	(function walk(nodes) {
		(nodes || []).forEach(function (node) {
			if (node.path === path && node.kind === "node") found = node;
			walk(node.children);
		});
	})(api("describeTree", { target: "flow", name: name, flowSource: source }).children);
	return found && Object.assign({}, found, { definition: JSON.parse(found.definition) });
}
// What the Studio sends to paste a copied node: its path, and the definition and the traits the tree shows for it.
function paste(name, source, sourcePath, targetPath, position) {
	var copied = readNode(name, source, sourcePath);
	var transfer = { sourcePath: sourcePath, targetPath: targetPath, name: copied.name, traits: JSON.parse(copied.info).traits, value: copied.definition };
	if (position) transfer.position = position;
	return api("authoringMutate", { target: "flow", name: name, flowSource: source, surface: "virtual", includeTree: false, transfer: transfer });
}
function written(label, out, lines) {
	check(out.ok && /sourceVersion: 3/.test(out.source), label + " is written in v3: " + brief(out));
	lines.forEach(function (line) { check(out.source.indexOf(line) >= 0, label + " writes " + JSON.stringify(line) + ":\n" + out.source); });
	return out.source;
}

// The source of a Flow created in the Studio.
var born = flowSource("Born", 3, "  return result\n");
var palette = api("authoringPalette", { target: "flow", name: "Born", flowSource: born });
check(palette.ok && palette.items.length > 100, "the palette of a v3 Flow: " + brief(palette));
function entry(block) {
	var found = palette.items.filter(function (item) { return item.id === "flow.block." + block; })[0];
	check(found && found.insert && found.insert.block === block, "palette entry of " + block);
	return found;
}
["log", "set", "if", "forEach", "try", "http.get", "http.request"].forEach(function (block) {
	check(!entry(block).insert.props && Object.keys(entry(block).insert).length > 3, block + " comes flat, with default properties: " + brief(entry(block).insert));
});
check(Object.keys(entry("cache.preventStore").insert).sort().join() === "__flowImplicitId,block,id", "cache.preventStore has no default property");
check(JSON.stringify(entry("demo.pick").insert.fields) === '["id"]' && entry("demo.pick").insert.limit === null, "the block of the project comes flat: " + brief(entry("demo.pick").insert));

// Every block of the palette, at the root: insert with the palette value, append with the definition of the
// prototype (before the return of the Flow, a return after it), and the Studio action. The text read back shows the
// block at its place with its default properties.
// The Studio action takes them all: it gives a text to a comment and a destination to a value (palette-step-to-fill.js).
// Given as they are, two blocks stay out: a comment without text, and a list.sort without a destination, a statement
// the v3 reader refuses.
var refused = {}, inserted = 0;
palette.items.forEach(function (item) {
	var block = item.insert.block, prototype = JSON.parse(item.virtualPrototype.definition);
	[
		{ way: "insert", path: "nodes[0]", out: mutate("Born", born, { op: "insert", path: "nodes", index: 0, value: item.insert }) },
		{ way: "append", path: block === "return" ? "nodes[1]" : "nodes[0]", out: mutate("Born", born, { op: "append", path: "nodes", value: prototype }) },
		{ way: "action", path: "nodes[0]", out: drop("Born", born, item.id, "nodes[0]", "before") }
	].forEach(function (attempt) {
		var label = block + " " + attempt.way, out = attempt.out;
		if (!out.ok) {
			var code = String(out.error && out.error.code);
			check(attempt.way !== "action", label + " is accepted: " + brief(out));
			check(refused[block] === undefined || refused[block] === code, label + " is refused as the other ways: " + brief(out));
			refused[block] = code;
			return;
		}
		check(attempt.way === "action" || refused[block] === undefined, label + " is accepted as the other ways");
		check(/sourceVersion: 3/.test(out.source), label + " stays v3:\n" + out.source);
		var node = readNode("Born", out.source, attempt.path);
		check(node && node.type === block, label + " is read back at " + attempt.path + ": " + brief(node) + "\n" + out.source);
		var props = node.definition.props || {}, defaults = JSON.parse(node.info).propertyDefaults || {};
		Object.keys(prototype).forEach(function (key) {
			if (key === "id" || key === "__flowImplicitId" || key === "block") return;
			// a property left at its runtime default is not written (return, try, while): the tree gives the default
			var read = props[key] !== undefined ? props[key] : defaults[key];
			check(read !== undefined && (prototype[key] !== null && typeof prototype[key] === "object" ? JSON.stringify(read) === JSON.stringify(prototype[key]) : String(read) === String(prototype[key])),
				label + " keeps " + key + " = " + JSON.stringify(prototype[key]) + ": " + brief(node.definition) + "\n" + out.source);
		});
		inserted++;
	});
});
check(JSON.stringify(Object.keys(refused).sort().map(function (block) { return [block, refused[block]]; })) === JSON.stringify([
	["comment", "FLOWSCRIPT_V3_RENDER_CHANGED_PROGRAM"], ["list.sort", "FLOWSCRIPT_V3_RENDER_CHANGED_PROGRAM"]
]), "the blocks of the palette a v3 Flow cannot receive yet: " + JSON.stringify(refused));
check(inserted === 3 * palette.items.length - 4, "every other block is inserted by the three ways: " + inserted + " of " + palette.items.length + " blocks");

// The text of the usual blocks, with their default properties. A default that is an expression (true, 60000, null)
// is written as one, and a property named as a generic slot (fields) is a property. A block with slots and no child
// is a call.
var logLine = 'log({ level: "info", logger: "context", message: "" })';
[
	["log", "  " + logLine + "\n  return result\n"],
	["set", '  result.value = ""\n  return result\n'],
	["if", "  flow.if({ condition: true })\n  return result\n"],
	["forEach", "  flow.forEach({ items: local.items })\n  return result\n"],
	["try", '  flow.try({ error: "local.error" })\n  return result\n'],
	["http.get", '  http.get({ allowFileUrl: false, url: "" })\n  return result\n'],
	["http.request", '    connectTimeoutMs: 60000,\n    readTimeoutMs: 60000,\n    cookies: "context",\n  })\n  return result\n'],
	["text.lines", "  text.lines({ text: local.text, trim: true, skipEmpty: true })\n  return result\n"],
	["cache.preventStore", "  cache.preventStore({})\n  return result\n"],
	["demo.pick", '  demo.pick({ limit: null, strict: false, fields: ["id"] })\n  return result\n']
].forEach(function (expected) {
	written(expected[0] + " at the root", mutate("Born", born, { op: "insert", path: "nodes", index: 0, value: entry(expected[0]).insert }), [expected[1]]);
});

// A block added to a list that ends with a return goes before it, where it runs: dropped on the Flow, appended, or
// inserted without an index, at the root and in a slot. A return is added after it, an index says the place, and a
// list without a return receives the block at its end.
var onFlow = drop("Born", born, entry("log").id, "nodes");
written("log dropped on the Flow", onFlow, ["{\n  " + logLine + "\n  return result\n}\n"]);
check(onFlow.selectionMutationPath === "nodes[0]", "the block dropped on the Flow is selected: " + brief(onFlow.selectionMutationPath));
written("set appended", mutate("Born", born, { op: "append", path: "nodes", value: entry("set").insert }), ['{\n  result.value = ""\n  return result\n}\n']);
written("set inserted without an index", mutate("Born", born, { op: "insert", path: "nodes", value: entry("set").insert }), ['{\n  result.value = ""\n  return result\n}\n']);
written("return appended", mutate("Born", born, { op: "append", path: "nodes", value: entry("return").insert }), ["{\n  return result\n  return\n}\n"]);
written("log inserted after the return", mutate("Born", born, { op: "insert", path: "nodes", index: 1, value: entry("log").insert }), ["{\n  return result\n  " + logLine + "\n}\n"]);
var afterReturn = drop("Born", born, entry("log").id, "nodes[0]", "after");
written("log dropped after the return", afterReturn, ["{\n  return result\n  " + logLine + "\n}\n"]);
check(afterReturn.selectionMutationPath === "nodes[1]", "the block dropped after the return is selected: " + brief(afterReturn.selectionMutationPath));
var early = flowSource("Early", 3, "  if (input.on) {\n    result.on = true\n    return result\n  }\n  result.on = false\n");
written("log appended in a Then that ends with a return", mutate("Early", early, { op: "append", path: "nodes[0].then", value: entry("log").insert }),
	["    result.on = true\n    " + logLine + "\n    return result\n  }\n  result.on = false\n}\n"]);
written("log dropped on a Then that ends with a return", drop("Early", early, entry("log").id, "nodes[0].then"),
	["    result.on = true\n    " + logLine + "\n    return result\n  }\n  result.on = false\n}\n"]);
written("log appended to a list without a return", mutate("Early", early, { op: "append", path: "nodes", value: entry("log").insert }), ["  result.on = false\n  " + logLine + "\n}\n"]);

// The statement return { … } of a v3 text is read as the fields of the object and the return. A block added without
// a place goes before the statement, written as its author wrote it: dropped or pasted on the Flow, appended or
// inserted without an index, at the root and in a slot. An assignment of a result field is one more field of the
// object, a return is added after the statement, and an index says the place.
var objectBody = '  log({ message: "a" })\n  if (input.on) {\n    // nothing more\n    return { on: true, n: 0 }\n  }\n  const n = 2\n  return { on: false, n }\n';
function returned(name) { return sourceOf(name, 3, 'inputs: { on: { type: "boolean" } }', objectBody); }
function beforeObject(label, out, selection) {
	check(out.ok && out.sourceEdit === "local" && out.source === returned("Returned").replace("  return { on: false, n }\n", "  " + label[1] + "\n  return { on: false, n }\n"),
		label[0] + " is the line before the return { … } of the Flow: " + brief(out));
	check(selection === undefined || out.selectionMutationPath === selection, label[0] + " is selected: " + brief(out.selectionMutationPath));
}
beforeObject(["log dropped on a Flow that returns an object", logLine], drop("Returned", returned("Returned"), entry("log").id, "nodes"), "nodes[3]");
beforeObject(["log appended to a Flow that returns an object", logLine], mutate("Returned", returned("Returned"), { op: "append", path: "nodes", value: entry("log").insert }));
beforeObject(["log inserted without an index in a Flow that returns an object", logLine], mutate("Returned", returned("Returned"), { op: "insert", path: "nodes", value: entry("log").insert }));
beforeObject(["log pasted on a Flow that returns an object", 'log({ message: "a" })'], paste("Returned", returned("Returned"), "nodes[0]", "nodes"), "nodes[3]");
var inThen = "  if (input.on) {\n    " + logLine + "\n    // nothing more\n    return { on: true, n: 0 }\n  }\n  const n = 2\n  return { on: false, n }\n}\n";
written("log appended in a Then that returns an object", mutate("Returned", returned("Returned"), { op: "append", path: "nodes[1].then", value: entry("log").insert }), [inThen]);
var onThen = drop("Returned", returned("Returned"), entry("log").id, "nodes[1].then");
written("log dropped on a Then that returns an object", onThen, [inThen]);
check(onThen.selectionMutationPath === "nodes[1].then[0]", "the block dropped on the Then is selected: " + brief(onThen.selectionMutationPath));
written("set appended to a Flow that returns an object", mutate("Returned", returned("Returned"), { op: "append", path: "nodes", value: entry("set").insert }),
	['  const n = 2\n  return { on: false, n: n, value: "" }\n}\n', "    return { on: true, n: 0 }\n"]);
written("return appended to a Flow that returns an object", mutate("Returned", returned("Returned"), { op: "append", path: "nodes", value: entry("return").insert }), ["  return { on: false, n }\n  return\n}\n"]);
written("log inserted between the fields of the object and the return", mutate("Returned", returned("Returned"), { op: "insert", path: "nodes", index: 5, value: entry("log").insert }),
	["  result.on = false\n  result.n = n\n  " + logLine + "\n  return\n}\n"]);

// As a person does in the Studio, each step from the text of the previous one: an if on the Flow, a log in
// its Then (the palette of the selected node gives the slot) and a second one, a third log before the if, a loop
// and two assignments in it, a try, a request in it and a block without property in its Catch (a try without Catch
// is a call). A second block of a kind keeps an implicit name: no label is written.
function slotOf(source, focusPath, block, slotId) {
	var items = api("authoringPalette", { target: "flow", name: "Built", flowSource: source, focusPath: focusPath }).items.filter(function (item) {
		return item.id === "flow.block." + block && (item.targetSlot || {}).id === slotId;
	});
	check(items.length === 1, block + " is offered in " + focusPath + " / " + slotId + ": " + items.length);
	return items[0].targetSlot.id;
}
function build(label, block, targetPath, position, slotId, lines) {
	var out = drop("Built", step, entry(block).id, targetPath, position, slotId && slotOf(step, targetPath, block, slotId));
	step = written(label, out, lines);
	return out;
}
var step = flowSource("Built", 3, "  return result\n");
build("if on the Flow", "if", "nodes", "inside", "", ["{\n  flow.if({ condition: true })\n  return result\n}\n"]);
build("log in the Then of the if", "log", "nodes[0]", "inside", "then", ["  if (true) {\n    " + logLine + "\n  }\n  return result\n"]);
build("second log in the Then", "log", "nodes[0].then", "inside", "", ["  if (true) {\n    " + logLine + "\n    " + logLine + "\n  }\n  return result\n"]);
build("third log before the if", "log", "nodes[0]", "before", "", ["{\n  " + logLine + "\n  if (true) {\n"]);
build("loop after the if", "forEach", "nodes[1]", "after", "", ["  }\n  flow.forEach({ items: local.items })\n  return result\n"]);
build("assignment in the loop", "set", "nodes[2]", "inside", "", ['  for (const item of local.items) {\n    result.value = ""\n  }\n  return result\n']);
build("second assignment in the loop", "set", "nodes[2].nodes[0]", "after", "", ['  for (const item of local.items) {\n    result.value = ""\n    result.value = ""\n  }\n  return result\n']);
build("try after the loop", "try", "nodes[2]", "after", "", ['  }\n  flow.try({ error: "local.error" })\n  return result\n']);
build("request in the try", "http.get", "nodes[3]", "inside", "try",
	['  flow.try({\n    error: "local.error",\n    $$try: function () {\n      local.get = http.get({ allowFileUrl: false, url: "" })\n    },\n  })\n  return result\n']);
var last = build("block without property in the Catch", "cache.preventStore", "nodes[3]", "inside", "catch",
	['  try {\n    local.get = http.get({ allowFileUrl: false, url: "" })\n  } catch (error) {\n    cache.preventStore({})\n  }\n  return result\n']);
check(last.selectionMutationPath === "nodes[3].catch[0]", "the new block is selected: " + brief(last.selectionMutationPath));
check(readNode("Built", step, "nodes[0]").definition.props.level === "info" && readNode("Built", step, "nodes[1].then[1]").type === "log"
	&& readNode("Built", step, "nodes[2].nodes[1]").definition.props.path === "result.value" && readNode("Built", step, "nodes[3]").type === "try"
	&& readNode("Built", step, "nodes[3].try[0]").type === "http.get" && readNode("Built", step, "nodes[3].catch[0]").type === "cache.preventStore",
	"the tree read back shows each block in its slot:\n" + step);
check(!/^\s*\w+: /m.test(step.substring(step.indexOf("function Built"))), "no label is written:\n" + step);

// In the slots of a Flow already written: insert and append by their path, the action on a slot or beside a child.
var nested = 'const _flow = { sourceVersion: 3, inputs: { items: { type: "array" }, on: { type: "boolean" } } }\n\n' +
	'function Nested({ input, config, result }) {\n' +
	'  if (input.on) {\n    result.on = true\n  } else {\n    result.on = false\n  }\n' +
	'  for (const item of input.items) {\n    result.last = item\n  }\n' +
	'  try {\n    result.tried = true\n  } catch (error) {\n    result.failed = true\n  }\n' +
	'  return result\n}\n';
function inNested(label, mutation, lines) { return written(label, mutate("Nested", nested, mutation), lines); }
inNested("append in a Then", { op: "append", path: "nodes[0].then", value: entry("log").insert }, ["    result.on = true\n    " + logLine + "\n  } else {"]);
inNested("insert in an Else", { op: "insert", path: "nodes[0].else", index: 0, value: entry("set").insert }, ['  } else {\n    result.value = ""\n    result.on = false\n  }']);
inNested("insert in a loop", { op: "insert", path: "nodes[1].nodes", index: 0, value: entry("http.get").insert },
	['  for (const item of input.items) {\n    http.get({ allowFileUrl: false, url: "" })\n    result.last = item\n  }']);
inNested("append in a Try", { op: "append", path: "nodes[2].try", value: entry("if").insert }, ["    result.tried = true\n    flow.if({ condition: true })\n  } catch (error) {"]);
inNested("append in a Catch", { op: "append", path: "nodes[2].catch", value: entry("forEach").insert }, ["    result.failed = true\n    flow.forEach({ items: local.items })\n  }"]);
written("action on a Then", drop("Nested", nested, entry("try").id, "nodes[0].then"), ['    result.on = true\n    flow.try({ error: "local.error" })\n  } else {']);
written("action on a loop", drop("Nested", nested, entry("log").id, "nodes[1]"), ["    result.last = item\n    " + logLine + "\n  }"]);
written("action before a child of a loop", drop("Nested", nested, entry("set").id, "nodes[1].nodes[0]", "before"), ['  for (const item of input.items) {\n    result.value = ""\n    result.last = item\n  }']);
var inCatch = drop("Nested", nested, entry("cache.preventStore").id, "nodes[2].catch");
written("action on a Catch", inCatch, ["    result.failed = true\n    cache.preventStore({})\n  }"]);
check(inCatch.selectionMutationPath === "nodes[2].catch[1]" && readNode("Nested", inCatch.source, "nodes[2].catch[1]").type === "cache.preventStore",
	"the new block is selected and read back: " + brief(inCatch.selectionMutationPath));

// The Flow with its new blocks runs (log needs the logger of a server).
var runnable = written("text.lines after an assignment", mutate("Born", mutate("Born", born, { op: "insert", path: "nodes", index: 0, value: entry("set").insert }).source,
	{ op: "insert", path: "nodes", index: 1, value: entry("text.lines").insert }), ['  result.value = ""\n  text.lines({ text: local.text, trim: true, skipEmpty: true })\n  return result\n']);
var run = api("flowCodeRun", { name: "Born", code: runnable, input: {}, includeTrace: false });
check(run.ok && run.result.value === "", "the edited Flow runs: " + brief(run));

// A client that writes a node flat, its children too, gets the same text. Under props as well, a boolean, a number
// or null given to an expression property becomes its text.
inNested("flat node with a flat child", { op: "append", path: "nodes[1].nodes", value: { block: "if", condition: "input.on", then: [{ block: "log", level: "warn", message: "on" }] } },
	['    result.last = item\n    if (input.on) {\n      log({ level: "warn", message: "on" })\n    }\n  }']);
inNested("node with props", { op: "insert", path: "nodes", index: 0, value: { block: "log", props: { message: "start" } } }, ['  log({ message: "start" })\n  if (input.on) {']);
inNested("typed values under props", { op: "insert", path: "nodes", index: 0, value: { block: "text.lines", props: { text: "${input.text}", trim: false, skipEmpty: null } } },
	["  text.lines({ text: input.text, trim: false, skipEmpty: null })\n  if (input.on) {"]);
inNested("null given flat", { op: "insert", path: "nodes", index: 0, value: { block: "demo.pick", out: "local.picked", rows: "input.items", fields: ["id", "name"], limit: null, strict: true } },
	['  local.picked = demo.pick({ rows: input.items, limit: null, strict: true, fields: ["id", "name"] })\n  if (input.on) {']);
// A call of a helper of the Flow is a node as another, in the Flow and in a helper.
var helped = "const _flow = { sourceVersion: 3 }\n\nfunction double({ value, on }) {\n  return value * 2\n}\n\n" +
	"function Helped({ input, config, result }) {\n  result.a = double({ value: 2, on: true })\n  return result\n}\n";
written("flat call of a helper", mutate("Helped", helped, { op: "append", path: "nodes", value: { block: "double", out: "local.b", value: 4, on: false } }),
	["  result.a = double({ value: 2, on: true })\n  local.b = double({ value: 4, on: false })\n  return result\n}\n"]);
written("log appended in a helper", mutate("Helped", helped, { op: "append", path: "helpers[0].nodes", value: entry("log").insert }),
	["function double({ value, on }) {\n  " + logLine + "\n  return value * 2\n}\n"]);
// What is not a node stays as given, whatever its keys: a business value under props, a value of the header.
written("business item", mutate("Rows", flowSource("Rows", 3, '  result.rows = [{ id: 1, block: "A", level: 1 }]\n  return result\n'), { op: "append", path: "nodes[0].props.value", value: { id: 2, block: "B", level: 2 } }),
	['  result.rows = [{ id: 1, block: "A", level: 1 }, { id: 2, block: "B", level: 2 }]\n']);
var header = sourceOf("Header", 3, 'config: { rows: [{ id: 1, block: "A", level: 1 }] }, inputs: { rows: { type: "array", default: [{ id: 1, block: "A", level: 1 }] } }', "  return result\n");
written("item of the configuration", mutate("Header", header, { op: "append", path: "flow.config.rows", value: { id: 2, block: "B", level: 2 } }),
	['config: { rows: [{ id: 1, block: "A", level: 1 }, { id: 2, block: "B", level: 2 }] }']);
written("item of the default of an input", mutate("Header", header, { op: "append", path: "flow.inputs.rows.default", value: { id: 2, block: "B", level: 2 } }),
	['default: [{ id: 1, block: "A", level: 1 }, { id: 2, block: "B", level: 2 }]']);
// A moved node is read from the source, already in the read shape.
inNested("move", { op: "move", from: "nodes[2].try[0]", path: "nodes[0].then", index: 0 }, ["  if (input.on) {\n    result.tried = true\n    result.on = true\n  } else {"]);

// A copied node is pasted as the Studio does, with the definition the tree shows: beside its original, it keeps an
// implicit name and no label is written, on the Flow, after and before itself, and again from the text obtained. A
// label a person wrote gives a label.
function copied(name) { return flowSource(name, 3, '  log({ message: "a" })\n  fetch: http.get({ url: "https://example.org" })\n  return result\n'); }
var twice = '  log({ message: "a" })\n  log({ message: "a" })\n  fetch: http.get({ url: "https://example.org" })\n  return result\n}\n';
check(readNode("OnFlow", copied("OnFlow"), "nodes[0]").definition.__flowImplicitId === undefined, "the tree shows a definition without the mark of an implicit name");
var pasted = paste("OnFlow", copied("OnFlow"), "nodes[0]", "nodes");
written("log pasted on the Flow", pasted, ['  fetch: http.get({ url: "https://example.org" })\n  log({ message: "a" })\n  return result\n}\n']);
check(pasted.selectionMutationPath === "nodes[2]", "the pasted node is selected: " + brief(pasted.selectionMutationPath));
written("log pasted after itself", paste("After", copied("After"), "nodes[0]", "nodes[0]", "after"), ["{\n" + twice]);
var before = paste("Before", copied("Before"), "nodes[0]", "nodes[0]", "before");
written("log pasted before itself", before, ["{\n" + twice]);
written("log pasted again", paste("Before", before.source, "nodes[0]", "nodes[1]", "after"), ['{\n  log({ message: "a" })\n' + twice]);
written("labelled node pasted after itself", paste("Label", copied("Label"), "nodes[1]", "nodes[1]", "after"),
	['  fetch: http.get({ url: "https://example.org" })\n  fetch2: http.get({ url: "https://example.org" })\n  return result\n}\n']);

// A v2 Flow keeps the value as given: it is written as the same call as before, now before the return of the Flow,
// and a second block of a kind, dropped from the palette or pasted, takes a label.
var legacy = flowSource("Legacy", 2, "  return result\n");
[
	["log", "{\n  " + logLine + "\n  return result\n}\n"],
	["set", '{\n  set({ path: "result.value", value: "" })\n  return result\n}\n'],
	["if", "{\n  if({ condition: true })\n  return result\n}\n"],
	["text.lines", "{\n  text.lines({ text: local.text, trim: true, skipEmpty: true })\n  return result\n}\n"]
].forEach(function (expected) {
	var out = mutate("Legacy", legacy, { op: "append", path: "nodes", value: entry(expected[0]).insert });
	check(out.ok && /sourceVersion: 2/.test(out.source) && out.source.indexOf(expected[1]) >= 0, "v2 " + expected[0] + " is written as before: " + brief(out));
	var dropped = drop("Legacy", legacy, entry(expected[0]).id, "nodes", "inside");
	check(dropped.ok && dropped.source === out.source, "v2 " + expected[0] + " by the Studio action is written as before: " + brief(dropped));
});
var relabelled = drop("Labels", flowSource("Labels", 2, '  log({ message: "a" })\n  return result\n'), entry("log").id, "nodes[0]", "after");
check(relabelled.ok && relabelled.source.indexOf('  log({ message: "a" })\n  log2: ' + logLine + "\n  return result\n") >= 0, "v2 second log is written as before: " + brief(relabelled));
// The return { … } of a v2 text keeps the block where it was: after the fields of the object, before the return.
var legacyObject = sourceOf("LegacyObject", 2, 'inputs: { on: { type: "boolean" } }',
	'  if({ condition: input.on, $$then: function () {\n    return { on: true, n: 0 }\n  } })\n  set({ path: "local.n", value: 2 })\n  return { on: false, n: local.n }\n');
var legacyEnd = "  local.n = 2\n  result.on = false\n  result.n = local.n\n  " + logLine + "\n  return result\n}\n";
var legacyAppended = mutate("LegacyObject", legacyObject, { op: "append", path: "nodes", value: entry("log").insert });
check(legacyAppended.ok && legacyAppended.sourceEdit === "whole" && /sourceVersion: 2/.test(legacyAppended.source) && legacyAppended.source.indexOf(legacyEnd) >= 0,
	"v2 log appended to a Flow that returns an object is written as before: " + brief(legacyAppended));
var legacyDropped = drop("LegacyObject", legacyObject, entry("log").id, "nodes");
check(legacyDropped.ok && legacyDropped.source === legacyAppended.source && legacyDropped.selectionMutationPath === "nodes[4]", "v2 log dropped on a Flow that returns an object is written as before: " + brief(legacyDropped));
var legacyThen = mutate("LegacyObject", legacyObject, { op: "append", path: "nodes[0].then", value: entry("log").insert });
check(legacyThen.ok && legacyThen.source.indexOf("  if (input.on) {\n    result.on = true\n    result.n = 0\n    " + logLine + "\n    return result\n  }\n") >= 0,
	"v2 log appended in a Then that returns an object is written as before: " + brief(legacyThen));
var legacyPaste = paste("LegacyPaste", flowSource("LegacyPaste", 2, '  log({ message: "a" })\n  return result\n'), "nodes[0]", "nodes");
check(legacyPaste.ok && legacyPaste.source.indexOf('{\n  log({ message: "a" })\n  log2: log({ message: "a" })\n  return result\n}\n') >= 0, "v2 pasted log is written as before, before the return: " + brief(legacyPaste));
check(mutate("LegacyHeader", sourceOf("LegacyHeader", 2, 'config: { rows: [] }', "  return result\n"), { op: "append", path: "flow.config.rows", value: { id: 2, block: "B", level: 2 } })
	.source.indexOf('config: { rows: [{ id: 2, block: "B", level: 2 }] }') >= 0, "v2 item of the configuration");
print("flowscript-v3-palette-insert OK");
