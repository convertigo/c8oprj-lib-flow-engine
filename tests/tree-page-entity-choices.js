// A front property naming a Page (Navigate, LinkButton) or an entity is a choice editor in both Studios: the Pages come
// from the frontend provider, the entities from _flow/data/model.yaml (audit 11/12, A.3). A name not written yet stays
// in the list, so an existing source does not change.
var engineDir = String(new java.io.File(arguments.length > 0 ? arguments[0] : "_flow").getAbsolutePath());
var __flowEngineDir = engineDir;
var resourceRoot = String(Packages.java.lang.System.getenv("FLOW_FRONTBUILDER_RESOURCE_ROOT") || "");
if (!resourceRoot) throw new Error("FLOW_FRONTBUILDER_RESOURCE_ROOT is required");
var FileUtils = Packages.org.apache.commons.io.FileUtils;
var engine = eval(String(FileUtils.readFileToString(new java.io.File(engineDir, "Engine.js"), "UTF-8")));
var root = java.nio.file.Files.createTempDirectory("flow-page-entity-choices-").toFile().getCanonicalFile();
function write(relative, lines) { FileUtils.writeStringToFile(new java.io.File(root, relative), lines.join("\n") + "\n", "UTF-8"); }
var routes = "_flow/frontbuilder/svelte/model/Choices/src/routes/";
write(routes + "+page.flow.svelte", [
	'<script module>export const _flow = { sourceVersion: 2, page: { id: "home", title: "Home" } };</script>',
	'<FlowComponent $$id="home" label="Home">',
	'  <Structure>',
	'    <LinkButton $$id="toList" label="List" page="list" />',
	'    <LinkButton $$id="toGone" label="Gone" page="gone" />',
	'    <Button $$id="open" label="Open">',
	'      <Events><OnClick $$id="openList"><Actions><Navigate $$id="goList" page="list" /><CallSequence $$id="load" requestable=".Load" /></Actions></OnClick></Events>',
	'    </Button>',
	'    <Table $$id="table"><Columns><Column $$id="plain" label="Title" path="title" /><Column $$id="old" header="Title" field="title" /></Columns></Table>',
	'    <DataTable $$id="cells" columns={[{label:"Title",path:"title",cellSlot:"cell2"}]}><Cell2><Text $$id="cellText" text="@row.title" /></Cell2></DataTable>',
	'    <Pick $$id="chooser" entity="Equipment" />',
	'    <Pick $$id="listed" columns={[{path:"label",sent:"label"}]} />',
	'    <Pick $$id="named" entity="Gone" flows={{list:"Sites"}} />',
	'  </Structure>',
	'</FlowComponent>'
]);
write(routes + "list/+page.flow.svelte", [
	'<script module>export const _flow = { sourceVersion: 2, page: { id: "list", title: "List" } };</script>',
	'<FlowComponent $$id="listPage" label="List"><Structure><Text $$id="listText" text="List" /></Structure></FlowComponent>'
]);
write("_flow/frontbuilder/svelte/components/Pick.flow.svelte", [
	'<script module>',
	'  export const _meta = {"sourceVersion": 2, "id": "pick", "kind": "widget", "runtime": "svelte", "tag": "Pick", "label": "Pick",',
	'    "props": {"entity": {"type": "string", "choices": "entities", "default": "", "description": "Declared model entity name."},',
	'      "columns": {"type": "array", "default": [], "items": {"type": "object", "properties": {"path": {"kind": "path", "current": "item", "sourceProperty": "entity"}, "sent": {"kind": "path", "current": "item", "sourceProperty": "entity", "computed": false}}}},',
	'      "flows": {"type": "object", "default": null, "calls": ".Gateway", "description": "Flows called instead of Gateway."}},',
	'    "defaults": {"entity": ""}};',
	'</script>',
	'<script>',
	'  let { entity = "" } = $props();',
	'</script>',
	'<span>{entity}</span>'
]);
write("_flow/data/model.yaml", ["version: 2", "entities:", "  Equipment:", "    fields: { label: { type: string }, total: { type: int64, computed: true } }", "  Site:", "    fields: { name: { type: string } }"]);
var engineSource = ["version: 1", "config:", "  frontbuilder:", "    svelte:", "      target: svelte5", "      resourceRoot: " + resourceRoot,
	"      modelPath: " + String(new java.io.File(root, routes + "+page.flow.svelte").getAbsolutePath()), ""].join("\n");

var checks = 0;
function assertTrue(value, message) { checks++; if (!value) throw new Error(message); }
function findNode(node, id) {
	var definition = {};
	try { definition = node && typeof node.definition === "string" ? JSON.parse(node.definition) : node && node.definition || {}; } catch (e) {}
	if (node && (String(node.id || "") === id || String(definition.id || "") === id)) return node;
	var children = node && node.children || [];
	for (var i = 0; i < children.length; i++) { var found = findNode(children[i], id); if (found) return found; }
	return null;
}
function definitionOf(tree, id, name) {
	var node = findNode(tree, id);
	assertTrue(node, "node " + id);
	var info = typeof node.info === "string" ? JSON.parse(node.info) : node.info || {};
	var definitions = info.propertyDefinitions || {};
	var key = Object.keys(definitions).filter(function (key) { return definitions[key].definitionPath === "props." + name || key === name; })[0];
	assertTrue(key, id + "." + name + " in " + JSON.stringify(Object.keys(definitions)));
	return definitions[key];
}
var tree = JSON.parse(engine.authoringTree(JSON.stringify({
	surface: "frontend", builder: "svelte", engineSource: engineSource, projectDir: String(root.getAbsolutePath()), detail: "full"
})));
assertTrue(tree.ok !== false, "the front tree is described: " + JSON.stringify(tree.error || tree.diagnostics || "").substring(0, 800));

