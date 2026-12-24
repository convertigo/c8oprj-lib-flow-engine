// The first page of a frontend, from the Studio: a builder just configured names a model that does not exist yet
// (Missing model). Page on the builder creates this model, at its path; before the fix its path was taken for the
// folder of the routes and the page was written in a folder named +page.flow.svelte, which left the model missing.
// While the model is missing, the recipes that would stay out of the tree (Layout, route folders) are not offered, and
// an action asked with applyFallback goes where the palette of its target offers it (the Missing model node).
var engineDir = new java.io.File(arguments[0]).getCanonicalFile();
var __flowEngineDir = String(engineDir);
var files = Packages.org.apache.commons.io.FileUtils;
var sandbox = java.nio.file.Files.createTempDirectory("flow-first-page-");
var root = java.nio.file.Files.createDirectory(sandbox.resolve("OrdersDesk")).toFile();
var __flowProjectDir = String(root);
var resourceRoot = String(new java.io.File(java.lang.System.getenv("FLOW_FRONTBUILDER_RESOURCE_ROOT")).getCanonicalPath());
// what the Svelte builder item of the palette writes in engine.yaml
var modelPath = "_flow/frontbuilder/svelte/model/SvelteFrontend/src/routes/+page.flow.svelte";
var modelFile = new java.io.File(root, modelPath);
var engineSource = "version: 1\nconfig:\n  frontbuilder:\n    svelte:\n      target: svelte5\n      resourceRoot: " + resourceRoot +
	"\n      privateDir: _private/svelte\n      modelPath: " + modelPath + "\n      buildOutput: DisplayObjects/mobile\n";
var engine = eval(String(files.readFileToString(new java.io.File(engineDir, "Engine.js"), "UTF-8")));
var drafts = {};
var checks = 0;
function check(ok, message) { checks++; if (!ok) throw new Error(message); }
function result(method, options) {
	return JSON.parse(engine[method](JSON.stringify(Object.assign({ target: "engine", engineSource: engineSource, projectDir: __flowProjectDir,
		frontendSourceDrafts: drafts, includeFrontendCatalog: false, includeFlowCatalog: false, includeBindings: false,
		includeTree: false }, options || {}))));
}
function find(node, path) {
	if (!node) return null;
	if (String(node.path || "") === path) return node;
	return (node.children || []).reduce(function (found, child) { return found || find(child, path); }, null);
}
function kinds(node) { return ((node || {}).children || []).map(function (child) { return String(child.kind); }); }
function builder() { return find(result("describeTree", { surface: "frontend", builder: "svelte" }), "frontends.svelte"); }
function ids(focusPath, options) {
	var palette = result("authoringPalette", Object.assign({ surface: "frontend", focusPath: focusPath, position: "inside",
		detail: "compact", applyFallback: true }, options || {}));
	check(palette.ok === true, "palette of " + focusPath + ": " + JSON.stringify(palette.error));
	return { focus: String(palette.focus.path), ids: palette.items.map(function (item) { return String(item.id); }) };
}
function act(id, targetPath, options) {
	return result("authoringMutate", Object.assign({ surface: "frontend",
		action: { id: id, surface: "frontend", builder: "svelte", targetPath: targetPath, position: "inside" } }, options || {}));
}
var PAGE = "frontbuilder.svelte.page", LAYOUT = "frontbuilder.svelte.layout", SEGMENT = "frontbuilder.svelte.routeSegment";

// The builder is configured, its model is missing.
check(kinds(builder()).indexOf("error") >= 0 && kinds(builder()).indexOf("frontendRoutes") < 0,
	"a builder without its model shows Missing model and no routes: " + kinds(builder()));
var missing = ids("frontends.svelte");
check(missing.ids.indexOf(PAGE) >= 0, "Page is offered on a builder without model: " + missing.ids);
[LAYOUT, SEGMENT, "frontbuilder.svelte.routeGroup", "frontbuilder.svelte.routeParam"].forEach(function (id) {
	check(missing.ids.indexOf(id) < 0, id + " would stay out of the tree before the model exists: " + missing.ids);
});
var refused = act(LAYOUT, "frontends.svelte");
check(refused.ok === false && refused.error.code === "INVALID_AUTHORING_ACTION", "Layout is refused before the model: " + JSON.stringify(refused));
var onMissing = ids("frontends.svelte.model");
check(onMissing.focus === "frontends.svelte" && onMissing.ids.indexOf(PAGE) >= 0, "the palette of Missing model is the one of its builder: " + JSON.stringify(onMissing));

