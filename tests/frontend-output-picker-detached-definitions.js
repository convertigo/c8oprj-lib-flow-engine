// In a started engine the property definitions of a tree node are shared: its info carries a definitionRef only. The
// picker of a property asks the tree of its node with that property, and reads its definition from the info of the
// answer. For an engine attribute ($$out, the output of a call) the answer kept the definitionRef and no definition:
// the Studio showed a plain text field in place of the destination picker that lists the States of the page.
// The answer now carries the definitions of the focused node, whatever the property asked.
var engineDir = String(new java.io.File(arguments.length > 0 ? arguments[0] : "_flow").getAbsolutePath());
var __flowEngineDir = engineDir;
var resourceRoot = String(Packages.java.lang.System.getenv("FLOW_FRONTBUILDER_RESOURCE_ROOT") || "");
if (!resourceRoot) {
	throw new Error("FLOW_FRONTBUILDER_RESOURCE_ROOT is required");
}
var FileUtils = Packages.org.apache.commons.io.FileUtils;
function assertTrue(value, message) {
	if (!value) throw new Error(message);
}
// Standalone, Engine.theApp is absent and the definitions stay inline. Supply only its shared map (as
// generated-schema-pooled-refresh.js does): the detaching and the resolution of the definitions remain real.
var registries = {};
function __sharedMap(key, fallback, initialize) {
	if (!registries[key]) {
		registries[key] = new java.util.concurrent.ConcurrentHashMap();
		if (initialize) initialize(registries[key]);
	}
	return registries[key];
}
var source = String(FileUtils.readFileToString(new java.io.File(engineDir, "Engine.js"), "UTF-8"));
assertTrue(source.split("var shared = null;").length === 2, "Observation anchor changed: var shared = null;");
var engine = eval(source.replace("var shared = null;", "return __sharedMap(key, fallback, initialize); var shared = null;"));

var root = new java.io.File(Packages.java.lang.System.getProperty("java.io.tmpdir"), "flow-output-picker-detached").getCanonicalFile();
if (root.isDirectory()) {
	FileUtils.deleteDirectory(root);
}
var model = new java.io.File(root, "_flow/frontbuilder/svelte/model/OutputPicker/src/routes/+page.flow.svelte");
model.getParentFile().mkdirs();
FileUtils.writeStringToFile(model, [
	'<script module>export const _flow = { sourceVersion: 2 };</script><FlowComponent $$id="home" label="Home">',
	'  <Variables>',
	'    <State $$id="reply" type="object" />',
	'  </Variables>',
	'  <Events><OnMount $$id="load"><Actions><CallSequence $$id="listOrders" $$out="page.reply" requestable=".ListOrders" /></Actions></OnMount></Events>',
	'  <Structure><Text $$id="title" text="Orders" /></Structure>',
	'</FlowComponent>',
	''
].join("\n"), "UTF-8");
var engineSource = [
	"version: 1",
	"config:",
	"  frontbuilder:",
	"    svelte:",
	"      target: svelte5",
	"      resourceRoot: " + resourceRoot,
	"      modelPath: " + String(model.getAbsolutePath()),
	""
].join("\n");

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
function request(options) {
	var value = {
		surface: "frontend", builder: "svelte", engineSource: engineSource, projectDir: String(root.getAbsolutePath()), detail: "full"
	};
	Object.keys(options || {}).forEach(function (key) { value[key] = options[key]; });
	return JSON.parse(engine.authoringTree(JSON.stringify(value)));
}

try {
	// The tree of a started engine: the definitions of a node are behind its definitionRef.
	var call = findNode(request(), "listOrders");
	assertTrue(call && call.path, "the call is in the tree");
	var listed = nodeInfo(call);
	assertTrue(listed.definitionRef && listed.propertyDefinitions === undefined,
		"the definitions of a node are shared, behind its definitionRef: " + JSON.stringify(Object.keys(listed)));
	var shared = registries["flow.virtualDefinitions"];
	assertTrue(shared && shared.containsKey(listed.definitionRef), "the shared definition is published");

	// The request of the picker of a property of that node (studio.flowpicker.Get).
	function picked(property, value) {
		var info = nodeInfo(findNode(request({
			focusPath: call.path, property: property, maxDepth: 0, includeBindings: true,
			includeFrontendCatalog: false, includeFlowCatalog: false, bindingDetail: "lazy", bindingValue: value
		}), "listOrders"));
		return info.propertyDefinitions && info.propertyDefinitions[property];
	}
	// The output of the call, an engine attribute: the destination picker, with the States of the page.
	var out = picked("$$out", "page.reply");
	assertTrue(out, "the picker of $$out receives its definition");
	assertTrue(out.kind === "path" && out.mode === "write" && out.editorClass === "flow-path-editor",
		"the output is edited by the destination picker: " + JSON.stringify(out));
	var paths = out.editorContext && out.editorContext.scopes && out.editorContext.scopes.local
		&& out.editorContext.scopes.local.paths || [];
	assertTrue(paths.some(function (entry) { return entry.path === "page.reply"; }),
		"the destination picker lists the State of the page: " + JSON.stringify(out.editorContext));
	assertTrue(JSON.stringify(out.editorContext.destinationPolicy.roots) === JSON.stringify(["page", "layout", "comp", "local"]),
		"the destination picker knows the roots of a destination");
	// The other engine attributes, and a property of the block, as before.
	assertTrue((picked("$$id", "listOrders") || {}).label, "the picker of $$id receives its definition");
	var requestable = picked("requestable", ".ListOrders");
	assertTrue(requestable && requestable.kind === "requestable", "a property of the block keeps its definition: " + JSON.stringify(requestable));
	print("frontend-output-picker-detached-definitions OK");
} finally {
	FileUtils.deleteDirectory(root);
}
