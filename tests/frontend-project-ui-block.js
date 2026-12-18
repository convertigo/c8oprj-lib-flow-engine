// A person creates a "Svelte UI block" from the palette of the Svelte builder, then uses it in a page (Studio, 18/12).
// The block is a file of the model, src/lib/components/<namespace>/<Tag>.flow.svelte. While it was an unsaved working
// copy, the tree took the model entry for its file: the block was named by the label of the page ("Orders") and an
// insertion in it targeted the page. And the palette of a page never offered it: the catalog read the components
// beside the model entry (src/routes/components), not the folder the palette creates them in.
var engineDir = new java.io.File(arguments.length > 0 ? arguments[0] : "_flow").getCanonicalFile();
var __flowEngineDir = String(engineDir);
var files = Packages.org.apache.commons.io.FileUtils;
var sandbox = java.nio.file.Files.createTempDirectory("flow-project-ui-block-").toFile().getCanonicalFile();
var root = new java.io.File(sandbox, "OrdersDesk");
var __flowProjectDir = String(root);
var resourceRoot = String(java.lang.System.getenv("FLOW_FRONTBUILDER_RESOURCE_ROOT") || "");
if (!resourceRoot) throw new Error("FLOW_FRONTBUILDER_RESOURCE_ROOT required");
var modelPath = "_flow/frontbuilder/svelte/model/SvelteFrontend/src/routes/+page.flow.svelte";
var page = new java.io.File(root, modelPath);
var checks = 0;
function assert(value, message) { checks++; if (!value) throw new Error(message); }
function write(file, text) { file.getParentFile().mkdirs(); files.writeStringToFile(file, String(text), "UTF-8"); }
write(page, [
	"<script module>export const _flow = { sourceVersion: 2, page: { id: \"home\", route: \"/\", title: \"Orders\" } };</script>",
	"<FlowComponent $$id=\"home\" label=\"Orders\">",
	"  <Structure>",
	"    <Button $$id=\"refresh\" label=\"Refresh\" />",
	"  </Structure>",
	"</FlowComponent>",
	""
].join("\n"));
write(new java.io.File(page.getParentFile(), "+layout.flow.svelte"), [
	"<script module>export const _flow = { sourceVersion: 2 };</script>",
	"<FlowComponent $$id=\"main\" label=\"Main layout\">",
	"  <Structure>",
	"    <PageContent $$id=\"pageContent\" />",
	"  </Structure>",
	"</FlowComponent>",
	""
].join("\n"));
var engineSource = ["version: 1", "config:", "  frontbuilder:", "    svelte:", "      target: svelte5",
	"      resourceRoot: " + resourceRoot, "      modelPath: " + modelPath, ""].join("\n");
