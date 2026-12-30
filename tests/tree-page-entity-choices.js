// A front property naming a Page (Navigate, LinkButton) or an entity is a choice editor in both Studios: the Pages come
// from the frontend provider, the entities from _flow/data/model.yaml (audit 11/12, A.3). A name not written yet stays
// in the list, so an existing source does not change.
var engineDir = String(new java.io.File(arguments.length > 0 ? arguments[0] : "_flow").getAbsolutePath());
var __flowEngineDir = engineDir;
var resourceRoot = String(Packages.java.lang.System.getenv("FLOW_FRONTBUILDER_RESOURCE_ROOT") || "");
if (!resourceRoot) throw new Error("FLOW_FRONTBUILDER_RESOURCE_ROOT is required");
var FileUtils = Packages.org.apache.commons.io.FileUtils;
var root = java.nio.file.Files.createTempDirectory("flow-page-entity-choices-").toFile().getCanonicalFile();
var __flowProjectDir = String(root.getAbsolutePath());
// Standalone there are no Convertigo objects: the Flow a page calls is given from its source.
function __requestableByQName(qname) {
	var name = String(qname).split(".")[1], file = new java.io.File(root, "_flow/flows/" + name + ".flow.js");
	if (!file.isFile()) return null;
	return {
		getClass: function () { return { getName: function () { return "com.twinsoft.convertigo.beans.flow.Flow"; } }; },
		getProject: function () { return { getName: function () { return "Choices"; }, getDirPath: function () { return String(root); } }; },
		getName: function () { return name; },
		getFlowSource: function () { return String(FileUtils.readFileToString(file, "UTF-8")); },
		getAllVariables: function () { return new java.util.ArrayList(); },
		getAccessibility: function () { return "Public"; }
	};
}
var engineCode = String(FileUtils.readFileToString(new java.io.File(engineDir, "Engine.js"), "UTF-8"));
var anchor = "context: typeof context === \"undefined\" ? null : context\n\t\t};\n\t}\n";
if (engineCode.split(anchor).length !== 2) throw new Error("Anchor changed: the environment of the requestable service");
function __connector(type, name) {
	return { getClass: function () { return { getName: function () { return "com.twinsoft.convertigo.beans.connectors." + type; } }; }, getName: function () { return name; },
		getDatabaseName: function () { return name; } };
}
var projectAnchor = "function originalProject(name) {\n";
if (engineCode.split(projectAnchor).length !== 2) throw new Error("Anchor changed: the project of a name");
var connectors = [__connector("FullSyncConnector", "retaildb"), __connector("HttpConnector", "web"), __connector("FullSyncConnector", "offlinedb")];
function __project() { return { getConnectorsList: function () { return new java.util.ArrayList(connectors); } }; }
var engine = eval(engineCode.replace(anchor, "requestableByQName: __requestableByQName, " + anchor)
	.replace(projectAnchor, projectAnchor + "if (name) return __project();\n"));
