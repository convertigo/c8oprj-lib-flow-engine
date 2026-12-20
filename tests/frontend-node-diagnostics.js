// A page with a problem the library knows about said it in one place only: the list of diagnostics of the builder,
// which the agents read. A person who maintains the page in the tree of a Studio saw nothing (a call to a Flow that
// does not exist, a parameter the Flow does not declare). Each error and warning is now told on the node it names too
// (info.diagnostics), in the description of the frontend and in the tree a change of the page answers, so that a
// Studio marks the node, says the problem in its properties and, when the diagnostic knows its line, marks that line
// in the code editor of the page.
var engineDir = String(new java.io.File(arguments.length > 0 ? arguments[0] : "_flow").getAbsolutePath());
var __flowEngineDir = engineDir;
var resourceRoot = String(Packages.java.lang.System.getenv("FLOW_FRONTBUILDER_RESOURCE_ROOT") || "");
if (!resourceRoot) {
	throw new Error("FLOW_FRONTBUILDER_RESOURCE_ROOT is required");
}
var FileUtils = Packages.org.apache.commons.io.FileUtils;
var checks = 0;
function assertTrue(value, message) {
	checks++;
	if (!value) throw new Error(message);
}

var root = new java.io.File(Packages.java.lang.System.getProperty("java.io.tmpdir"), "flow-node-diagnostics").getCanonicalFile();
if (root.isDirectory()) {
	FileUtils.deleteDirectory(root);
}
var __flowProjectDir = String(root.getAbsolutePath());
function write(path, text) { FileUtils.writeStringToFile(new java.io.File(root, path), text, "UTF-8"); }
function flowFile(name) { return new java.io.File(root, "_flow/flows/" + name + ".flow.js"); }

// Standalone there are no Convertigo objects: the Flows of the project are given as the engine finds them.
function __requestableByQName(qname) {
	var parts = String(qname).split(".");
	if (parts.length !== 2 || parts[0] !== "OrdersDesk" || !flowFile(parts[1]).isFile()) return null;
	return {
		getClass: function () { return { getName: function () { return "com.twinsoft.convertigo.beans.flow.Flow"; } }; },
		getProject: function () { return { getName: function () { return "OrdersDesk"; }, getDirPath: function () { return String(root.getAbsolutePath()); } }; },
		getName: function () { return parts[1]; },
		getFlowSource: function () { return String(FileUtils.readFileToString(flowFile(parts[1]), "UTF-8")); },
		getAllVariables: function () { return new java.util.ArrayList(); },
		getAccessibility: function () { return parts[1] === "InternalOrders" ? "Private" : "Public"; }
	};
}
var source = String(FileUtils.readFileToString(new java.io.File(engineDir, "Engine.js"), "UTF-8"));
var anchor = "context: typeof context === \"undefined\" ? null : context\n\t\t};\n\t}\n";
assertTrue(source.split(anchor).length === 2, "Observation anchor changed: the environment of the requestable service");
// The project is loaded: a Flow that is not found does not exist (a call to it is the warning under test).
var engine = eval(source.replace(anchor, "requestableByQName: __requestableByQName, projectLoaded: function () { return true; }, " + anchor));

