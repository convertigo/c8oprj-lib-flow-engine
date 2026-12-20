// The picker of a property that describes the items of a list (the columns of a block that lists rows) is given the
// fields of one row: the block declares that the path of an item is read in one item of its Source, and the
// definition of the property lists the paths of that item when the page knows its schema. The block is a component of
// the project: the contract is the one any provider block can declare.
var engineDir = String(new java.io.File(arguments.length > 0 ? arguments[0] : "_flow").getAbsolutePath());
var __flowEngineDir = engineDir;
var resourceRoot = String(Packages.java.lang.System.getenv("FLOW_FRONTBUILDER_RESOURCE_ROOT") || "");
if (!resourceRoot) {
	throw new Error("FLOW_FRONTBUILDER_RESOURCE_ROOT is required");
}
var FileUtils = Packages.org.apache.commons.io.FileUtils;
var root = java.nio.file.Files.createTempDirectory("flow-binding-item-paths-").toFile().getCanonicalFile();
var __flowProjectDir = String(root);
var checks = 0;
function assertTrue(value, message) {
	checks++;
	if (!value) throw new Error(message);
}
function write(relative, lines) {
	var file = new java.io.File(root, relative);
	file.getParentFile().mkdirs();
	FileUtils.writeStringToFile(file, lines.join("\n"), "UTF-8");
	return file;
}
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
try {
	write("_flow/frontbuilder/svelte/components/Listing.flow.svelte", [
		'<script module>',
		'  export const _meta = {',
		'    "sourceVersion": 2, "kind": "widget", "runtime": "flow-svelte", "id": "demo.listing", "namespace": "demo",',
		'    "tag": "Listing", "name": "Listing", "label": "Listing", "description": "Lists the rows of a source, one column per field.",',
		'    "props": {',
		'      "source": { "label": "Source", "kind": "binding", "type": "array", "default": [], "description": "Rows listed by the block." },',
		'      "columns": { "label": "Columns", "kind": "binding", "type": "array", "literalType": "array", "default": [],',
		'        "description": "Columns of the listing: { path, label }.",',
		'        "items": { "type": "object", "properties": {',
		'          "path": { "label": "Path", "kind": "path", "current": "item", "sourceProperty": "source" },',
		'          "label": { "label": "Label", "labelOf": "path" } } } },',
		'      "keys": { "label": "Keys", "kind": "binding", "type": "array", "literalType": "array", "default": [],',
		'        "description": "Fields of the row itself.",',
		'        "items": { "type": "object", "properties": {',
		'          "path": { "label": "Path", "kind": "path", "current": "item", "sourceProperty": "source", "nested": false } } } }',
		'    }',
		'  };',
		'</script>',
		'<script>let { source = [], columns = [], keys = [] } = $props();</script>',
		'<ul>{#each source as row}<li>{columns.map((column) => row[column.path]).join(" ")}</li>{/each}</ul>',
		''
	]);
	var model = write("_flow/frontbuilder/svelte/model/ItemPaths/src/routes/+page.flow.svelte", [
		'<script module>export const _flow = { sourceVersion: 2 };</script><FlowComponent $$id="home" label="Home">',
		'  <Variables>',
		'    <State $$id="reply" type="object" value={{"orders": [{"id": "A-1", "customer": "Ada", "total": 12.5, "address": {"city": "Paris", "zip": "75001"}, "tags": ["a"]}], "count": 1}} />',
		'    <State $$id="anything" type="object" />',
		'  </Variables>',
		'  <Structure>',
		'    <Listing $$id="orders" source="@page.reply.orders" columns={[{ path: "id", label: "Id", custom: 1 }]} />',
		'    <Listing $$id="unknown" source="@page.anything.rows" />',
		'    <Listing $$id="written" source={[{ sku: "S-1", stock: 3 }]} />',
		'    <Listing $$id="unset" />',
		'  </Structure>',
		'</FlowComponent>',
		''
	]);
	var engineSource = ["version: 1", "config:", "  frontbuilder:", "    svelte:", "      target: svelte5",
		"      resourceRoot: " + resourceRoot, "      modelPath: " + String(model.getAbsolutePath()), ""].join("\n");
	var engine = eval(String(FileUtils.readFileToString(new java.io.File(engineDir, "Engine.js"), "UTF-8")));
	var base = { surface: "frontend", builder: "svelte", engineSource: engineSource, projectDir: String(root.getAbsolutePath()),
		detail: "full" };
	var tree = JSON.parse(engine.authoringTree(JSON.stringify(base)));
	// The request of the picker of the Studio for one property of one node.
	function picked(id, property, value) {
		var node = findNode(tree, id);
		assertTrue(node && node.path, "the page lists the block " + id);
		var response = JSON.parse(engine.authoringTree(JSON.stringify(Object.assign({}, base, {
			focusPath: node.path, property: property, maxDepth: 0, includeBindings: true, includeFrontendCatalog: false,
			includeFlowCatalog: false, bindingDetail: "lazy", bindingValue: value || ""
		}))));
		var definition = nodeInfo(findNode(response, id)).propertyDefinitions[property];
		assertTrue(definition && definition.items && definition.items.properties && definition.items.properties.path,
			"the definition of " + property + " describes its items: " + JSON.stringify(definition).substring(0, 400));
		assertTrue(Array.isArray(definition.bindingSources) && definition.bindingSources.length > 0,
			"the property still lists its binding sources");
		return definition;
	}
	function paths(definition) {
		return (definition.items.properties.path.paths || []).map(function (entry) { return entry.path + ":" + entry.type; }).join(" ");
	}

	var columns = picked("orders", "columns", JSON.stringify({ mode: "literal", value: [{ path: "id", label: "Id", custom: 1 }] }));
	assertTrue(columns.literalType === "array" && columns.kind === "binding" && columns.type === "array",
		"the property is a binding whose literal is a list: " + JSON.stringify([columns.kind, columns.type, columns.literalType]));
	assertTrue(paths(columns) === "id:string customer:string total:number address:object address.city:string address.zip:string tags:array",
		"the columns are offered the fields of one order, an object by its own fields: " + paths(columns));
	assertTrue(columns.items.properties.label.labelOf === "path" && columns.items.properties.path.sourceProperty === "source",
		"what the block declares for an item is given as it is: " + JSON.stringify(columns.items));
	assertTrue(paths(picked("orders", "keys")) === "id:string customer:string total:number address:object tags:array",
		"a field declared nested: false is offered the fields of the row itself: " + paths(picked("orders", "keys")));
	assertTrue(paths(picked("written", "columns")) === "sku:string stock:number",
		"rows written in the Source give their fields: " + paths(picked("written", "columns")));
	assertTrue(paths(picked("unknown", "columns")) === "" && paths(picked("unset", "columns")) === "",
		"a Source without a known schema, or no Source, lists nothing: the path is typed");

	// The same once the Source changes in a working copy: the picker follows the source of the page.
	var draft = {};
	draft[String(model.getAbsolutePath())] = String(FileUtils.readFileToString(model, "UTF-8"))
		.split('<Listing $$id="unset" />').join('<Listing $$id="unset" source="@page.reply.orders" />');
	base.frontendSourceDrafts = draft;
	tree = JSON.parse(engine.authoringTree(JSON.stringify(base)));
	assertTrue(/^id:string customer:string /.test(paths(picked("unset", "columns"))),
		"a Source chosen in the working copy gives its fields: " + paths(picked("unset", "columns")));
	print("frontend-binding-item-paths-engine OK (" + checks + " checks)");
} finally {
	FileUtils.deleteQuietly(root);
}
