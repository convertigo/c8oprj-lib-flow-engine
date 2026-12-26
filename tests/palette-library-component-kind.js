// The entity table was inserted under the kind "table", that of the plain Table with its data place, and refused.
var engineDir = String(new java.io.File(arguments.length > 0 ? arguments[0] : "_flow").getCanonicalPath());
var __flowEngineDir = engineDir;
var resourceRoot = String(Packages.java.lang.System.getenv("FLOW_FRONTBUILDER_RESOURCE_ROOT") || "");
if (!resourceRoot) throw new Error("FLOW_FRONTBUILDER_RESOURCE_ROOT is required");
var FileUtils = Packages.org.apache.commons.io.FileUtils;
var engine = eval(String(FileUtils.readFileToString(new java.io.File(engineDir, "Engine.js"), "UTF-8")));
var root = java.nio.file.Files.createTempDirectory("flow-library-component-").toFile().getCanonicalFile();
function write(path, lines) { FileUtils.writeStringToFile(new java.io.File(root, path), lines.join("\n") + "\n", "UTF-8"); }
try {
	write("Shop/c8oProject.yaml", ["↑Shop:", "  ↓project [references.ProjectSchemaReference]:", "    projectName: lib_rows"]);
	write("lib_rows/_flow/frontbuilder/svelte/components/RowsTable.flow.svelte", ["<script module>",
		'  export const _meta = {"sourceVersion": 2, "id": "rows.table", "kind": "widget", "runtime": "flow-svelte", "tag": "RowsTable", "label": "RowsTable", "category": "Rows", "description": "Rows.", "properties": {}, "traits": ["ui.block"]};',
		"</script>", "<p>rows</p>"]);
	var page = "Shop/_flow/frontbuilder/svelte/model/Home/src/routes/+page.flow.svelte";
	write(page, ['<script module>export const _flow = { sourceVersion: 2, page: { id: "home", title: "Home" } };</script>',
		'<FlowComponent $$id="home" label="Home"><Structure></Structure></FlowComponent>']);
	var request = { surface: "frontend", builder: "svelte", projectDir: String(new java.io.File(root, "Shop")),
		engineSource: ["version: 1", "config:", "  frontbuilder:", "    svelte:", "      target: svelte5", "      resourceRoot: " + resourceRoot,
			"      modelPath: _flow/frontbuilder/svelte/model/Home/src/routes/+page.flow.svelte", ""].join("\n") };
	function api(name, more) { return JSON.parse(String(engine[name](JSON.stringify(Object.assign({}, request, more))))); }
	var path = "";
	(function walk(nodes) { (nodes || []).forEach(function (node) { if (/routes.*\.structure$/.test(node.path)) path = node.path; walk(node.children); }); })(api("authoringTree", { detail: "full" }).children);
	var palette = api("authoringPalette", { focusPath: path, query: "RowsTable" });
	var item = (palette.items || []).filter(function (each) { return each.id === "rows.table"; })[0];
	if (!item) throw new Error("no item: " + JSON.stringify(palette).substring(0, 600));
	if (item.insert.kind !== "rowsTable" || item.insert.tag !== "RowsTable" || item.insert.id !== "table") throw new Error("kind of the tag: " + JSON.stringify(item.insert));
	print("palette-library-component-kind OK");
} finally {
	FileUtils.deleteQuietly(root);
}