function write(relative, lines) { FileUtils.writeStringToFile(new java.io.File(root, relative), lines.join("\n") + "\n", "UTF-8"); }
var routes = "_flow/frontbuilder/svelte/model/Choices/src/routes/";
write(routes + "+page.flow.svelte", [
	'<script module>export const _flow = { sourceVersion: 2, page: { id: "home", title: "Home" } };</script>',
	'<FlowComponent $$id="home" label="Home">',
	'  <Variables><State $$id="kept" type="array" value={[]} /><DerivedBy $$id="open" calculation="return kept.length;" /></Variables>',
	'  <Structure>',
	'    <LinkButton $$id="toList" label="List" page="list" />',
	'    <LinkButton $$id="toGone" label="Gone" page="gone" />',
	'    <Button $$id="open" label="Open">',
	'      <Events><OnClick $$id="openList"><Actions><CallSequence $$id="countries" requestable=".Countries" /><SetValue $$id="keep" target="page.kept" value="@.Countries.countries" /><UpdateList $$id="blank" target="page.kept" value="" /><FullSyncGet $$id="local" database="gone" /><FullSyncReset $$id="reset" /><FullSyncPost $$id="post" /><FullSyncPost $$id="merged" policy="merge" /><Navigate $$id="goList" page="list" /><CallSequence $$id="load" requestable=".Load" /></Actions></OnClick></Events>',
	'    </Button>',
	'    <Table $$id="table"><Columns><Column $$id="plain" label="Title" path="title" /><Column $$id="old" header="Title" field="title" /></Columns></Table>',
	'    <DataTable $$id="cells" columns={[{label:"Title",path:"title",cellSlot:"cell2"}]}><Cell2><Text $$id="cellText" text="@row.title" /></Cell2></DataTable>',
	'    <Pick $$id="chooser" entity="Equipment" />',
	'    <Pick $$id="figures" entity="Site" sort="name" total="area" by="" />',
	'    <Pick $$id="listed" columns={[{path:"label",sent:"label"}]} />',
	'    <Pick $$id="named" entity="Gone" flows={{list:"Sites"}} />',
	'    <Select $$id="country" options="@.Countries.countries" labelField="name" />',
	'    <Select $$id="unknown" options="@.Nowhere.rows" />',
	'    <Select $$id="keptList" options="@page.kept" />',
	'    <ForEach $$id="each" source="@.Countries.countries" context="country"><Children><Select $$id="within" options="@country.regions" /><Table $$id="unfedTable"><Columns><Column $$id="unfedColumn" label="Name" path="name" /></Columns></Table></Children></ForEach>',
	'    <Table $$id="filledTable" source="@page.kept"><Columns><Column $$id="filledColumn" label="Name" path="name" /></Columns></Table>',
	'    <Table $$id="calledTable" source="@.Countries.countries"><Columns><Column $$id="calledColumn" label="Name" path="name" /></Columns></Table>',
	'    <Table $$id="keyed" source="@page.kept" columns={[]} />',
	'    <Image $$id="photo" fit="cover" />',
	'  </Structure>',
	'</FlowComponent>'
]);
write("c8oProject.yaml", ["↓Choices [core.Project]:"]);
write("_flow/flows/Countries.flow.js", ["const _flow = { sourceVersion: 3 }", "", "function Countries({ input, config, result }) {",
	'  result.countries = [{ code: "FR", name: "France", capital: { city: "Paris" }, regions: [{ ref: "IDF" }] }]', "  return result", "}"]);
write(routes + "list/+page.flow.svelte", [
	'<script module>export const _flow = { sourceVersion: 2, page: { id: "list", title: "List" } };</script>',
	'<FlowComponent $$id="listPage" label="List"><Structure><Text $$id="listText" text="List" /><ForEach $$id="each" source={[{zones:[{zone:"A"}]}]} context="country"><Children><Select $$id="elsewhere" options="@country.zones" /></Children></ForEach></Structure></FlowComponent>'
]);
write("_flow/frontbuilder/svelte/components/Pick.flow.svelte", [
	'<script module>',
	'  export const _meta = {"sourceVersion": 2, "id": "pick", "kind": "widget", "runtime": "svelte", "tag": "Pick", "label": "Pick",',
	'    "props": {"entity": {"type": "string", "choices": "entities", "default": "", "description": "Declared model entity name."},',
	'      "columns": {"type": "array", "default": [], "items": {"type": "object", "properties": {"path": {"kind": "path", "current": "item", "sourceProperty": "entity"}, "sent": {"kind": "path", "current": "item", "sourceProperty": "entity", "computed": false}}}},',
	'      "sort": {"type": "string", "default": "", "current": "item", "sourceProperty": "entity", "description": "Sort field."},',
	'      "fixed": {"type": "object", "default": null, "current": "item", "sourceProperty": "entity", "description": "Fixed filter."},',
	'      "searched": {"type": "array", "default": [], "items": {"type": "string", "current": "item", "sourceProperty": "entity"}, "description": "Fields searched."},',
	'      "counts": {"type": "array", "default": [], "items": {"type": "object", "properties": {"entity": {"label": "Entity", "choices": "entities"}}}, "description": "Related counts."},',
	'      "total": {"type": "string", "default": "", "current": "item", "sourceProperty": "entity", "fieldTypes": ["int64", "decimal"], "description": "Field to sum."},',
	'      "by": {"type": "string", "default": "", "current": "item", "sourceProperty": "entity", "fieldTypes": ["boolean", "relation"], "description": "Field to group by."},',
	'      "zone": {"type": "string", "default": "", "suggestions": ["Europe/Paris", "UTC"], "description": "Time zone."},',
	'      "tint": {"type": "string", "default": "", "literalType": "color", "suggestions": ["primary"], "description": "Color."},',
	'      "flows": {"type": "object", "default": null, "calls": ".Gateway", "description": "Flows called instead of Gateway."}},',
	'    "defaults": {"entity": ""}};',
	'</script>',
	'<script>',
	'  let { entity = "" } = $props();',
	'</script>',
	'<span>{entity}</span>'
]);
write("_flow/data/model.yaml", ["version: 2", "entities:", "  Equipment:", "    fields: { label: { type: string }, total: { type: int64, computed: true } }", "  Site:", "    identity: [id]",
	"    fields: { name: { type: string }, area: { type: decimal }, owner: { type: int64, relation: { entity: Equipment } }, open: { type: boolean } }"]);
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
function readTree() {
	return JSON.parse(engine.authoringTree(JSON.stringify({
		surface: "frontend", builder: "svelte", engineSource: engineSource, projectDir: String(root.getAbsolutePath()), detail: "full"
	})));
}
var tree = readTree();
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
var label = definitionOf(tree, "country", "labelField");
assertTrue(JSON.stringify(label["enum"]) === JSON.stringify(["code", "name", "capital", "regions"]) && label.freeText === true && label.editorMode === "choice",
	"the label of an option is one of the fields of the list the call gives: " + JSON.stringify(label));
