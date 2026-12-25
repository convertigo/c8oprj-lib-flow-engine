// A developer reads a Flow in the tree: each step says what it does and the variable it sets, the same way for every
// block; a value made of one expression reads as in the code (local.day, not ${local.day}), a mixed text stays as written.
var engineDir = new java.io.File(arguments.length > 0 ? arguments[0] : "_flow").getAbsoluteFile();
var __flowEngineDir = String(engineDir.getAbsolutePath());
var __flowProjectDir = String(java.nio.file.Files.createTempDirectory("flow-tree-summaries-").toAbsolutePath());
var files = Packages.org.apache.commons.io.FileUtils;
function write(relative, text) { files.writeStringToFile(new java.io.File(__flowProjectDir, relative), text, "UTF-8"); }
var checks = 0;
function same(actual, expected, message) {
	checks++;
	if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(message + "\nexpected " + JSON.stringify(expected) + "\n     got " + JSON.stringify(actual));
}
write("_flow/data/model.yaml", "version: 2\nentities:\n  Order:\n    fields: { ref: { type: string } }\n  Customer:\n    fields: { name: { type: string } }\n");
write("_flow/blocks/app/store.block.js", [
	"const _meta = {",
	'  "sourceVersion": 2, "description": "Stores a record.", "runtime": "rhino",',
	'  "summary": ["store {{entity}}: {{values.$keys}}", "store {{entity}}"],',
	'  "properties": {',
	'    "entity": { "kind": "template", "type": "string", "choices": "entities" },',
	'    "values": { "kind": "expression", "type": "object" }',
	"  },",
	'  "outputs": { "out": { "type": "object" } }',
	"}",
	"(function () { return { run: function (ctx, node) { return {}; } }; }())", ""
].join("\n"));
var engine = eval(String(files.readFileToString(new java.io.File(engineDir, "Engine.js"), "UTF-8")));
function steps(lines) {
	var tree = JSON.parse(engine.describeTree(JSON.stringify({ target: "flow", flowSource:
		"const _flow = { sourceVersion: 3 }\n\nfunction Steps({ input, config, result }) {\n" + lines.join("\n") + "\n}\n" })));
	if (!tree.ok) throw new Error(JSON.stringify(tree.error).substring(0, 1500));
	return tree.children.filter(function (child) { return child.name === "flow"; })[0].children;
}
function shown(lines) { return steps(lines).map(function (node) { return node.summary; }); }

same(shown([
	'  local.day = date.today({ timeZone: "Europe/Paris" })',
	"  local.now = date.today({})",
	"  local.limit = date.add({ value: local.day, days: 7 })",
	"  local.later = date.add({ value: local.day, months: 1, days: input.days })",
	"  local.late = date.diff({ from: local.limit, to: local.day })",
	"  local.hours = date.diff({ from: local.limit, to: local.day, unit: \"hours\" })",
	"  local.valid = date.isValid({ value: input.day })"
]), [
	"today in Europe/Paris -> local.day",
	"today -> local.now",
	"add 7 days to local.day -> local.limit",
	"add 1 month input.days days to local.day -> local.later",
	"days from local.limit to local.day -> local.late",
	"hours from local.limit to local.day -> local.hours",
	"is input.day a valid date -> local.valid"
], "a date step says what it computes and where");

same(shown([
	"  local.updated = 0",
	"  local.updated = local.updated + 1",
	"  local.message = `Hello ${input.name}`",
	"  local.sent = { day: local.updated, name: \"Ada\" }",
	'  local.page = http.get({ url: "https://example.org/orders" })',
	'  local.back = requestable.call({ requestable: ".Orders", input: {} })',
	'  requestable.call({ requestable: ".Orders", input: {} })'
]), [
	"local.updated = 0",
	"local.updated = local.updated + 1",
	"local.message = Hello ${input.name}",
	'local.sent = {"day":local.updated,"name":"Ada"}',
	"GET https://example.org/orders -> local.page",
	"call .Orders -> local.back",
	"call .Orders"
], "an expression reads as in the code, a mixed text as written, and an output is shown once");

