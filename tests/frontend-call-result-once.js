// The calls of a page show the schema of the result of the Flow they call ("Output schema"), and the State a call
// writes to lists its paths. That schema is a reading of the whole code of the Flow, which does not grow with the
// calls that name it: a change of a property of the page (the tree its answer gives back) reads each Flow once, and a
// page with six calls to a Flow reads it as often as a page with one call, when the Studio describes the page,
// changes it, or opens a picker.
var engineDir = String(new java.io.File(arguments.length > 0 ? arguments[0] : "_flow").getAbsolutePath());
var __flowEngineDir = engineDir;
var resourceRoot = String(Packages.java.lang.System.getenv("FLOW_FRONTBUILDER_RESOURCE_ROOT") || "");
if (!resourceRoot) {
	throw new Error("FLOW_FRONTBUILDER_RESOURCE_ROOT is required");
}
var FileUtils = Packages.org.apache.commons.io.FileUtils;
var checks = 0;
function assertTrue(value, message) {
	checks++;
	if (!value) throw new Error(message);
}

var root = new java.io.File(Packages.java.lang.System.getProperty("java.io.tmpdir"), "flow-call-result-once").getCanonicalFile();
if (root.isDirectory()) {
	FileUtils.deleteDirectory(root);
}
var __flowProjectDir = String(root.getAbsolutePath());
function write(path, text) { FileUtils.writeStringToFile(new java.io.File(root, path), text, "UTF-8"); }
function flowFile(name) { return new java.io.File(root, "_flow/flows/" + name + ".flow.js"); }
function flowSource(name) { return String(FileUtils.readFileToString(flowFile(name), "UTF-8")); }

// Standalone there are no Convertigo objects: the Flows of the project are given as the engine finds them.
function __requestableByQName(qname) {
	var parts = String(qname).split(".");
	if (parts.length !== 2 || parts[0] !== "OrdersDesk" || !flowFile(parts[1]).isFile()) return null;
	return {
		getClass: function () { return { getName: function () { return "com.twinsoft.convertigo.beans.flow.Flow"; } }; },
		getProject: function () { return { getName: function () { return "OrdersDesk"; }, getDirPath: function () { return String(root.getAbsolutePath()); } }; },
		getName: function () { return parts[1]; },
		getFlowSource: function () { return flowSource(parts[1]); },
		getAllVariables: function () { return new java.util.ArrayList(); },
		getAccessibility: function () { return "Public"; }
	};
}
// Each reading of the result of a requestable, as the engine does it for a page.
var reads = [];
var source = String(FileUtils.readFileToString(new java.io.File(engineDir, "Engine.js"), "UTF-8"));
var anchor = "context: typeof context === \"undefined\" ? null : context\n\t\t};\n\t}\n";
var hook = "function frontendCallResult(requestable, projectName, projectRoot) {";
assertTrue(source.split(anchor).length === 2, "Observation anchor changed: the environment of the requestable service");
assertTrue(source.split(hook).length === 2, "Observation anchor changed: the reading of the result of a requestable");
var engine = eval(source.replace(anchor, "requestableByQName: __requestableByQName, " + anchor)
	.replace(hook, hook + " reads.push(String(requestable));"));