var drafts = {};
function request() {
	return { target: "engine", engineSource: engineSource, projectDir: __flowProjectDir, frontendSourceDrafts: drafts,
		sourceRemovals: [], surface: "frontend", builder: "svelte", includeFlowCatalog: false, includeBindings: false };
}
function find(node, predicate) {
	if (!node) return null;
	if (predicate(node)) return node;
	for (var i = 0; i < (node.children || []).length; i++) {
		var found = find(node.children[i], predicate);
		if (found) return found;
	}
	return null;
}
function info(node) { return JSON.parse(node && node.info || "{}"); }
try {
	var engine = eval(String(files.readFileToString(new java.io.File(engineDir, "Engine.js"), "UTF-8")));
	var call = function (method, options) {
		var response = JSON.parse(engine[method](JSON.stringify(Object.assign(request(), options || {}))));
		assert(response.ok !== false, method + ": " + JSON.stringify(response).substring(0, 600));
		return response;
	};
	var tree = function () { return call("describeTree", { detail: "full" }); };
	var pageStructure = function (described) {
		return find(find(described, function (node) { return node.kind === "frontendPage"; }),
			function (node) { return node.kind === "frontendStructure"; });
	};
	var libraryBlock = function (described, path) {
		return find(find(described, function (node) { return node.kind === "frontendLibrary" && /^frontends\.svelte\.library/.test(node.path); }),
			function (node) { return node.kind === "frontendComponent" && info(node).sourcePath === path; });
	};
	var offered = function (described) {
		var palette = call("authoringPalette", { focusPath: pageStructure(described).path, position: "inside", detail: "normal",
			query: "SvelteUiBlock" });
		return (palette.items || []).filter(function (item) { return item.id === "project.svelteUiBlock"; })[0];
	};

	// The palette of the builder creates the block as a working copy, in the components of the model.
	var builder = find(tree(), function (node) { return node.kind === "frontendBuilder"; });
	var creation = call("authoringPalette", { focusPath: builder.path, detail: "normal" }).items.filter(function (item) {
		return item.id === "frontbuilder.svelte.svelteUiBlock";
	})[0];
	assert(creation && creation.authoringAction, "the builder offers the creation of a Svelte UI block");
	var created = call("authoringMutate", { includeTree: false, action: Object.assign({}, creation.authoringAction,
		{ targetPath: builder.path, targetSlotId: creation.targetSlot && creation.targetSlot.id, position: "inside" }) });
	var blockPath = Object.keys(created.sourceChanges || {})[0];
	assert(created.target === "sources" && /\/model\/SvelteFrontend\/src\/lib\/components\/project\/SvelteUiBlock\.flow\.svelte$/.test(blockPath),
		"the block is created in the components of the model: " + blockPath);
	assert(!new java.io.File(blockPath).exists(), "the block is a working copy until the project is saved");
	drafts[blockPath] = created.sourceChanges[blockPath];

	// Unsaved, it is already itself in the tree: its name, its file, not those of the page.
	var unsaved = tree();
	var block = libraryBlock(unsaved, blockPath);
	assert(block, "the Library lists the unsaved block");
	assert(block.summary === "SvelteUiBlock", "the unsaved block has its own name, not the label of the page: " + block.summary);
	assert(info(block).sourceMutationPath !== "frontAst" && String(info(block).frontendInsertSourcePath || blockPath) === blockPath,
		"the unsaved block is not addressed as the page: " + JSON.stringify([info(block).sourceMutationPath, info(block).frontendInsertSourcePath]));

	// The palette of the Structure of a page offers it under its own name, unsaved then saved.
	var item = offered(unsaved);
	assert(item, "the palette of a page offers the unsaved project UI block");
	assert(item.label === "SvelteUiBlock" && item.category === "Project / UI blocks" && item.insert.tag === "SvelteUiBlock",
		"the project UI block is offered under its own name: " + JSON.stringify([item.label, item.category, item.insert]));

	// Inserted, the page uses it.
	var structure = pageStructure(unsaved);
	var inserted = call("applySourceMutation", { sourceFile: String(page), source: String(files.readFileToString(page, "UTF-8")),
		mutation: { op: "insert", path: info(structure).frontendInsertMutationPath, value: item.insert } });
	assert(/<SvelteUiBlock\s[^>]*title="SvelteUiBlock"/.test(inserted.source), "the page source uses the block: " + inserted.source);
	drafts[String(page)] = inserted.source;
	var used = tree();
	assert(!find(used, function (node) { return node.kind === "error"; }), "no source projection error");
	assert(find(pageStructure(used), function (node) { return node.kind === "frontendWidget" && node.type === "SvelteUiBlock"; }),
		"the Structure of the page shows the inserted block");

	// Saved: the same, read from the files.
	Object.keys(drafts).forEach(function (path) { write(new java.io.File(path), drafts[path]); });
	drafts = {};
	var saved = tree();
	assert(libraryBlock(saved, blockPath).summary === "SvelteUiBlock", "the saved block keeps its name");
	assert(offered(saved), "the palette of a page offers the saved project UI block");
	print("frontend-project-ui-block OK (" + checks + " checks)");
} finally {
	files.deleteQuietly(sandbox);
}
