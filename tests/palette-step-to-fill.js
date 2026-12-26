// What a person gets when they add a step from the palette: its value goes to a variable of its name, which the next
// step proposes, and a property the step cannot do without is told on it until it is filled in.
var engineDir = new java.io.File(arguments.length ? arguments[0] : "_flow").getCanonicalFile();
var __flowEngineDir = String(engineDir.getAbsolutePath());
var __flowProjectDir = String(java.nio.file.Files.createTempDirectory("flow-palette-to-fill-").toFile().getAbsolutePath());
var files = Packages.org.apache.commons.io.FileUtils;
files.writeStringToFile(new java.io.File(__flowProjectDir, "_flow/fragments/audit.fragment.yaml"), "nodes: []\n", "UTF-8");
files.writeStringToFile(new java.io.File(__flowProjectDir, "_flow/engine.yaml"),
	["version: 1", "config:", "  data:", "    sources:", "      orders: { table: ORDERS, url: hidden }", "      clients: { table: CLIENTS }",
	"  sql:", "    queries:", "      late: { sql: hidden, parameters: [{ name: today, type: date }, { name: owner, type: string }] }", ""].join("\n"), "UTF-8");
files.writeStringToFile(new java.io.File(__flowProjectDir, "_flow/blocks/demo/rows.block.js"), [
	'const _meta = { "sourceVersion": 2, "version": 1, "description": "Rows of a source.", "runtime": "rhino", "properties": {',
	'  "source": { "label": "Source", "kind": "template", "type": "string", "choices": "config.data.sources", "description": "Source." },',
	'  "other": { "label": "Other", "kind": "value", "type": "string", "choices": "config.data.sources", "description": "Source." },',
	'  "query": { "label": "Query", "kind": "template", "type": "string", "choices": "config.sql.queries", "description": "Query." },',
	'  "parameters": { "label": "Parameters", "kind": "expression", "type": "object", "sourceProperty": "query", "description": "Values." },',
	'  "entity": { "label": "Entity", "kind": "template", "type": "string", "choices": "entities", "description": "Entity." },',
	'  "key": { "label": "Key", "kind": "expression", "type": "object", "current": "key", "sourceProperty": "entity", "description": "Key." },',
	'  "values": { "label": "Values", "kind": "expression", "type": "object", "current": "item", "sourceProperty": "entity", "description": "Values." },',
	'  "options": { "label": "Options", "kind": "expression", "type": "object", "description": "Options.",',
	'    "properties": { "limit": { "type": "integer" }, "orderBy": { "type": "string", "current": "item", "sourceProperty": "entity" } } },',
	'  "missing": { "label": "Missing", "kind": "template", "type": "string", "choices": "config.data.nothing", "description": "Source." }',
	'}, "outputs": { "out": { "type": "array" } } };', "(function () { return { run: function () { return []; } }; }())", ""].join("\n"), "UTF-8");
var engine = eval(String(files.readFileToString(new java.io.File(engineDir, "Engine.js"), "UTF-8")));
var checks = 0;
function same(actual, expected, message) { checks++; if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(message + ": " + JSON.stringify(actual)); }
function api(name, request) { return JSON.parse(String(engine[name](JSON.stringify(Object.assign({ target: "flow", name: "Steps" }, request))))); }
function source(body, version) { return "const _flow = { sourceVersion: " + (version || 3) + " }\n\nfunction Steps({ input, config, result }) {\n" + body + "}\n"; }
function add(text, block, targetPath) {
	var out = api("authoringMutate", { flowSource: text, surface: "virtual", includeTree: false, action: { id: "flow.block." + block, targetPath: targetPath || "nodes", position: "inside" } });
	if (!out.ok) throw new Error(block + " is not added: " + JSON.stringify(out.error));
	return out.source;
}
function body(text) { return text.substring(text.indexOf("{\n", text.indexOf("function Steps")) + 2, text.lastIndexOf("}")); }