// On Windows the path of the model is written with "\" (File.getAbsolutePath). The tree of this project with such a
// path, given to the service as the engine gives it: Page is still the recipe that creates this model, in its folder.
var service = eval(String(files.readFileToString(new java.io.File(engineDir, "modules/flow-tree-service.js"), "UTF-8")));
var windowsRoutes = "C:\\ws\\OrdersDesk\\_flow\\frontbuilder\\svelte\\model\\SvelteFrontend\\src\\routes";
var windowsTree = result("authoringTree", { surface: "frontend", builder: "svelte" });
var windowsBuilder = find(windowsTree, "frontends.svelte");
windowsBuilder.info = JSON.stringify(Object.assign(JSON.parse(windowsBuilder.info), { sourcePath: windowsRoutes + "\\+page.flow.svelte" }));
var pageDescriptor = result("authoringPalette", { surface: "frontend", focusPath: "frontends.svelte", position: "inside", detail: "full" })
	.items.filter(function (item) { return String(item.id) === PAGE; })[0];
windowsTree.descriptors = [pageDescriptor, Object.assign({}, pageDescriptor, { id: LAYOUT, insert: { __frontendCreateSource:
	Object.assign({}, pageDescriptor.insert.__frontendCreateSource, { baseId: "layout", fileName: "+layout.flow.svelte" }) } })];
var windowsDirectories = [];
var windowsIds = service.authoringPaletteFromTreeRequest({ surface: "virtual", definition: {}, focusPath: "frontends.svelte", position: "inside" },
	{}, windowsTree, { normalizeTree: function (value) { return JSON.parse(JSON.stringify(value)); }, compact: JSON.stringify, compactPlain: JSON.stringify,
		raise: function (code, message) { throw new Error(code + ": " + message); },
		planSourceCreation: function (recipe, context) { windowsDirectories.push(String(context.targetDirectory)); return {}; }
	}).items.map(function (item) { return String(item.id); });
check(windowsIds.indexOf(PAGE) >= 0 && windowsIds.indexOf(LAYOUT) < 0, "Page alone is offered before a model whose path is written with \\: " + windowsIds);
check(windowsDirectories.length > 0 && windowsDirectories.every(function (directory) { return directory === windowsRoutes; }),
	"this model is created in its folder: " + windowsDirectories);

// Page on the builder creates the model, at the path of the model.
function createsModel(label, created) {
	check(created.ok === true, label + ": " + JSON.stringify(created.error));
	var paths = Object.keys(created.sourceChanges || {});
	check(paths.length === 1 && String(new java.io.File(paths[0]).getCanonicalPath()) === String(modelFile.getCanonicalPath()),
		label + " creates the model itself, not a file in a folder of its name: " + paths);
	// the temporary folder may be reached through a link (/var on macOS): one of the two paths may be the canonical one
	check(String(new java.io.File(String(created.selectionSourcePath)).getCanonicalPath()) === String(modelFile.getCanonicalPath())
		&& /^frontends\.svelte\.routes\b.*page/.test(String(created.selectionPath)), label + " selects the page it created: " + JSON.stringify(created).substring(0, 600));
	return created.sourceChanges[paths[0]];
}
var source = createsModel("Page on the builder", act(PAGE, "frontends.svelte"));
check(/export const _flow = \{ sourceVersion: 2 \};/.test(source), "the model starts from the header of the Page recipe: " + source);
// The Missing model node: as its palette, with applyFallback; without it the action is answered as before.
check(createsModel("Page on Missing model", act(PAGE, "frontends.svelte.model", { applyFallback: true })) === source, "the same page from the Missing model node");
var strict = act(PAGE, "frontends.svelte.model");
check(strict.ok === false && strict.error.code === "INVALID_AUTHORING_ACTION", "without applyFallback an action stays on its target: " + JSON.stringify(strict));

// The working copy, then the file: the tree shows the routes of the model, without error, ready for the next sources.
[function () { drafts[String(modelFile.getPath())] = source; },
 function () { drafts = {}; files.writeStringToFile(modelFile, source, "UTF-8"); }].forEach(function (apply, index) {
	apply();
	var label = index ? "saved" : "as a working copy";
	var shown = builder();
	check(kinds(shown).indexOf("frontendRoutes") >= 0 && kinds(shown).indexOf("error") < 0, "the model " + label + " shows its routes: " + kinds(shown));
	check(JSON.stringify(shown).indexOf("\"kind\":\"error\"") < 0, "the model " + label + " is read without error: " + JSON.stringify(shown).substring(0, 1500));
	var ready = ids("frontends.svelte");
	check(ready.ids.indexOf(LAYOUT) >= 0 && ready.ids.indexOf(SEGMENT) >= 0, "Layout and Route segment are offered once the model exists (" + label + "): " + ready.ids);
	check(ready.ids.indexOf(PAGE) < 0, "the folder of the routes has its page (" + label + "): " + ready.ids);
});
check(modelFile.isFile(), "the model is a file");

// No builder yet: the palette of Frontends offers the builder.
engineSource = "version: 1\nconfig: {}\n";
var none = ids("frontends");
check(none.ids.length === 1 && none.ids[0] === "frontbuilder.svelte.builder", "Frontends offers the Svelte builder before any builder: " + none.ids);
print("frontend first page: " + checks + " checks");