var stored = shown([
	'  local.a = app.store({ entity: "Order", values: { ref: "A", day: input.day } })',
	'  local.b = app.store({ entity: "Order", values: { a: 1, b: 2, c: 3, d: 4, e: 5 } })',
	'  local.c = app.store({ entity: "Order", values: input.values })',
	'  local.d = app.store({ entity: input.entity })'
]);
same(stored, ["store Order: ref, day -> local.a", "store Order: a, b, c, d, ... -> local.b", "store Order: input.values -> local.c", "store input.entity -> local.d"],
	"{{values.$keys}} gives the names of the fields written");
var long = shown(['  local.answer = http.get({ url: "https://example.org/a/very/long/path/that/does/not/fit/in/one/line/of/the/tree" })'])[0];
same([long.length, long.substring(long.length - 19)], [72, "... -> local.answer"], "a long step is cut before its output: " + long);

// The entity of a step is chosen among those of the project; an expression keeps the template editor.
function entityOf(line) {
	var info = JSON.parse(steps([line])[0].info), found = null;
	Object.keys(info.propertyDefinitions).forEach(function (key) { if (info.propertyDefinitions[key].definitionPath === "props.entity") found = info.propertyDefinitions[key]; });
	return [found.editorMode, found["enum"], found.freeText];
}
same(entityOf('  local.a = app.store({ entity: "Order" })'), ["choice", ["", "Customer", "Order"], true], "a template property offers the entities of the project");
same(entityOf('  local.a = app.store({ entity: "Gone" })'), ["choice", ["", "Customer", "Order", "Gone"], true], "a name missing from the model stays");
same(entityOf("  local.a = app.store({ entity: input.entity })"), ["custom", undefined, undefined], "an expression keeps its editor");
// what a step is for comes first, then its output, then what every step has
var orderedInfo = JSON.parse(steps(['  local.a = app.store({ entity: "Order" })'])[0].info);
same(orderedInfo.propertyOrder.map(function (key) { return orderedInfo.propertyDefinitions[key]; }).filter(function (definition) { return definition.category === "Base properties"; })
	.map(function (definition) { return definition.definitionPath; }).slice(-3), ["out", "comment", "disabled"], "Output, Comment and Is active come after the properties of the block");
// "Go to target" of a step leads to the entity it names.
function targetOf(line) { return JSON.parse(steps([line])[0].info).targetPath; }
same([targetOf('  local.a = app.store({ entity: "Order" })'), targetOf("  local.a = app.store({ entity: input.entity })"), targetOf("  local.a = 1")],
	["entities.Order", undefined, undefined], "a step tells the entity it names, none when it is computed");
// what a step writes beside the properties of its block is in the panel too, as any other property
var thrown = steps(['  throw { code: "INVALID", message: "Too much", field: "amount", errors: [{ field: "amount", message: "Too much" }] }'])[0];
var thrownInfo = JSON.parse(thrown.info);
same(["field", "errors"].map(function (name) {
	var definition = thrownInfo.propertyDefinitions[name] || {};
	return [definition.label, definition.category, definition.definitionPath, thrownInfo.propertyOrder.indexOf(name) > thrownInfo.propertyOrder.indexOf("message")];
}), [["field", "Base properties", "props.field", true], ["errors", "Base properties", "props.errors", true]], "the extra fields of a throw are properties of the step");
same(thrownInfo.propertyTexts && thrownInfo.propertyTexts.errors, '[{ field: "amount", message: "Too much" }]', "an extra list reads as in the code");
var typed = JSON.parse(steps(['  throw { code: "INVALID", message: "Too much", max: 3, retry: true, cause: null, field: "3" }'])[0].info).propertyDefinitions;
same([["max", "4"], ["retry", "false"], ["cause", "null"], ["max", "${local.max}"], ["max", "none"], ["field", "4"]].map(function (change) {
	return JSON.parse(engine.propertyValue(JSON.stringify({ propertyDefinition: typed[change[0]], text: change[1] }))).value;
}), [4, false, null, "${local.max}", "none", "4"], "an extra field keeps the type its author wrote");
same(Object.keys(JSON.parse(steps(['  throw { code: "INVALID", message: "Too much" }'])[0].info).propertyDefinitions).indexOf("errors"), -1, "a throw without them has none");

print("tree-step-summaries OK (" + checks + " checks)");
