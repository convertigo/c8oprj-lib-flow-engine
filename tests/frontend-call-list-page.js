var File = java.io.File, files = Packages.org.apache.commons.io.FileUtils;
var __flowEngineDir = arguments[0];
var provider = String(java.lang.System.getenv("FLOW_FRONTBUILDER_RESOURCE_ROOT"));
var root = java.nio.file.Files.createTempDirectory("frontend-call-list-page-").toFile();
var remote = java.nio.file.Files.createTempDirectory("frontend-call-list-remote-").toFile();
var model = "_flow/frontbuilder/svelte/model/Shop/src/routes/+page.flow.svelte";
var code = "FLOWSCRIPT_LIST_PAGE_UNCHECKED";
var reads = [];
var access = "Hidden";
function assert(condition, message) { if (!condition) throw new Error(message); }
function read(file) { return String(files.readFileToString(file, "UTF-8")); }
function write(dir, path, text) { files.writeStringToFile(new File(dir, path), text, "UTF-8"); }
function notes(items) { return (items || []).filter(function (item) { return item.code === code; }); }
function contract(target) {
	var name = target.split(".").pop();
	var project = target.indexOf("Remote.") === 0 ? "Remote" : "Shop";
	return { target: { kind: name === "legacy" ? "sequence" : "flow", name: name,
		project: project, qname: project + "." + name }, accessibility: access, inputs: {} };
}