write("c8oProject.yaml", "↓OrdersDesk [core.Project]:\n");
write("_flow/flows/ListOrders.flow.js", [
	'const _flow = { sourceVersion: 3, inputs: { minTotal: { type: "number", default: 0 } } }',
	'',
	'function ListOrders({ input }) {',
	'  const orders = [{ id: 1, amount: 1200.5 }, { id: 2, amount: 80 }].filter(order => order.amount >= input.minTotal)',
	'  return { orders, count: orders.length }',
	'}',
	''
].join("\n"));
write("_flow/flows/Ping.flow.js", 'const _flow = { sourceVersion: 3 }\n\nfunction Ping({ input }) {\n  return { pong: "pong" }\n}\n');
write("_flow/flows/Stock.flow.js", 'const _flow = { sourceVersion: 3 }\n\nfunction Stock({ input, config, result }) {\n  result.rows = [{ ref: "A", amount: 2 }]\n  return result\n}\n');
var model = new java.io.File(root, "_flow/frontbuilder/svelte/model/OrdersDesk/src/routes/+page.flow.svelte");
// A page whose calls name ListOrders `count` times, using both spellings when repeated, and Ping twice.
// With lists, a Select reads the result of a Flow of its own and two tables the State it fills.
function writePage(count, lists) {
	var states = [], calls = [];
	for (var i = 0; i < count + 2; i++) {
		var ping = i >= count;
		var requestable = ping ? ".Ping" : (i % 2 ? "OrdersDesk.ListOrders" : ".ListOrders");
		states.push('    <State $$id="s' + i + '" type="object" />');
		calls.push('    <CallSequence $$id="c' + i + '" $$out="page.s' + i + '" requestable="' + requestable + '">' +
			(ping ? '' : '<Variables><Variable $$id="v' + i + '" name="minTotal" type="number" value={10} /></Variables>') + '</CallSequence>');
	}
	if (lists) {
		states.push('    <State $$id="stock" type="array" value={[]} />');
		calls.push('    <CallSequence $$id="readStock" requestable=".Stock" /><SetValue $$id="keepStock" target="page.stock" value="@.Stock.rows" />');
	}
	FileUtils.writeStringToFile(model, ['<script module>export const _flow = { sourceVersion: 2 };</script><FlowComponent $$id="home" label="Orders">',
		'  <Variables>'].concat(states, ['  </Variables>', '  <Events><OnMount $$id="load"><Actions>'], calls, ['  </Actions></OnMount></Events>',
		'  <Structure><Text $$id="title" text="Orders" />' + (lists ? '<Select $$id="pick" options="@.Stock.rows" labelField="ref" />' +
			['a', 'b'].map(function (id) { return '<Table $$id="' + id + '" source="@page.stock"><Columns><Column $$id="' + id + 'c" label="A" path="amount" /></Columns></Table>'; }).join("") : '') + '</Structure>', '</FlowComponent>', '']).join("\n"), "UTF-8");
}
var engineSource = ["version: 1", "config:", "  frontbuilder:", "    svelte:", "      target: svelte5", "      resourceRoot: " + resourceRoot,
	"      modelPath: " + String(model.getAbsolutePath()), ""].join("\n");

