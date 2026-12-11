// A property that names an object of the project is a choice editor in both Studios: flow.call lists the Flows of the
// project, fragment.use its fragments (audit 11/12, A.3). The value stays the bare name, and a name missing from the
// project is kept in the list, so an existing source does not change. A text property without choices stays text.
var engineDir = new java.io.File(arguments.length > 0 ? arguments[0] : "_flow").getAbsoluteFile();
var __flowEngineDir = String(engineDir.getAbsolutePath());
var __flowProjectDir = String(java.nio.file.Files.createTempDirectory("flow-tree-choices-").toAbsolutePath());
var files = Packages.org.apache.commons.io.FileUtils;
function write(relative, text) { files.writeStringToFile(new java.io.File(__flowProjectDir, relative), text, "UTF-8"); }
function read(name) { return String(files.readFileToString(new java.io.File(engineDir, name), "UTF-8")); }
var checks = 0;
function assertTrue(value, message) { checks++; if (!value) throw new Error(message); }
write("_flow/flows/Orders.flow.js", "const _flow = { sourceVersion: 3 }\nfunction Orders({ input, config, result }) {\n  return { ok: true }\n}\n");
write("_flow/flows/Customers.flow.js", "const _flow = { sourceVersion: 3 }\nfunction Customers({ input, config, result }) {\n  return { ok: true }\n}\n");
write("_flow/fragments/audit.fragment.yaml", "nodes: []\n");
var engine = eval(read("Engine.js"));

function definitionsOf(definition, id) {
	var tree = JSON.parse(engine.describeTree(JSON.stringify({ target: "flow", definition: definition })));
	assertTrue(tree.ok, "the tree is described: " + JSON.stringify(tree.error));
	var found = null;
	(function visit(node) {
		if (!node || found) return;
		if (node.name === id) found = node;
		(node.children || []).forEach(visit);
	})({ children: tree.children });
	assertTrue(found, "node " + id + " in " + JSON.stringify(tree).substring(0, 600));
	var info = typeof found.info === "string" ? JSON.parse(found.info) : found.info;
	return info.propertyDefinitions;
}
function property(definitions, name) {
	var key = Object.keys(definitions).filter(function (key) { return definitions[key].definitionPath === "props." + name; })[0];
	return definitions[key];
}

var call = property(definitionsOf({ nodes: [{ id: "lookup", block: "flow.call", props: { flow: "Orders", input: "{}" } }] }, "lookup"), "flow");
assertTrue(call.editorMode === "choice" && JSON.stringify(call["enum"]) === JSON.stringify(["", "Customers", "Orders"]),
	"flow.call lists the Flows of the project: " + JSON.stringify(call));
assertTrue(call.freeText === true, "the list is proposed, a typed text is taken too (an expression, a Flow written later): " + JSON.stringify(call));

var missing = property(definitionsOf({ nodes: [{ id: "lookup", block: "flow.call", props: { flow: "Removed", input: "{}" } }] }, "lookup"), "flow");
assertTrue(JSON.stringify(missing["enum"]) === JSON.stringify(["", "Customers", "Orders", "Removed"]),
	"a name missing from the project is kept: " + JSON.stringify(missing["enum"]));

var fragment = property(definitionsOf({ nodes: [{ id: "shared", block: "fragment.use", props: { fragment: "audit" } }] }, "shared"), "fragment");
assertTrue(fragment.editorMode === "choice" && JSON.stringify(fragment["enum"]) === JSON.stringify(["", "audit"]),
	"fragment.use lists the fragments of the project: " + JSON.stringify(fragment));

var onError = property(definitionsOf({ nodes: [{ id: "lookup", block: "flow.call", props: { flow: "Orders", input: "{}" } }] }, "lookup"), "onError");
assertTrue(onError.editorMode === "choice" && JSON.stringify(onError["enum"]) === JSON.stringify(["raise", "return"]),
	"a fixed choice keeps its own values: " + JSON.stringify(onError));
var set = property(definitionsOf({ nodes: [{ id: "assign", block: "set", props: { path: "result.ok", value: true } }] }, "assign"), "path");
assertTrue(set && set.choices === undefined && set["enum"] === undefined, "a property without choices is unchanged: " + JSON.stringify(set));
// A Flow created after a first description is offered: the tree of an unchanged source is not served from the cache
write("_flow/flows/Invoices.flow.js", "const _flow = { sourceVersion: 3 }\nfunction Invoices({ input, config, result }) {\n  return { ok: true }\n}\n");
var fresh = property(definitionsOf({ nodes: [{ id: "lookup", block: "flow.call", props: { flow: "Orders", input: "{}" } }] }, "lookup"), "flow");
assertTrue(fresh["enum"].indexOf("Invoices") >= 0, "a new Flow is offered: " + JSON.stringify(fresh["enum"]));
// The list and the cache follow the source view: a Flow only in a draft is offered with it, and no longer without it
function flowChoices(extra) {
	var request = Object.assign({ target: "flow", projectDir: __flowProjectDir,
		definition: { nodes: [{ id: "lookup", block: "flow.call", props: { flow: "Orders", input: "{}" } }] } }, extra || {});
	var tree = JSON.parse(engine.describeTree(JSON.stringify(request)));
	var node = null;
	(function visit(item) { if (!item || node) return; if (item.name === "lookup") node = item; (item.children || []).forEach(visit); })({ children: tree.children });
	var info = typeof node.info === "string" ? JSON.parse(node.info) : node.info;
	return property(info.propertyDefinitions, "flow")["enum"];
}
var drafts = {};
drafts[String(new java.io.File(__flowProjectDir, "_flow/flows/Drafted.flow.js").getCanonicalPath())] =
	"const _flow = { sourceVersion: 3 }\nfunction Drafted({ input, config, result }) {\n  return { ok: true }\n}\n";
assertTrue(flowChoices({ sourceDrafts: drafts }).indexOf("Drafted") >= 0, "a Flow in a draft is offered");
assertTrue(flowChoices().indexOf("Drafted") < 0, "without the draft, it is no longer offered");
var removed = [String(new java.io.File(__flowProjectDir, "_flow/flows/Invoices.flow.js").getCanonicalPath())];
assertTrue(flowChoices({ sourceRemovals: removed }).indexOf("Invoices") < 0, "a Flow removed in the source view is not offered");
print("tree-reference-choices OK (" + checks + " checks)");