write("c8oProject.yaml", "↓OrdersDesk [core.Project]:\n");
write("_flow/flows/ListOrders.flow.js", [
	'const _flow = { sourceVersion: 3, inputs: { minTotal: { type: "number", default: 0 }, limit: { type: "integer", default: 10 } } }',
	'',
	'function ListOrders({ input }) {',
	'  return { orders: [], total: input.minTotal }',
	'}',
	''
].join("\n"));
write("_flow/flows/InternalOrders.flow.js", [
	'const _flow = { sourceVersion: 3, accessibility: "private" }',
	'function InternalOrders() { return { orders: [] } }',
	''
].join("\n"));
// The home page calls a missing Flow and a private Flow, and passes an undeclared parameter.
var model = new java.io.File(root, "_flow/frontbuilder/svelte/model/OrdersDesk/src/routes/+page.flow.svelte");
model.getParentFile().mkdirs();
FileUtils.writeStringToFile(model, [
	'<script module>export const _flow = { sourceVersion: 2 };</script><FlowComponent $$id="home" label="Orders">',
	'  <Variables>',
	'    <State $$id="reply" type="object" />',
	'  </Variables>',
	'  <Events><OnMount $$id="load"><Actions>',
	'    <CallSequence $$id="missing" $$out="page.reply" requestable=".Missing" />',
	'    <CallSequence $$id="listOrders" $$out="page.reply" requestable=".ListOrders"><Variables>'
		+ '<Variable $$id="byTotal" name="minTotal" type="number" value={1000} />'
		+ '<Variable $$id="byRegion" name="region" type="number" value={100} />'
		+ '</Variables></CallSequence>',
	'    <CallSequence $$id="internal" $$out="page.reply" requestable=".InternalOrders" />',
	'  </Actions></OnMount></Events>',
	'  <Structure><Text $$id="title" text="Orders" /></Structure>',
	'</FlowComponent>',
	''
].join("\n"), "UTF-8");
// Another page, whose nodes have the same paths in their own source: a clean call, a route written in another syntax
// (a warning of the page itself, which names no node) and an attribute its tag does not have (an error).
var item = new java.io.File(root, "_flow/frontbuilder/svelte/model/OrdersDesk/src/routes/items/[id]/+page.flow.svelte");
item.getParentFile().mkdirs();
FileUtils.writeStringToFile(item, [
	'<script module>export const _flow = { sourceVersion: 2, page: { id: "item", title: "Item", route: "/items/:id" } };</script><FlowComponent $$id="itemPage" label="Item">',
	'  <Variables>',
	'    <State $$id="reply" type="object" />',
	'  </Variables>',
	'  <Events><OnMount $$id="loadItem"><Actions>',
	'    <CallSequence $$id="listItem" $$out="page.reply" requestable=".ListOrders"><Variables>'
		+ '<Variable $$id="itemTotal" name="minTotal" type="number" value={1} />'
		+ '</Variables></CallSequence>',
	'  </Actions></OnMount></Events>',
	'  <Structure><Text $$id="itemTitle" text="Item" /><a $$id="itemLink" hreff="x">back</a></Structure>',
	'</FlowComponent>',
	''
].join("\n"), "UTF-8");
var engineSource = [
	"version: 1",
	"config:",
	"  frontbuilder:",
	"    svelte:",
	"      target: svelte5",
	"      resourceRoot: " + resourceRoot,
	"      modelPath: " + String(model.getAbsolutePath()),
	""
].join("\n");

function nodeInfo(node) {
	return node && (typeof node.info === "string" ? JSON.parse(node.info) : node.info) || {};
}
function nodeDefinition(node) {
	try { return node && typeof node.definition === "string" ? JSON.parse(node.definition) : node && node.definition || {}; }
	catch (e) { return {}; }
}
function findNode(node, id) {
	if (node && String(nodeDefinition(node).id || "") === id) return node;
	var children = node && node.children || [];
	for (var i = 0; i < children.length; i++) {
		var found = findNode(children[i], id);
		if (found) return found;
	}
	return null;
}
function findKind(node, kind) {
	if (node && node.kind === kind) return node;
	var children = node && node.children || [];
	for (var i = 0; i < children.length; i++) {
		var found = findKind(children[i], kind);
		if (found) return found;
	}
	return null;
}
function told(described, id) {
	var node = findNode(described, id);
	assertTrue(!!node, "the tree has no node " + id);
	return nodeInfo(node).diagnostics;
}
// The nodes that tell something, under a node.
function tellers(node, out) {
	out = out || [];
	if (nodeInfo(node).diagnostics) out.push(String(nodeDefinition(node).id || node.kind));
	(node && node.children || []).forEach(function (child) { tellers(child, out); });
	return out;
}
// The tree as a Studio asks it (without the sources of the bindings), and as an agent asks it.
function tree(studio) {
	var request = { target: "engine", engineSource: engineSource, projectDir: String(root.getAbsolutePath()), detail: "full" };
	if (studio) request.includeBindings = false;
	return { children: JSON.parse(engine.describeTree(JSON.stringify(request))).children };
}

