// A Flow is born private, and the preview of the Studio answers with the session of the Studio: a page calling it works
// there, then a browser is refused once the application is deployed. The state of a builder, in the menu of the builder
// (asked again each time, never kept), tells the private requestables its application calls, as the check of its model
// says them, with the sources that call them: each target looked up once. Read with the real provider; only the lookup
// of the requestables is given here, as the engine has no project loaded.
var engineDir = String(new java.io.File(arguments.length > 0 ? arguments[0] : "_flow").getAbsolutePath());
var __flowEngineDir = engineDir;
var IO = Packages.org.apache.commons.io.FileUtils;
var File = java.io.File;
var resourceRoot = String(java.lang.System.getenv("FLOW_FRONTBUILDER_RESOURCE_ROOT") || "");
var checks = 0;
function assertTrue(condition, message) { checks++; if (!condition) throw new Error(message); }
assertTrue(resourceRoot, "FLOW_FRONTBUILDER_RESOURCE_ROOT is required");

// What the engine reads for each target (RequestableObject.getAccessibility; Flow: its header, else private).
var requestables = {
	"Shop.Replay": { kind: "flow", accessibility: "Private" },
	"Shop.Legacy": { kind: "sequence", accessibility: "Private" },
	"Shop.Erp.Stock": { kind: "transaction", accessibility: "Private" },
	"Shop.Listed": { kind: "flow", accessibility: "Hidden" },
	"Shop.Open": { kind: "flow", accessibility: "Public" },
	"lib_Users.Me": { kind: "flow", accessibility: "Private" }
};
var lookups = [];
function contractOf(target) {
	lookups.push(String(target));
	var qname = String(target).charAt(0) === "." ? "Shop" + target : String(target);
	var known = requestables[qname];
	if (!known) {
		return null;
	}
	var parts = qname.split(".");
	var out = { kind: known.kind, project: parts[0], name: parts[parts.length - 1], qname: qname };
	if (parts.length === 3) {
		out.connector = parts[1];
	}
	return { target: out, accessibility: known.accessibility, schema: { type: "object", properties: {} } };
}
var source = String(IO.readFileToString(new File(engineDir, "Engine.js"), "UTF-8"));
var hook = "function requestableInputContract(target, request) {";
assertTrue(source.indexOf(hook) > 0, "The lookup of a requestable stays where the test gives its own");
var engine = eval(source.replace(hook, hook + " return contractOf(target);"));

var root = java.nio.file.Files.createTempDirectory("flow-builder-private-calls-").toFile().getCanonicalFile();
var routes = "_flow/frontbuilder/svelte/model/Shop/src/routes";
function page(path, id, calls) {
	var file = new File(root, routes + path + "/+page.flow.svelte");
	file.getParentFile().mkdirs();
	IO.writeStringToFile(file, [
		'<script module>export const _flow = { sourceVersion: 2, page: { id: "' + id + '", title: "' + id + '" } };</script>',
		'<FlowComponent $$id="' + id + '"><Variables><State $$id="target" type="string" value=".Replay" /></Variables>',
		'<Events><OnMount><Actions>'
	].concat(calls, ['</Actions></OnMount></Events>', '<Structure><Text $$id="title" text="' + id + '" /></Structure>',
		'</FlowComponent>', '']).join("\n"), "UTF-8");
	return file;
}
function call(id, requestable) {
	return '<CallSequence $$id="' + id + '" requestable=' + requestable + ' />';
}
var engineSource = ["version: 1", "config:", "  frontbuilder:", "    svelte:", "      target: svelte5",
	"      resourceRoot: " + resourceRoot, "      modelPath: " + routes + "/+page.flow.svelte", ""].join("\n");
function menu(target) {
	var answer = JSON.parse(engine.contextMenu(JSON.stringify({
		surface: "studio.treeview", target: "engine", engineSource: engineSource, project: "Shop",
		projectDir: String(root.getAbsolutePath()),
		root: { kind: "engine", qname: "Shop.FlowEngine", project: "Shop" },
		targetObject: target
	})));
	assertTrue(answer.ok === true && answer.builders && answer.builders.length === 1, "The menu answers its builder: " + JSON.stringify(answer));
	return answer.builders[0];
}
var engineObject = { kind: "engine", qname: "Shop.FlowEngine", project: "Shop" };
var builderObject = { kind: "frontendBuilder", type: "svelte", path: "frontends.builder_svelte" };