assertTrue(definitionOf(tree, "unknown", "labelField")["enum"] === undefined, "a call that says nothing of its result leaves the field typed");
// a State holds what an action writes in it: the fields of the result, as the columns of a table list them
[["keptList", "labelField"], ["keptList", "valueField"], ["keyed", "rowKey"]].forEach(function (entry) {
	var field = definitionOf(tree, entry[0], entry[1]);
	assertTrue(JSON.stringify((field["enum"] || []).filter(String)) === JSON.stringify(["code", "name", "capital", "regions"]) && field.freeText === true && field.editorMode === "choice",
		entry.join(".") + " is one of the fields of what the State is given: " + JSON.stringify(field));
});
["filledColumn", "calledColumn"].forEach(function (id) {
	var column = definitionOf(tree, id, "path");
	assertTrue(JSON.stringify(column.editorContext) === '{"scopes":{"row":{"paths":["code","name","capital","regions"]}}}' && column.editorClass === "flow-path-editor",
		"the path of " + id + " is one of the fields of the rows of its table: " + JSON.stringify(column));
});
assertTrue(definitionOf(tree, "plain", "path").editorContext === undefined, "a table that reads nothing leaves the path typed");
assertTrue(definitionOf(tree, "unfedColumn", "path").editorContext === undefined, "so does one within a list: its rows are not those of the list");
var calculation = definitionOf(tree, "open", "calculation");
assertTrue(calculation.editorMode === "custom" && calculation.editorClass === "flow-text-editor", "a code has an editor, not a line of text: " + JSON.stringify(calculation));
var within = definitionOf(tree, "within", "labelField");
assertTrue(JSON.stringify(within["enum"]) === JSON.stringify(["ref"]), "the items of an iteration give their fields too: " + JSON.stringify(within));
var elsewhere = definitionOf(tree, "elsewhere", "labelField");
assertTrue(JSON.stringify(elsewhere["enum"]) === JSON.stringify(["zone"]), "an iteration of the same id in another page keeps its own items: " + JSON.stringify(elsewhere));
// the databases of the project are its FullSync connectors; a database it does not declare is kept and typed
[["local", ["", "offlinedb", "retaildb", "gone"]], ["reset", ["", "offlinedb", "retaildb"]]].forEach(function (entry) {
	var database = definitionOf(tree, entry[0], "database");
	assertTrue(JSON.stringify(database["enum"]) === JSON.stringify(entry[1]) && database.freeText === true && database.editorMode === "choice",
		"the FullSync databases are proposed: " + JSON.stringify(database));
});
// a closed list which is not set, and has no default, holds the choice of no value
var policy = definitionOf(tree, "post", "policy");
assertTrue(JSON.stringify(policy["enum"]) === JSON.stringify(["", "none", "create", "override", "merge"]) && !policy.freeText, "no policy is a choice: " + JSON.stringify(policy));
assertTrue(definitionOf(tree, "merged", "policy")["enum"].indexOf("") < 0, "a policy which is set is not given an empty text");
connectors.push(__connector("FullSyncConnector", "stockdb"));
assertTrue(definitionOf(readTree(), "reset", "database")["enum"].indexOf("stockdb") >= 0, "a connector added since is proposed");
assertTrue(definitionOf(tree, "photo", "fit")["enum"].indexOf("") < 0, "a set list stays as declared: " + JSON.stringify(definitionOf(tree, "photo", "fit")));
assertTrue(definitionOf(tree, "goList", "replace")["enum"].indexOf("") < 0, "a boolean keeps its two values");
var zone = definitionOf(tree, "chooser", "zone"), tint = definitionOf(tree, "chooser", "tint");
assertTrue(JSON.stringify(zone["enum"]) === '["Europe/Paris","UTC"]' && zone.freeText === true && zone.editorMode === "choice",
	"the usual values are proposed, another is typed: " + JSON.stringify(zone));