function checkDescription(described, label) {
	// The missing target and undeclared parameter refer to controls in the Studio.
	var missing = told(described, "missing");
	assertTrue(missing && missing.length === 1 && missing[0].severity === "warning" && missing[0].code === "FRONTEND_CALLS_UNKNOWN_FLOW" &&
		/^CallSequence calls \.Missing, which does not exist/.test(missing[0].message) &&
		missing[0].hint === "Create the requestable with this name, or correct the name in Sequence." &&
		missing[0].property === "requestable", label + ": the call to an unknown Flow does not tell it: " + JSON.stringify(missing));
	var region = told(described, "byRegion");
	assertTrue(region && region.length === 1 && region[0].severity === "warning" && region[0].code === "FRONTEND_CALLSEQUENCE_VARIABLE_UNKNOWN" &&
		/"region" is not an input declared by \.ListOrders \(declared inputs: limit, minTotal\)/.test(region[0].message) &&
		region[0].hint === "Choose one of the inputs of .ListOrders in Parameter name, or use Add input under the Inputs node of " +
			".ListOrders to declare an input with this name." &&
		region[0].property === "name",
		label + ": the undeclared parameter does not tell it: " + JSON.stringify(region));
	var internal = told(described, "internal");
	assertTrue(internal && internal.length === 1 && internal[0].severity === "error" && internal[0].code === "FRONTEND_CALLSEQUENCE_PRIVATE" &&
		/^In the Properties of \.InternalOrders, set Accessibility to Hidden or Public/.test(internal[0].hint) &&
		/Authenticated context required/.test(internal[0].hint) && internal[0].hint.indexOf("_flow.") < 0,
		label + ": the private call does not say what to change in Properties: " + JSON.stringify(internal));
	// Told with these keys only: what a Studio shows, and the line of the page when the diagnostic knows it (the
	// call, on the sixth line of its source; its parameter has no line of its own).
	assertTrue(Object.keys(missing[0]).sort().join() === "code,column,hint,line,message,property,severity" &&
		missing[0].line === 6 && missing[0].column > 0 && Object.keys(region[0]).sort().join() === "code,hint,message,property,severity",
		label + ": a node tells more than its problem: " + JSON.stringify([missing[0], region[0]]));
	// Nothing on the declared parameter, on the call that owns the undeclared one, on what contains them.
	["byTotal", "listOrders", "load", "home", "reply", "title"].forEach(function (id) {
		assertTrue(told(described, id) === undefined, label + ": " + id + " tells a problem it does not have: " + JSON.stringify(told(described, id)));
	});
	// The other page has the same paths in its own source: its clean call tells nothing of the home page.
	["listItem", "itemTotal", "loadItem", "itemTitle"].forEach(function (id) {
		assertTrue(told(described, id) === undefined, label + ": " + id + " of the other page tells a problem of the home page: " + JSON.stringify(told(described, id)));
	});
	// A problem of the page that names no node is told by the page; an error is told as an error.
	var route = told(described, "itemPage");
	assertTrue(route && route.length === 1 && route[0].severity === "warning" && route[0].code === "FRONTEND_PAGE_ROUTE_SPELLING" &&
		route[0].property === "route" && /^Write route: "\/items\/\[id\]"/.test(route[0].hint),
		label + ": the page does not tell the problem of its route: " + JSON.stringify(route));
	var link = told(described, "itemLink");
	assertTrue(link && link.length === 1 && link[0].severity === "error" && link[0].code === "FRONTEND_PROPERTY_UNKNOWN" && link[0].property === "hreff",
		label + ": the unknown attribute is not told as an error of its node: " + JSON.stringify(link));
	assertTrue(tellers(described).sort().join() === "byRegion,internal,itemLink,itemPage,missing", label + ": other nodes tell a problem: " + tellers(described).join());
	// The definition of a node is what its source writes: the problem is not part of it.
	assertTrue(String(findNode(described, "missing").definition).indexOf("FRONTEND_CALLS_UNKNOWN_FLOW") < 0, label + ": the definition of a node carries its problem");
	// The builder keeps the whole list, as the agents read it.
	var diagnostics = findKind(described, "frontendBuilder").diagnostics || [];
	var codes = diagnostics.map(function (diagnostic) { return diagnostic.code; }).sort().join();
	assertTrue(codes === "FRONTEND_CALLSEQUENCE_PRIVATE,FRONTEND_CALLSEQUENCE_VARIABLE_UNKNOWN,FRONTEND_CALLS_UNKNOWN_FLOW,FRONTEND_PAGE_ROUTE_SPELLING,FRONTEND_PROPERTY_UNKNOWN",
		label + ": the builder no longer lists the diagnostics: " + codes);
	var byCode = {};
	diagnostics.forEach(function (diagnostic) { byCode[diagnostic.code] = diagnostic; });
	assertTrue(/flow-list/.test(byCode.FRONTEND_CALLS_UNKNOWN_FLOW.hint) &&
		/_flow\.inputs/.test(byCode.FRONTEND_CALLSEQUENCE_VARIABLE_UNKNOWN.next) &&
		/_flow\.accessibility/.test(byCode.FRONTEND_CALLSEQUENCE_PRIVATE.next),
		label + ": the builder lost the source instructions of its diagnostics");
}