function described() {
	return JSON.parse(engine.cacheInfo()).caches.frontendDocuments.misses;
}
var homeSource = routes + "/+page.flow.svelte";
var ordersSource = routes + "/orders/+page.flow.svelte";

try {
	// The home page calls a private Flow, a hidden one, a public one, a name nothing bears, a target read from a State
	// and a private transaction. The orders page calls the same private Flow under its full name, as its first action
	// too (the same path in its own source), a private classic sequence and a private Flow of another project. A third
	// page calls twice with the old sequence attribute, which the check says for the application, not for a source: each
	// of the two targets is named.
	page("", "home", [call("replay", '".Replay"'), call("listed", '".Listed"'), call("open", '"Shop.Open"'),
		call("missing", '".Missing"'), call("chosen", '"@page.target"'), call("stock", '".Erp.Stock"')]);
	page("/orders", "orders", [call("replay", '"Shop.Replay"'), call("legacy", '".Legacy"'), call("me", '"lib_Users.Me"')]);
	page("/old", "old", ['<CallSequence $$id="audit" sequence="Audit" />', '<CallSequence $$id="purge" sequence="Purge" />']);
	requestables["Shop.Audit"] = { kind: "flow", accessibility: "Private" };
	requestables["Shop.Purge"] = { kind: "flow", accessibility: "Private" };
	// twenty more pages call the same two Flows: the check asks each target once, however many pages call it
	for (var extra = 0; extra < 20; extra++) {
		page("/more" + extra, "more" + extra, [call("replay", '".Replay"'), call("open", '"Shop.Open"')]);
	}
	var moreSources = [];
	for (extra = 0; extra < 20; extra++) {
		moreSources.push(routes + "/more" + extra + "/+page.flow.svelte");
	}

	var state = menu(builderObject).state;
	var expected = [
		{ requestable: "Shop.Replay", project: "Shop", name: "Replay", sources: [homeSource, ordersSource].concat(moreSources) },
		{ requestable: "Shop.Erp.Stock", project: "Shop", connector: "Erp", name: "Stock", sources: [homeSource] },
		{ requestable: "Shop.Legacy", project: "Shop", name: "Legacy", sources: [ordersSource] },
		{ requestable: "lib_Users.Me", project: "lib_Users", name: "Me", sources: [ordersSource] },
		{ requestable: "Shop.Audit", project: "Shop", name: "Audit", sources: [] },
		{ requestable: "Shop.Purge", project: "Shop", name: "Purge", sources: [] }
	];
	function sorted(calls) {
		return JSON.stringify((calls || []).map(function (entry) {
			return Object.assign({}, entry, { sources: entry.sources.slice().sort() });
		}).sort(function (left, right) { return left.requestable < right.requestable ? -1 : 1; }));
	}
	assertTrue(sorted(state.privateCalls) === sorted(expected),
		"One entry per private target, a Flow, a sequence or a transaction, with the sources that call it: " + JSON.stringify(state.privateCalls));
	assertTrue(state.privateCalls.filter(function (entry) { return entry.requestable === "Shop.Replay"; }).length === 1,
		"Pages calling the same Flow, written .Replay and Shop.Replay: one entry");
	assertTrue(/Shop\.Audit/.test(JSON.stringify(state.privateCalls)) && /Shop\.Purge/.test(JSON.stringify(state.privateCalls)),
		"Two private targets of the calls told for the whole application are both named");
	// one lookup per target, in a check of 23 pages and 51 calls: .Replay and Shop.Replay are one target
	var written = {};
	lookups.forEach(function (target) { written[target] = (written[target] || 0) + 1; });
	assertTrue(Object.keys(written).every(function (target) { return written[target] === 1; }) && lookups.length <= 10 &&
		(written[".Replay"] || 0) + (written["Shop.Replay"] || 0) === 1,
		"Each target is looked up once in a check: " + JSON.stringify(written));
	assertTrue(!/Listed|Open|Missing|target/.test(JSON.stringify(state.privateCalls)),
		"A hidden or public target, an unknown name and a target read from a variable are not private calls");
	assertTrue(state.serving === false && state.built === false && state.url === "" && state.productionUrl === "",
		"The state keeps what it told: " + JSON.stringify(state));
	assertTrue(described() === 1, "The model is described once");

	// The next menu tells the same, from the document already described.
	var again = menu(builderObject).state;
	assertTrue(sorted(again.privateCalls) === sorted(expected), "The next menu of the builder tells them too");
	assertTrue(described() === 1, "A second menu on unchanged sources describes nothing again");

	// The menu of a node below, asked at each selection, does not pay the check; nor the one of the engine, which may be
	// kept with its sources while an accessibility changes.
	lookups = [];
	var ofPage = menu({ kind: "frontendPage", type: "page", path: "frontends.builder_svelte.node_routes" }).state;
	assertTrue(ofPage.privateCalls === undefined && lookups.length === 0 && ofPage.serving === false,
		"The menu of a page looks nothing up: " + JSON.stringify(ofPage) + " " + JSON.stringify(lookups));
	var ofEngine = menu(engineObject).state;
	assertTrue(ofEngine.privateCalls === undefined && lookups.length === 0, "The menu of the engine looks nothing up: " + JSON.stringify(lookups));

	// The tree reads the same check whole, for its builder: the two warnings of the calls told for the whole application
	// are both there, each naming its target.
	var tree = String(engine.describeTree(JSON.stringify({
		target: "engine", engineSource: engineSource, project: "Shop", projectDir: String(root.getAbsolutePath())
	})));
	// The same warning is also told on the node it names: the warnings are counted by their text.
	var privateWarnings = {};
	JSON.parse(tree, function (key, value) {
		if (value && typeof value === "object" && value.code === "FRONTEND_CALLS_PRIVATE_FLOW") {
			privateWarnings[String(value.message)] = true;
		}
		return value;
	});
	assertTrue(Object.keys(privateWarnings).length === 2 && /Shop\.Audit, which is private/.test(tree)
		&& /Shop\.Purge, which is private/.test(tree), "The tree tells the warning of each private target: " + JSON.stringify(Object.keys(privateWarnings)));
	var describedWithTree = described();

	// The developer sets the accessibility of the Flow to Hidden: the next menu no longer tells it, while no source of
	// the application changed.
	requestables["Shop.Replay"].accessibility = "Hidden";
	var after = menu(builderObject).state.privateCalls;
	assertTrue(sorted(after) === sorted(expected.slice(1)), "A Flow set to Hidden leaves at the next menu: " + JSON.stringify(after));
	assertTrue(described() === describedWithTree, "The accessibility is read at each menu, the model is not described again");
	["Shop.Erp.Stock", "Shop.Legacy", "lib_Users.Me", "Shop.Audit", "Shop.Purge"].forEach(function (qname) {
		requestables[qname].accessibility = "Hidden";
	});
	var none = menu(builderObject).state.privateCalls;
	assertTrue(none && none.length === 0, "No private call left: an empty list, the check ran: " + JSON.stringify(none));

	// While a source does not parse, the model has no tree: the calls are not known, which is not "none". The menu
	// still answers, without the list.
	requestables["Shop.Legacy"].accessibility = "Private";
	var back = menu(builderObject).state.privateCalls;
	assertTrue(back.length === 1 && back[0].requestable === "Shop.Legacy", "A sequence set back to Private is told again: " + JSON.stringify(back));
	IO.writeStringToFile(new File(root, routes + "/old/+page.flow.svelte"), '<FlowComponent $$id="old"><Structure><Text', "UTF-8");
	var unread = menu(builderObject);
	assertTrue(unread.state.privateCalls === undefined && unread.available === true && unread.commands.serve.enabled === true,
		"A model that does not parse tells no list and keeps its menu: " + JSON.stringify(unread.state));
} finally {
	engine.cacheClear();
	IO.deleteDirectory(root);
}
print("frontend-builder-private-calls OK (" + checks + " checks)");