try {
	var engine = eval(read(new File(__flowEngineDir, "Engine.js"))
		.replace("function requestableInputContract(target, request) {", "function requestableInputContract(target, request) { return contract(target);")
		.replace("if (!projectDir() || target.project !== current) return [];",
			"if (!projectDir() || target.project !== current) return []; reads.push(target.qname);"));
	var engineSource = ["version: 1", "config:", "  frontbuilder:", "    svelte:", "      target: svelte5",
		"      resourceRoot: " + provider, "      modelPath: " + model].join("\n");
	[root, remote].forEach(function (dir) {
		write(dir, "_flow/blocks/demo/read.block.js", "const _meta = " + JSON.stringify({
			runtime: "rhino", properties: { options: { type: "object", kind: "expression" } },
			outputs: { out: { type: "object", properties: {
				rows: { type: "array" }, hasMore: { type: "boolean" }, total: { type: "number" }
			} } }
		}) + ";\n(function () { return { run: function () { return {}; } }; }());");
	});
	write(root, "c8oProject.yaml", "↓Shop [core.Project]:\n");
	write(remote, "c8oProject.yaml", "↓Remote [core.Project]:\n");
	var sourcePath = "_flow/flows/orders_list.flow.js";
	var source = [
		'const _flow = { sourceVersion: 2 }',
		'function orders_list({ input, config, result }) {',
		'  local.first = demo.read({ options: { limit: 8 } })',
		'  local.second = demo.read({ options: { limit: 9 } })',
		'  local.third = demo.read({ options: { limit: 8 } })',
		'  return { first: local.first.rows, second: local.second.rows, third: local.third.rows }',
		'}'
	].join("\n");
	write(root, sourcePath, source);
	write(remote, sourcePath, source);
	write(root, "_flow/flows/unreadable.flow.js", "function unreadable({ input }) {");
	var page = [
		'<script module>export const _flow = { sourceVersion: 2, page: { id: "home", route: "/", title: "Orders" } };</script>',
		'<FlowComponent $$id="home"><Variables><State $$id="reply" type="object" /></Variables><Events><OnMount $$id="mount"><Actions>',
		'<CallSequence $$id="loadOrders" requestable=".orders_list" $$out="page.reply" />',
		'<CallSequence $$id="loadAgain" requestable="Shop.orders_list" $$out="page.reply" />',
		'<CallSequence $$id="loadRemote" requestable="Remote.orders_list" $$out="page.reply" />',
		'<CallSequence $$id="skipLegacy" requestable=".legacy" $$out="page.reply" />',
		'<CallSequence $$id="skipUnreadable" requestable=".unreadable" $$out="page.reply" />',
		'</Actions></OnMount></Events><Structure><Text $$id="title" text="Orders" /></Structure></FlowComponent>'
	].join("\n");
	write(root, model, page);
	function call(method, args) {
		return JSON.parse(engine[method](JSON.stringify(Object.assign({
			project: "Shop", projectDir: String(root), engineSource: engineSource, includeBindings: false
		}, args))));
	}
	function find(nodes, name) {
		for (var i = 0; i < (nodes || []).length; i++) {
			var node = nodes[i];
			if (node.name === name || node.nodeId === name || JSON.parse(node.definition || "{}").id === name) return node;
			var child = find(node.children, name);
			if (child) return child;
		}
	}
	function diagnostics(node) { return node.diagnostics || JSON.parse(node.info || "{}").diagnostics || []; }
	var request = { target: "engine" };
	var first = call("describeTree", request);
	["loadOrders", "loadAgain"].forEach(function (name) {
		var node = find(first.children, name);
		assert(node, "Missing " + name + ": " + JSON.stringify(first.children.filter(function (node) { return node.name === "frontends"; })).slice(-3800));
		var found = notes(diagnostics(node));
		assert(found.length === 2 && found[0].severity === "info" &&
			found[0].message === "Reads 8 records at most, and the answer does not say if more remain." &&
			found[1].message.indexOf("Reads 9 records") === 0 && found[0].hint.indexOf("In orders_list: Return hasMore") === 0,
			"Expected two distinct notices on " + name + ": " + JSON.stringify(found));
	});
	assert(!notes(diagnostics(find(first.children, "loadRemote"))).length, "Skip notices for another project with the same Flow name");
	assert(JSON.stringify(reads.sort()) === JSON.stringify(["Shop.orders_list", "Shop.unreadable"]),
		"Read each local Flow once: " + JSON.stringify(reads));
	assert(!notes(diagnostics(find(first.children, "skipUnreadable"))).length, "Ignore unreadable Flow");
	reads.length = 0;
	var privateOnly = call("describeTree", Object.assign({}, request, { privateCallsOnly: true }));
	assert(privateOnly.ok && !reads.length && !notes(diagnostics(find(privateOnly.children, "loadOrders"))).length,
		"Private-only tree must skip the notice pass");

	var drafts = {};
	drafts[String(new File(root, sourcePath).getCanonicalPath())] = source.replace(
		"first: local.first.rows, second: local.second.rows, third: local.third.rows",
		"first: local.first, second: local.second, third: local.third");
	var corrected = call("describeTree", Object.assign({}, request, { frontendSourceDrafts: drafts }));
	assert(corrected.ok && !notes(diagnostics(find(corrected.children, "loadOrders"))).length &&
		!notes(diagnostics(find(corrected.children, "loadRemote"))).length &&
		read(new File(root, sourcePath)) === source, "Use the corrected working copy without touching the saved Flow");

	access = "Private";
	var checked = call("authoringTree", { surface: "frontend", sourceFile: model, maxDepth: 20,
		detail: "compact", tagContext: { check: true } });
	var firstError = (checked.diagnostics || []).findIndex(function (item) { return item.severity === "error"; });
	assert(checked.diagnostics.some(function (item) {
		return item.code === "FRONTEND_CALLSEQUENCE_PRIVATE" && item.requestable === "Remote.orders_list";
	}), "Keep the private-call diagnostic for other projects");
	assert(checked.ok && notes(checked.diagnostics).length && firstError >= 0 &&
		firstError < checked.diagnostics.indexOf(notes(checked.diagnostics)[0]),
		"Frontend check gets informational diagnostics after errors");
	print("frontend-call-list-page: passed");
} finally {
	files.deleteDirectory(root);
	files.deleteDirectory(remote);
}