try {
	checkDescription(tree(true), "Studio tree");
	// Described again from the documents the caches keep: told once, not once more.
	checkDescription(tree(true), "Studio tree, described again");
	checkDescription(tree(false), "tree with the binding sources");
	checkDescription(tree(false), "tree with the binding sources, described again");

	// A change of the page answers its tree, which replaces its objects in a Studio: it tells what is to fix now.
	function pageRoot(node, file) {
		var info = nodeInfo(node);
		if (info.sourceMutationPath === "frontAst" && String(info.sourcePath) === String(file.getAbsolutePath())) return node;
		var children = node && node.children || [];
		for (var i = 0; i < children.length; i++) {
			var found = pageRoot(children[i], file);
			if (found) return found;
		}
		return null;
	}
	function rename(file, id, value) {
		var current = tree(true);
		var info = nodeInfo(findNode(current, id));
		var answer = JSON.parse(engine.applySourceMutation(JSON.stringify({
			sourceFile: String(file.getCanonicalPath()), source: String(FileUtils.readFileToString(file, "UTF-8")),
			engineSource: engineSource, projectDir: String(root.getAbsolutePath()), authoringRootPath: pageRoot(current, file).path,
			mutation: { op: "replace", path: (info.sourcePropertyMutationPaths || {}).name
				|| info.sourceMutationPath + "." + info.propertyDefinitions.name.definitionPath, value: value }
		})));
		assertTrue(answer.ok === true && typeof answer.source === "string", "the mutation was refused: " + JSON.stringify(answer).substring(0, 600));
		FileUtils.writeStringToFile(file, answer.source, "UTF-8");
		assertTrue(answer.authoringTree && answer.authoringTree.ok === true && answer.authoringTree.children.length === 1,
			"the change of a page does not answer its tree: " + JSON.stringify(answer.authoringTree).substring(0, 400));
		return answer.authoringTree.children[0];
	}
	// The parameter named after a declared input no longer tells anything; the unknown call still does.
	var fixed = rename(model, "byRegion", "limit");
	assertTrue(told(fixed, "byRegion") === undefined, "a parameter corrected still tells its problem: " + JSON.stringify(told(fixed, "byRegion")));
	assertTrue(told(fixed, "missing") && told(fixed, "missing")[0].code === "FRONTEND_CALLS_UNKNOWN_FLOW" &&
		tellers(fixed).sort().join() === "internal,missing",
		"after a change the page no longer tells what is left to fix: " + tellers(fixed).join());
	// A parameter renamed to a name the Flow does not declare tells it at once.
	var broken = rename(model, "byTotal", "zone");
	var zone = told(broken, "byTotal");
	assertTrue(zone && zone.length === 1 && zone[0].severity === "warning" && /"zone" is not an input declared by \.ListOrders/.test(zone[0].message) &&
		zone[0].property === "name" && tellers(broken).sort().join() === "byTotal,internal,missing",
		"a parameter renamed to an undeclared name does not tell it: " + JSON.stringify(zone) + " " + tellers(broken).join());
	// The problems the provider finds are told there too: the page of the route and of the unknown attribute.
	var other = rename(item, "itemTotal", "limit");
	assertTrue(tellers(other).sort().join() === "itemLink,itemPage" && told(other, "itemLink")[0].severity === "error" &&
		told(other, "itemPage")[0].code === "FRONTEND_PAGE_ROUTE_SPELLING",
		"after a change the page no longer tells the problems its provider finds: " + tellers(other).join());
	// And the description that follows agrees.
	var after = tree(true);
	assertTrue(tellers(after).sort().join() === "byTotal,internal,itemLink,itemPage,missing", "the description after the changes disagrees: " + tellers(after).join());
} finally {
	FileUtils.deleteDirectory(root);
}
print("frontend-node-diagnostics OK (" + checks + " checks)");