same(body(add(source(""), "json.parse")), "  local.parse = JSON.parse(local.text)\n", "the value of a step has a variable");
same(body(add(source("  local.parse = 1\n"), "json.parse")), "  local.parse = 1\n  local.parse2 = JSON.parse(local.text)\n", "a variable already used is left alone");
same(body(add(source("  result.a = local.parse.b\n"), "json.parse")).indexOf("local.parse2 = ") > 0, true, "so is a variable only read");
same(body(add(source(""), "log")).indexOf("local."), -1, "a step without a value has no variable");
same(body(add(source(""), "list.sort")), '  local.sort = list.sort({ items: local.items, by: current, direction: "asc" })\n', "a sort is added");
same(body(add(source("", 2), "json.parse")), "  json.parse({ text: local.text })\n", "a FlowScript v2 is written as before");
same(body(add(source("  return result\n"), "comment")), "  //\n  return result\n".replace("//\n", "//\n\n"), "a comment is added, empty");

function tree(text) { return api("describeTree", { flowSource: text }); }
function step(text, block) {
	var described = tree(text), found = null;
	if (!described.ok) throw new Error("the Flow is not described: " + JSON.stringify(described.error));
	(function walk(nodes) { nodes.forEach(function (node) { if (!found && node.type === block) found = node; walk(node.children || []); }); })(described.children);
	return { info: JSON.parse(found.info), told: (found.diagnostics || []).map(function (diagnostic) { return diagnostic.code + ": " + diagnostic.message; }) };
}
var used = add(source(""), "fragment.use");
same(step(used, "fragment.use").told, ["PROPERTY_REQUIRED: Fragment is empty: this step cannot run without it."], "a fragment still to choose is shown and told");
var choice = step(used, "fragment.use").info.propertyDefinitions;
same(Object.keys(choice).filter(function (key) { return choice[key].definitionPath === "props.fragment"; }).map(function (key) { return choice[key]["enum"]; }), [["", "audit"]], "its fragments are proposed");
var run = JSON.parse(String(engine.flowCodeRun(JSON.stringify({ name: "Steps", code: used, input: {}, includeTrace: false }))));
same([run.ok, JSON.stringify(run.error).indexOf("fragment.use requires a fragment name.") >= 0], [false, true], "the run refuses it: " + JSON.stringify(run.error));
same(step(add(source(""), "requestable.call"), "requestable.call").told, ["PROPERTY_REQUIRED: Requestable is empty: this step cannot run without it."], "a call without a requestable is told");
same(step(source("  if (input.on) {\n    local.page = http.get({ url: \"\" })\n  }\n"), "http.get").told, ["PROPERTY_REQUIRED: URL is empty: this step cannot run without it."], "in a branch too");
same(step(source('  local.page = http.get({ url: "https://example.org" })\n'), "http.get").told, [], "a filled property is not");
same(step("nodes:\n  - block: flow.call\n    name: Other\n", "flow.call").told, [], "nor a Flow named the former way");
same(step(source('  // @disabled\n  local.page = http.get({ url: "" })\n'), "http.get").told, [], "nor a step that does not run");
var comment = step(source("  // Read the orders\n\n  local.a = 1\n"), "comment").info;
same(comment.propertyOrder.map(function (key) { return comment.propertyDefinitions[key]; }).filter(function (definition) { return definition.readOnly !== true; })
	.map(function (definition) { return definition.definitionPath; }), ["comment"], "the text of a comment is changed in its properties");

function named(text) {
	var info = step(source(text), "demo.rows").info.propertyDefinitions;
	return ["source", "other", "missing"].map(function (name) {
		return Object.keys(info).filter(function (key) { return info[key].definitionPath === "props." + name; }).map(function (key) { return info[key]["enum"] || null; })[0];
	});
}
same(named('  local.rows = demo.rows({ source: "orders", other: "old" })\n'), [["", "clients", "orders"], ["", "clients", "orders", "old"], [""]],
	"a source is chosen among the names the configuration declares, one that is gone stays");