assertTrue(tint["enum"] === undefined, "a color keeps its own editor: " + JSON.stringify(tint));
[["sort", ["", "id", "name", "area", "owner", "open"]], ["total", ["", "area"]], ["by", ["", "owner", "open"]]].forEach(function (expected) {
	var field = definitionOf(tree, "figures", expected[0]);
	assertTrue(JSON.stringify(field["enum"]) === JSON.stringify(expected[1]) && field.freeText === true, "the fields of the entity which fit " + expected[0] + ": " + JSON.stringify(field));
});
var fixed = definitionOf(tree, "figures", "fixed");
assertTrue(fixed.editorClass === "flow-fields-editor" && Object.keys(fixed.properties).join() === "name,area,owner,open",
	"an object of a component is edited field by field, with the fields of the entity: " + JSON.stringify(fixed));
// what is typed there is an object, never a text: literal values, or the sources of the page, which it keeps as an expression
function object(text) { var out = JSON.parse(engine.propertyValue(JSON.stringify({ propertyDefinition: fixed, text: text }))); return out.ok ? out.value : out.error.message; }
[['{ status: "OPEN", total: 3 }', { status: "OPEN", total: 3 }], ["", {}], ["{}", {}], ['{"name":"A"}', { name: "A" }],
	["{ item: route.params.id }", { mode: "expression", expression: "{ item: route.params.id }" }]].forEach(function (entry) {
	assertTrue(JSON.stringify(object(entry[0])) === JSON.stringify(entry[1]), entry[0] + " is an object: " + JSON.stringify(object(entry[0])));
});
["abc", "5", "null", "{ a: ", '["a"]', "{ a: 1 b }", "@page.row"].forEach(function (text) {
	assertTrue(object(text) === 'Enter an object, such as { status: "OPEN" }.', text + " is refused: " + JSON.stringify(object(text)));
});
var searched = definitionOf(tree, "figures", "searched").items, counted = definitionOf(tree, "figures", "counts").items.properties.entity;
assertTrue(JSON.stringify(searched["enum"]) === '["id","name","area","owner","open"]', "a list of names proposes the fields of the entity: " + JSON.stringify(searched));
assertTrue((counted["enum"] || []).indexOf("Site") >= 0, "an item names one of the entities: " + JSON.stringify(counted));
// The page a change gives back proposes what the described tree does
function nodeInfo(node) { return (typeof node.info === "string" ? JSON.parse(node.info || "{}") : node.info) || {}; }
var model = new java.io.File(root, routes + "+page.flow.svelte"), home = null, photo = findNode(tree, "photo");
(function visit(node) {
	if (!home && nodeInfo(node).sourceMutationPath === "frontAst" && findNode(node, "photo")) home = node;
	(node.children || []).forEach(visit);
})(tree);
assertTrue(home && home.path, "the page in the tree");
var changed = JSON.parse(engine.applySourceMutation(JSON.stringify({ sourceFile: String(model.getCanonicalPath()), source: String(FileUtils.readFileToString(model, "UTF-8")),
	engineSource: engineSource, projectDir: String(root.getAbsolutePath()), authoringRootPath: home.path,
	mutation: { op: "replace", path: nodeInfo(photo).sourceMutationPath + ".props.fit", value: "contain" } })));
assertTrue(changed.ok === true && changed.authoringTree && changed.authoringTree.ok === true, "the page is changed: " + JSON.stringify(changed.error || changed).substring(0, 400));
[["country", "labelField"], ["keptList", "labelField"], ["within", "valueField"], ["keyed", "rowKey"], ["filledColumn", "path"], ["calledColumn", "path"], ["figures", "sort"]].forEach(function (entry) {
	var before = definitionOf(tree, entry[0], entry[1]), after = definitionOf(changed.authoringTree.children[0], entry[0], entry[1]);
	assertTrue((before["enum"] || before.editorContext) && JSON.stringify(after) === JSON.stringify(before),
		entry.join(".") + " keeps its choices after a change: " + JSON.stringify(after) + " for " + JSON.stringify(before));
});
print("tree-page-entity-choices OK (" + checks + " checks)");
