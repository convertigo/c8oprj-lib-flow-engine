// The blocks a Flow and a page share are added to the actions of an event without the defaults that read a variable of a
// Flow (local.items): in a page they were texts, and a list or an object refused them.
var engineDir = String(new java.io.File(arguments.length > 0 ? arguments[0] : "_flow").getAbsolutePath());
var __flowEngineDir = engineDir;
var resourceRoot = String(Packages.java.lang.System.getenv("FLOW_FRONTBUILDER_RESOURCE_ROOT") || "");
if (!resourceRoot) throw new Error("FLOW_FRONTBUILDER_RESOURCE_ROOT is required");
var FileUtils = Packages.org.apache.commons.io.FileUtils;
var engine = eval(String(FileUtils.readFileToString(new java.io.File(engineDir, "Engine.js"), "UTF-8")));
var root = java.nio.file.Files.createTempDirectory("flow-page-palette-").toFile().getCanonicalFile();
var page = new java.io.File(root, "_flow/frontbuilder/svelte/model/Home/src/routes/+page.flow.svelte");
FileUtils.writeStringToFile(page, [
	'<script module>export const _flow = { sourceVersion: 2, page: { id: "home", title: "Home" } };</script>',
	'<FlowComponent $$id="home" label="Home"><Structure><Button $$id="open" label="Open"><Events><OnClick $$id="openList"><Actions /></OnClick></Events></Button></Structure></FlowComponent>', ''
].join("\n"), "UTF-8");
var engineSource = ["version: 1", "config:", "  frontbuilder:", "    svelte:", "      target: svelte5", "      resourceRoot: " + resourceRoot,
	"      modelPath: " + String(page.getAbsolutePath()), ""].join("\n");
function check(ok, message) { if (!ok) throw new Error(message); }
function api(name, request) {
	return JSON.parse(String(engine[name](JSON.stringify(Object.assign({ surface: "frontend", builder: "svelte", engineSource: engineSource, projectDir: String(root.getAbsolutePath()) }, request)))));
}
var tree = api("authoringTree", { detail: "full" }), event = null;
(function walk(node) { if (node.kind === "frontendEventBlock") event = node; (node.children || []).forEach(walk); })({ children: tree.children });
check(event, "the event is in the tree: " + JSON.stringify(tree.error || "").substring(0, 500));
var palette = api("authoringPalette", { focusPath: event.path, position: "inside", limit: 500 });
var shared = (palette.items || []).filter(function (item) { return String(item.id).indexOf("flow.block.") === 0; });
check(shared.length > 30, "the blocks shared with a Flow are offered: " + JSON.stringify(palette).substring(0, 500));
function scoped(value) { return value && typeof value === "object" ? scoped(value.value) : /^(local|input|config)\./.test(String(value)); }
shared.forEach(function (item) {
	Object.keys(item.properties || {}).forEach(function (name) {
		// the destination of a typed collection stays a variable
		if (item.properties[name].kind === "path") return;
		check(!scoped(item.insert[name]) && !scoped(item.properties[name]["default"]), item.id + "." + name + " reads a variable of a Flow: " + JSON.stringify(item.insert));
	});
});
var search = shared.filter(function (item) { return item.id === "flow.block.list.search"; })[0];
check(search && search.insert.items === undefined && search.insert.caseSensitive.value === false, "the other defaults stay: " + JSON.stringify(search && search.insert));
print("page-palette-flow-blocks OK (" + shared.length + " blocks)");