same(named("  local.rows = demo.rows({ source: input.source, other: input.source })\n").slice(0, 2), [null, null], "an expression keeps its editor");
// The fields of an object, offered by its editor: those of the entity, of the query or of the options it goes with
files.writeStringToFile(new java.io.File(__flowProjectDir, "_flow/data/model.yaml"), ["version: 2", "entities:", "  Order:", "    identity: [id]", "    fields:",
	"      label: { type: string, label: Name of the order }", "      state: { type: enum, values: [OPEN, { value: DONE, label: Closed }] }", "      total: { type: int64, computed: true }", ""].join("\n"), "UTF-8");
function fieldsOf(text, name) {
	var info = step(source(text), "demo.rows").info.propertyDefinitions;
	return Object.keys(info).filter(function (key) { return info[key].definitionPath === "props." + name; }).map(function (key) { return info[key].properties || null; })[0];
}
var filled = '  local.rows = demo.rows({ query: "late", entity: "Order", parameters: {}, key: {}, values: {} })\n';
same(fieldsOf(filled, "parameters"), { today: { type: "date" }, owner: { type: "string" } }, "the parameters of the query");
same(fieldsOf(filled, "key"), { id: {} }, "the identity of the entity");
same(fieldsOf(filled, "values"), { label: { type: "string", description: "Name of the order" }, state: { type: "enum", "enum": ["OPEN", "DONE"] } },
	"its fields, without the computed ones");
same(fieldsOf(filled, "options").orderBy["enum"], ["id", "label", "state", "total"], "a field named among the options is chosen");
same(fieldsOf('  local.rows = demo.rows({ query: input.query, entity: "Gone" })\n', "parameters"), null, "nothing is told of what is not known");
same(fieldsOf('  local.rows = demo.rows({ query: input.query, entity: "Gone" })\n', "values"), null, "nor of an entity that is gone");
// a variable nobody assigns is told on the step that reads it, in a branch too, with the one its author may have meant
var unread = api("describeTree", { target: "flow", flowSource: "const _flow = { sourceVersion: 3, inputs: { all: { type: \"boolean\" } } }\n\nfunction Reads({ input, config, result }) {\n  local.orders = [1, 2]\n" +
	"  if (input.all) {\n    local.open = list.filter({ items: local.order, where: current > 1 })\n  }\n  return { orders: local.orders, open: local.open }\n}\n" });