var link = definitionOf(tree, "toList", "page");
assertTrue(link.editorMode === "choice" && JSON.stringify(link["enum"]) === JSON.stringify(["", "home", "list"]),
	"LinkButton lists the Pages: " + JSON.stringify(link));
var gone = definitionOf(tree, "toGone", "page");
assertTrue(link.freeText === true, "the Pages are proposed, a typed page is taken too: " + JSON.stringify(link));
assertTrue(JSON.stringify(gone["enum"]) === JSON.stringify(["", "home", "list", "gone"]), "a Page not written yet is kept: " + JSON.stringify(gone["enum"]));
var navigate = definitionOf(tree, "goList", "page");
assertTrue(navigate.editorMode === "choice" && JSON.stringify(navigate["enum"]) === JSON.stringify(["", "home", "list"]),
	"Navigate lists the Pages: " + JSON.stringify(navigate));
var pick = definitionOf(tree, "chooser", "entity");
assertTrue(pick.editorMode === "choice" && JSON.stringify(pick["enum"]) === JSON.stringify(["", "Equipment", "Site"]),
	"an entity property lists the entities of model.yaml: " + JSON.stringify(pick));
function columnPaths(id, name) { return JSON.stringify(definitionOf(tree, id, "columns").items.properties[name || "path"].paths); }
assertTrue(columnPaths("chooser", "sent") === JSON.stringify([{ path: "label", type: "string" }]), "a list of sent fields leaves the computed ones: " + columnPaths("chooser", "sent"));
assertTrue(columnPaths("chooser") === JSON.stringify([{ path: "label", type: "string" }, { path: "total", type: "int64" }]), "a list of columns offers the fields of the entity: " + columnPaths("chooser"));
assertTrue(columnPaths("named") === undefined, "no field for an unknown entity");
function infoOf(id) { var node = findNode(tree, id); return typeof node.info === "string" ? JSON.parse(node.info) : node.info; }
assertTrue(infoOf("chooser").calls === ".Gateway" && infoOf("chooser").propertyDefinitions.calls.readOnly === true, "the Flow a component calls by itself: " + JSON.stringify(definitionOf(tree, "chooser", "flows")));
assertTrue(infoOf("named").calls === undefined, "not when its property names others");
var order = infoOf("named").propertyOrder.filter(function (name) { return ["entity", "columns", "flows", "class", "style", "$$comment", "$$disabled"].indexOf(name) >= 0; });
assertTrue(JSON.stringify(order) === JSON.stringify(["entity", "columns", "flows", "class", "style", "$$comment", "$$disabled"]),
	"the properties keep the order of the component, whichever are set, then the styling, then what every component has: " + JSON.stringify(order));
// a synonym (header of label, field and value of path) is no second field to fill: it shows where the source has it
function fieldsOf(id) { return Object.keys(infoOf(id).propertyDefinitions).filter(function (name) { return ["label", "path", "value", "header", "field", "requestable", "sequence"].indexOf(name) >= 0; }).join(); }
assertTrue(fieldsOf("plain") === "label,path", "a Column has one label and one path: " + fieldsOf("plain"));
assertTrue(fieldsOf("old") === "label,path,header,field", "a written synonym stays editable: " + fieldsOf("old"));
assertTrue(fieldsOf("load") === "requestable", "a call has one Flow to choose: " + fieldsOf("load"));
assertTrue(infoOf("chooser").targetPath === "entities.Equipment" && infoOf("toList").targetPath === undefined, "a component leads to the entity it names: " + JSON.stringify(infoOf("chooser").targetPath));
// the Studio shows an object of a page at its line in the source
var pageLines = String(FileUtils.readFileToString(new java.io.File(root, routes + "+page.flow.svelte"), "UTF-8")).split("\n");
["toList", "goList", "load", "old", "chooser"].forEach(function (id) {
	assertTrue(String(pageLines[Number(infoOf(id).sourceLine) - 1]).indexOf('$$id="' + id + '"') >= 0, "the line of " + id + ": " + infoOf(id).sourceLine);
});
assertTrue(findNode(tree, "cell2").summary === "Cell of Title", "the cell of a column tells its column: " + findNode(tree, "cell2").summary);
// an object or a list of a page reads as in its source, and is typed so
var columnsText = infoOf("listed").propertyTexts.columns, columnsDefinition = infoOf("listed").propertyDefinitions.columns;
assertTrue(columnsText === '[{ path: "label", sent: "label" }]', "the columns read as in the page: " + columnsText);
function typed(text) { return JSON.parse(engine.propertyValue(JSON.stringify({ propertyDefinition: columnsDefinition, text: text }))); }
assertTrue(JSON.stringify(typed(columnsText).value) === '[{"path":"label","sent":"label"}]', "typed as shown, the same columns: " + JSON.stringify(typed(columnsText)));
assertTrue(typed("[{ label: page.title }]").ok === false, "a list of a page holds no expression");
print("tree-page-entity-choices OK (" + checks + " checks)");