function findNode(node, id) {
	var definition = {};
	try { definition = node && typeof node.definition === "string" ? JSON.parse(node.definition) : node && node.definition || {}; }
	catch (e) {}
	if (node && (String(node.id || "") === id || String(definition.id || "") === id)) return node;
	var children = node && node.children || [];
	for (var i = 0; i < children.length; i++) {
		var found = findNode(children[i], id);
		if (found) return found;
	}
	return null;
}
function nodeInfo(node) {
	return node && (typeof node.info === "string" ? JSON.parse(node.info) : node.info) || {};
}
function pageRoot(node) {
	if (nodeInfo(node).sourceMutationPath === "frontAst") return node;
	var children = node && node.children || [];
	for (var i = 0; i < children.length; i++) {
		var found = pageRoot(children[i]);
		if (found) return found;
	}
	return null;
}
function tree() {
	return JSON.parse(engine.authoringTree(JSON.stringify({ surface: "frontend", builder: "svelte", engineSource: engineSource,
		projectDir: String(root.getAbsolutePath()), detail: "full" })));
}
function shownSchema(described, id) {
	var schema = (nodeInfo(findNode(described, id)).propertyDefinitions || {}).outputSchema || {};
	return schema["default"] || schema.defaultValue || null;
}
function counted() {
	var out = {};
	reads.forEach(function (requestable) { out[requestable] = (out[requestable] || 0) + 1; });
	return out;
}
// The reads of one description of the page, and of one change of a property of the page, as the Studio sends it: with
// the path of the root of the page in its tree (authoringRootPath), whose answer gives back the objects of the page.
function readsOf(count, lists) {
	writePage(count, lists);
	reads = [];
	var described = tree();
	var ofTree = counted();
	if (lists) {
		var pick = nodeInfo(findNode(described, "pick")).propertyDefinitions.labelField, column = nodeInfo(findNode(described, "ac")).propertyDefinitions.path;
		assertTrue((pick["enum"] || []).indexOf("amount") >= 0 && column.editorContext && column.editorContext.scopes.row.paths.indexOf("amount") >= 0,
			"the lists propose the fields of the result: " + JSON.stringify([pick, column]));
	}
	assertTrue(shownSchema(described, "c0") && shownSchema(described, "c" + (count - 1)) && shownSchema(described, "c" + (count + 1)),
		"a call of the page does not show the result of its Flow");
	var info = nodeInfo(findNode(described, "title"));
	reads = [];
	var answer = JSON.parse(engine.applySourceMutation(JSON.stringify({
		sourceFile: String(model.getCanonicalPath()), source: String(FileUtils.readFileToString(model, "UTF-8")),
		engineSource: engineSource, projectDir: String(root.getAbsolutePath()), authoringRootPath: pageRoot(described).path,
		mutation: { op: "replace", path: (info.sourcePropertyMutationPaths || {}).text || info.sourceMutationPath + "." + info.propertyDefinitions.text.definitionPath,
			value: "Orders " + count }
	})));
	var ofChange = counted();
	assertTrue(answer.ok === true && answer.authoringTree && answer.authoringTree.ok === true && answer.authoringTree.children.length === 1,
		"the change of the page does not answer its tree: " + JSON.stringify(answer).substring(0, 400));
	var projected = answer.authoringTree.children[0];
	assertTrue(shownSchema(projected, "c0") && shownSchema(projected, "c" + (count - 1)) && shownSchema(projected, "c" + (count + 1)),
		"after a change of the page a call no longer shows the result of its Flow");
	// With repeated calls, open the picker on the State written by the qualified spelling.
	reads = [];
	var stateName = count > 1 ? "s1" : "s0";
	var value = { mode: "source", source: { category: "local", name: stateName, scopeId: "home" }, path: [] };
	var picked = JSON.parse(engine.authoringTree(JSON.stringify({ surface: "frontend", builder: "svelte", engineSource: engineSource,
		projectDir: String(root.getAbsolutePath()), detail: "full", focusPath: findNode(described, "title").path, property: "text", maxDepth: 0,
		includeBindings: true, includeFrontendCatalog: false, includeFlowCatalog: false, bindingDetail: "lazy", bindingValue: JSON.stringify(value) })));
	var ofPicker = counted();
	var text = (nodeInfo(findNode(picked, "title")).propertyDefinitions || {}).text || {};
	var state = (text.bindingSources || []).filter(function (candidate) { return candidate.label === "page." + stateName; })[0];
	assertTrue(state && (state.paths || []).some(function (row) { return row.path === "orders"; }),
		"the picker does not list the result of the Flow under the State its call writes to: " + JSON.stringify(state).substring(0, 400));
	return { tree: ofTree, change: ofChange, picker: ofPicker };
}

try {
	var one = readsOf(1);
	var six = readsOf(6);
	// A change of the page reads each Flow its calls name once.
	assertTrue(JSON.stringify(six.change) === JSON.stringify({ ".ListOrders": 1, ".Ping": 1 }),
		"a change of the page reads a Flow for each of its calls: " + JSON.stringify(six.change));
	// The lists of a page share one reading, whatever they read (the result, or the State it fills); its call shows another.
	var lists = readsOf(6, true);
	assertTrue(lists.change[".Stock"] === 2 && lists.tree[".Stock"] === six.tree[".Ping"] + 1,
		"the lists of a page read a Flow each: " + JSON.stringify([lists.tree, lists.change]) + ", a Flow without a list: " + JSON.stringify(six.tree));
	// Six calls to a Flow read it as often as one call, for the description of the page and for its change.
	assertTrue(one.tree[".ListOrders"] >= 1 && JSON.stringify(six.tree) === JSON.stringify(one.tree),
		"the description of a page reads a Flow for each of its calls: one call " + JSON.stringify(one.tree) + ", six calls " + JSON.stringify(six.tree));
	assertTrue(JSON.stringify(six.change) === JSON.stringify(one.change),
		"the change of a page reads a Flow for each of its calls: one call " + JSON.stringify(one.change) + ", six calls " + JSON.stringify(six.change));
	assertTrue(one.picker[".ListOrders"] >= 1 && JSON.stringify(six.picker) === JSON.stringify(one.picker),
		"the picker of a page reads a Flow for each of its calls: one call " + JSON.stringify(one.picker) + ", six calls " + JSON.stringify(six.picker));
} finally {
	FileUtils.deleteDirectory(root);
}
print("frontend-call-result-once OK (" + checks + " checks)");