var told = [];
(function walk(nodes) { (nodes || []).forEach(function (node) { (node.diagnostics || []).forEach(function (entry) { told.push([node.path, entry.code, /Did you mean local\.orders\?/.test(entry.message), entry.severity]); }); walk(node.children); }); })(unread.children);
same(told, [["nodes[1].then[0]", "FLOWSCRIPT_LOCAL_NOT_ASSIGNED", true, "warning"]], "a variable nobody assigns is told on its reader");
// so is an input the Flow does not declare: the step that reads it says it, once, with the one its author may have meant
function readers(inputs, body) {
	var found = [];
	(function walk(nodes) { (nodes || []).forEach(function (node) { (node.diagnostics || []).forEach(function (entry) { found.push(node.path + " " + entry.message + " " + entry.hint); }); walk(node.children); }); })(
		tree("const _flow = { sourceVersion: 3" + inputs + " }\n\nfunction Reads({ input, config, result }) {\n" + body + "  return result\n}\n").children);
	return found;
}
same(readers(', inputs: { status: { type: "string" } }', '  if (input.statu) {\n    result.a = input.status\n    result.b = { x: input.statu, y: input.statu }\n  }\n'), [
	"nodes[0] input.statu is read but it is not one of the Inputs of this Flow. Did you mean input.status? Read input.status instead, or add statu to the Inputs of the Flow.",
	"nodes[0].then[1] input.statu is read but it is not one of the Inputs of this Flow. Did you mean input.status? Read input.status instead, or add statu to the Inputs of the Flow."
], "an input nobody declares is told on its readers");
same(readers("", "  result.a = input.page.size + input.page.first\n"), ["nodes[0] input.page is read but it is not one of the Inputs of this Flow. Add page to the Inputs of the Flow."], "once by step");
same(readers(', inputs: { page: { type: "object" } }', "  result.a = input.page.size\n  result.all = input\n"), [], "a field of a declared input is not");
// the branches of a new if are shown empty, as those of the If Then Else step: a block goes in each of them
var fresh = add(source("  return result\n"), "if");
function branches(text) {
	var found = [];
	(function walk(nodes) { nodes.forEach(function (node) { if (node.kind === "slot") found.push([node.summary, node.path, (node.children || []).length]); walk(node.children || []); }); })(tree(text).children);
	return found;
}
same(branches(fresh), [["Then", "nodes[0].then", 0], ["Else", "nodes[0].else", 0]], "the branches of a new if");
var thrown = add(fresh, "throw", "nodes[0].then"), logged = add(thrown, "log", "nodes[0].else");
same(branches(logged), [["Then", "nodes[0].then", 1], ["Else", "nodes[0].else", 1]], "each takes its steps: " + logged);
same(/if \(.*\) \{\n    throw .*\n  \} else \{\n    log/.test(body(logged)), true, "written as an author writes them: " + body(logged));
// an object given to Return in its properties: one field of result each, as its source is read
function returned(text, value) { return api("applyMutation", { flowSource: text, mutation: { op: "replace", path: "nodes[" + (text.match(/\n  \S/g).length - 1) + "].props.value", value: value } }); }
var object = returned(source("  local.a = 1\n  return result\n"), { orders: "${local.a}", count: 3 });
same([object.ok, body(object.source || "")], [true, "  local.a = 1\n  result.orders = local.a\n  result.count = 3\n  return result\n"], "an object is returned: " + JSON.stringify(object.error));
var mixed = returned(source("  result.a = 1\n  return result\n"), { orders: 1 });
same([mixed.ok, mixed.error.code], [false, "FLOW_RESULT_MIXED"], "not where another step fills result");
// a Return that is off fills nothing: its object would be written in steps that run
var off = api("applyMutation", { flowSource: source("  // @disabled\n  return result\n"), mutation: { op: "replace", path: "nodes[0].props.value", value: { a: 1 } } });
same([off.ok, (off.error || {}).code], [false, "FLOW_RETURN_DISABLED"], "a disabled Return takes no object: " + off.source);
var around = api("applyMutation", { flowSource: source("  // @disabled\n  if (true) {\n    return result\n  }\n  return result\n"),
	mutation: { op: "replace", path: "nodes[0].then[0].props.value", value: { a: 1 } } });
same([around.ok, body(around.source || "")], [true, "  // @disabled\n  if (true) {\n    result.a = 1\n    return result\n  }\n  return result\n"],
	"inside a branch that is off, all of it is off: " + JSON.stringify(around.error));
// a move that would write the whole Flow again is refused where a comment of its author would be lost
function moved(text, from, to) { return api("authoringMutate", { target: "flow", surface: "virtual", name: "Reads", flowSource: text,
	transfer: { traits: ["flow.node"], sourcePath: from, targetPath: to, move: true, position: "inside" } }); }
var authored = "// module note\nconst _flow = { sourceVersion: 3, inputs: { items: { type: \"array\" } } }\n\n// function note\nfunction Reads({ input, config, result }) {\n" +
	"  log({ message: \"first\" })\n  // unchanged\n  const open = input.items.filter(row => row.open)\n  if (input.items.length) {\n  }\n  return { count: input.items.length, ok: true }\n}\n";
["\n", "\r\n"].forEach(function (end) {
	var lost = moved(authored.replace(/\n/g, end), "nodes[1]", "nodes[2].else");
	same([lost.ok, (lost.error || {}).code, /module note/.test((lost.error || {}).message)], [false, "INVALID_AUTHORING_TRANSFER_TARGET", true], "the notes of the author stay: " + lost.source);
	var kept = moved(authored.replace(/\n/g, end), "nodes[0]", "nodes[2].else");
	same([kept.ok, /module note/.test(kept.source), /function note/.test(kept.source), /else \{\r?\n    log/.test(kept.source)], [true, true, true, true], "a move written in place is done: " + JSON.stringify(kept.error));
});
print("palette-step-to-fill OK (" + checks + " checks)");
