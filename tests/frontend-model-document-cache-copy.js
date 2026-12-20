// A description of a frontend without binding sources (includeBindings: false) reads the document the caches keep. What
// the targets of its calls say now (a private target, the inputs a Flow declares) is told on a copy of that document:
// the cached document stays as the provider described it, and a later description, after a target changed, does not
// see what the first one told. Written on the cached document, a call stayed private after its target was opened, and
// a parameter kept proposing the inputs of a Flow removed since.
var engineDir = String(new java.io.File(arguments.length > 0 ? arguments[0] : "_flow").getAbsolutePath());
var __flowEngineDir = engineDir;
var FileUtils = Packages.org.apache.commons.io.FileUtils;
var resourceRoot = String(java.lang.System.getenv("FLOW_FRONTBUILDER_RESOURCE_ROOT") || "");
var checks = 0;
function assertTrue(condition, message) { checks++; if (!condition) throw new Error(message); }
assertTrue(resourceRoot, "FLOW_FRONTBUILDER_RESOURCE_ROOT is required");

var root = java.nio.file.Files.createTempDirectory("flow-model-document-cache-copy-").toFile().getCanonicalFile();
// What the engine finds for each Flow: its source, and the accessibility the test gives it.
var access = {};
var missing = {};
function flowFile(name) { return new java.io.File(root, "_flow/flows/" + name + ".flow.js"); }
function __requestableByQName(qname) {
	var parts = String(qname).split(".");
	if (parts.length !== 2 || parts[0] !== "Shop" || missing[parts[1]] || !flowFile(parts[1]).isFile()) return null;
	var project = { getName: function () { return "Shop"; }, getDirPath: function () { return String(root.getAbsolutePath()); } };
	var name = parts[1];
	return {
		getClass: function () { return { getName: function () { return "com.twinsoft.convertigo.beans.flow.Flow"; } }; },
		getProject: function () { return project; },
		getName: function () { return name; },
		getFlowSource: function () { return String(FileUtils.readFileToString(flowFile(name), "UTF-8")); },
		getAllVariables: function () { return new java.util.ArrayList(); },
		getAccessibility: function () { return access[name] || "Public"; }
	};
}
// The caches of the engine, to read the document they keep.
var exposed = {};
var source = String(FileUtils.readFileToString(new java.io.File(engineDir, "Engine.js"), "UTF-8"));
var anchor = "context: typeof context === \"undefined\" ? null : context\n\t\t};\n\t}\n";
var state = "\tvar runtimeState = {";
assertTrue(source.split(anchor).length === 2, "Observation anchor changed: the environment of the requestable service");
assertTrue(source.split(state).length === 2, "Observation anchor changed: the runtime state of the engine");
var engine = eval(source.replace(anchor, "requestableByQName: __requestableByQName, " + anchor)
	.replace(state, "\tvar runtimeState = exposed.runtimeState = {"));

var routes = "_flow/frontbuilder/svelte/model/Shop/src/routes";
var engineSource = ["version: 1", "config:", "  frontbuilder:", "    svelte:", "      target: svelte5",
	"      resourceRoot: " + resourceRoot, "      modelPath: " + routes + "/+page.flow.svelte", ""].join("\n");
FileUtils.writeStringToFile(new java.io.File(root, "c8oProject.yaml"), "↓Shop [core.Project]:\n", "UTF-8");
function writeFlow(name, inputs) {
	FileUtils.writeStringToFile(flowFile(name), ["const _flow = { sourceVersion: 3, inputs: { " + inputs + " } }", "",
		"function " + name + "({ input }) {", "  return { ok: true }", "}", ""].join("\n"), "UTF-8");
}
writeFlow("ListOrders", 'minTotal: { type: "number", default: 0 }, vip: { type: "boolean" }');
writeFlow("Secret", 'token: { type: "string" }');
access.Secret = "Private";
FileUtils.writeStringToFile(new java.io.File(root, routes + "/+page.flow.svelte"), [
	'<script module>export const _flow = { sourceVersion: 2, page: { id: "home", title: "home" } };</script>',
	'<FlowComponent $$id="home"><Variables><State $$id="reply" type="object" /></Variables>',
	'<Events><OnMount><Actions>',
	'<CallSequence $$id="list" $$out="page.reply" requestable=".ListOrders"><Variables><Variable $$id="fresh" name="variable" type="string" value="" /></Variables></CallSequence>',
	'<CallSequence $$id="secret" $$out="page.reply" requestable=".Secret"><Variables><Variable $$id="tok" name="token" type="string" value="" /></Variables></CallSequence>',
	'</Actions></OnMount></Events>',
	'<Structure><Text $$id="title" text="home" /></Structure>',
	'</FlowComponent>', ''
].join("\n"), "UTF-8");

// The documents without binding sources the cache keeps, as text.
function cachedDocuments() {
	var cache = exposed.runtimeState.caches.frontendDocuments;
	var out = {};
	Object.keys(cache.entries || {}).forEach(function (key) {
		if (key.split("\n")[9] === "false") out[key] = JSON.stringify(cache.entries[key].value);
	});
	return out;
}
function documentMisses() { return JSON.parse(engine.cacheInfo()).caches.frontendDocuments.misses; }
// Each description with a tag of its own: the targets change here without a file of the project, so the described tree
// is made again rather than given back by its cache, while the document of the page stays the cached one.
var descriptions = 0;
function describe() {
	return String(engine.describeTree(JSON.stringify({ target: "engine", engineSource: engineSource, project: "Shop",
		projectDir: String(root.getAbsolutePath()), includeBindings: false, tagContext: { description: ++descriptions } })));
}
var told = /FRONTEND_CALLSEQUENCE_PRIVATE|Declared inputs|which is Private|declares no input/;

try {
	var first = describe();
	assertTrue(/FRONTEND_CALLSEQUENCE_PRIVATE/.test(first) && /Declared inputs: minTotal/.test(first),
		"the first description does not tell the private call and the declared inputs: " + (first.match(/FRONTEND_CALL[A-Z_]*/g) || []));
	var kept = cachedDocuments();
	var keys = Object.keys(kept);
	assertTrue(keys.length >= 1, "no document without binding sources is cached");
	keys.forEach(function (key) {
		assertTrue(!told.test(kept[key]), "the cached document holds what the first description told: " + (kept[key].match(told) || [])[0]);
	});

	// The target opened, the other one gone: the second description reads the same cached document.
	var misses = documentMisses();
	access.Secret = "Hidden";
	missing.ListOrders = true;
	var second = describe();
	assertTrue(documentMisses() === misses, "the second description did not read the cached document: " + misses + " -> " + documentMisses());
	assertTrue(!/FRONTEND_CALLSEQUENCE_PRIVATE/.test(second), "the second description still tells the call private");
	assertTrue(!/Declared inputs: minTotal/.test(second), "the second description still proposes the inputs of a Flow gone since");
	var after = cachedDocuments();
	keys.forEach(function (key) {
		assertTrue(after[key] === kept[key], "the cached document changed with the second description");
	});

	// Both back: told again.
	access.Secret = "Private";
	delete missing.ListOrders;
	var third = describe();
	assertTrue(/FRONTEND_CALLSEQUENCE_PRIVATE/.test(third) && /Declared inputs: minTotal/.test(third), "the third description does not tell them again");
} finally {
	FileUtils.deleteDirectory(root);
}
print("frontend-model-document-cache-copy OK (" + checks + " checks)");
