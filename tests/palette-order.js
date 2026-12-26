// The palette begins with what a person adds most: the steps of the language in a Flow, the widgets in a page, the
// events its component raises on a node, the actions in an event.
var engineDir = String(new java.io.File(arguments.length > 0 ? arguments[0] : "_flow").getAbsolutePath());
var __flowEngineDir = engineDir;
var resourceRoot = String(Packages.java.lang.System.getenv("FLOW_FRONTBUILDER_RESOURCE_ROOT") || "");
if (!resourceRoot) throw new Error("FLOW_FRONTBUILDER_RESOURCE_ROOT is required");
var FileUtils = Packages.org.apache.commons.io.FileUtils;
var engine = eval(String(FileUtils.readFileToString(new java.io.File(engineDir, "Engine.js"), "UTF-8")));
var root = java.nio.file.Files.createTempDirectory("flow-palette-order-").toFile().getCanonicalFile();
var page = new java.io.File(root, "_flow/frontbuilder/svelte/model/Home/src/routes/+page.flow.svelte");
FileUtils.writeStringToFile(page, [
	'<script module>export const _flow = { sourceVersion: 2, page: { id: "home", title: "Home" } };</script>',
	'<FlowComponent $$id="home" label="Home"><Structure><Button $$id="open" label="Open"><Events><OnClick $$id="openList"><Actions /></OnClick></Events></Button></Structure></FlowComponent>', ''
].join("\n"), "UTF-8");
var engineSource = ["version: 1", "config:", "  frontbuilder:", "    svelte:", "      target: svelte5", "      resourceRoot: " + resourceRoot,
	"      modelPath: " + String(page.getAbsolutePath()), ""].join("\n");
var checks = 0;
function same(actual, expected, message) { checks++; if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(message + ": " + JSON.stringify(actual)); }
function api(name, request) { return JSON.parse(String(engine[name](JSON.stringify(request)))); }
function groups(palette) {
	if (!palette.ok) throw new Error("no palette: " + JSON.stringify(palette).substring(0, 500));
	var out = [];
	palette.items.forEach(function (item) { if (out.indexOf(item.category) < 0) out.push(item.category); });
	return out;
}
function inCategory(palette, category) { return palette.items.filter(function (item) { return item.category === category; }).map(function (item) { return item.insert.tag; }); }

same(groups(api("authoringPalette", { target: "flow", name: "Empty", flowSource: "const _flow = { sourceVersion: 3 }\n\nfunction Empty({ input, config, result }) {\n}\n" })).slice(0, 3),
	["Flow blocks / Core", "Flow blocks / requestable", "Flow blocks / flow"], "a Flow begins with the language and the calls");

function front(name, request) { return api(name, Object.assign({ surface: "frontend", builder: "svelte", engineSource: engineSource, projectDir: String(root.getAbsolutePath()) }, request)); }
var paths = [];
(function walk(nodes) { (nodes || []).forEach(function (node) { paths.push(node.path); walk(node.children); }); })(front("authoringTree", { detail: "full" }).children);
function pathOf(pattern) { return paths.filter(function (path) { return pattern.test(path); })[0]; }
same(groups(front("authoringPalette", { focusPath: pathOf(/routes.*\.structure$/), position: "inside" })).slice(0, 3), ["Svelte / Widgets", "Svelte / Layout", "Svelte / Forms"], "a page begins with the widgets");
var offered = front("authoringPalette", { focusPath: pathOf(/routes.*\.structure$/), position: "inside", limit: 500 }).items.map(function (item) { return item.label; });
same(offered.filter(function (label, index) { return label === "FlowComponent" || offered.indexOf(label) !== index; }), [], "a page offers each component once, and not the root every page has");
var button = front("authoringPalette", { focusPath: pathOf(/\.structure\.open$/), position: "inside" });
same([groups(button)[0], inCategory(button, "Svelte / Events")], ["Svelte / Events", ["OnClick"]], "a button begins with the events it raises");
same(inCategory(button, "Svelte / Other browser events").indexOf("OnClick"), -1, "once");
same(groups(button).pop(), "Svelte / Other browser events", "the other events come last");
var events = front("authoringPalette", { focusPath: pathOf(/\.structure\.open\.events$/), position: "inside" });
same([groups(events)[0], inCategory(events, "Svelte / Events")], ["Svelte / Events", ["OnClick"]], "and so do its Events");
same(groups(front("authoringPalette", { focusPath: pathOf(/\.openList$/), position: "inside" }))[0], "Svelte / Actions", "an event begins with the actions");
print("palette-order OK (" + checks + " checks)");
