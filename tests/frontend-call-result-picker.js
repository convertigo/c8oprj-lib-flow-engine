// A page calls a Flow and writes its result to a State (CallSequence $$out="page.reply"). The picker of a data source
// listed that State with its declared type alone (object) and "No known path yet.": nothing gave it the result of the
// Flow (audit of the Studio, 18/12). The result of a Flow is now learned when a developer runs it in the Studio (the
// engine asks for it with learnResultSchema, never on a plain run), a later run completes it, and the State a call
// writes to takes the schema of that result: the picker lists page.reply.orders, page.reply.orders[0].amount...
// A Flow that never ran in the Studio has no path to list, or the paths its code tells, whose types are a reading and
// not what a run returned (orders: integer for a list): the source says which (pathsOrigin: unknown, code, learned,
// declared) and, while no run told the paths, what to do (pathsHint). requestable.schema says it too (schemaOrigin).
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

var root = new java.io.File(Packages.java.lang.System.getProperty("java.io.tmpdir"), "flow-call-result-picker").getCanonicalFile();
if (root.isDirectory()) {
	FileUtils.deleteDirectory(root);
}
var __flowProjectDir = String(root.getAbsolutePath());
function write(path, text) { FileUtils.writeStringToFile(new java.io.File(root, path), text, "UTF-8"); }
function flowFile(name) { return new java.io.File(root, "_flow/flows/" + name + ".flow.js"); }
function flowSource(name) { return String(FileUtils.readFileToString(flowFile(name), "UTF-8")); }
function resultSchemaFile(name) { return new java.io.File(root, "_flow/schemas/" + name + "/result.out.schema.json"); }
function resultSchema(name) { return JSON.parse(String(FileUtils.readFileToString(resultSchemaFile(name), "UTF-8"))); }

// Standalone there are no Convertigo objects: the Flows of the project are given as the engine finds them, from their
// source. Everything else (the schema of a result, the State a call writes to, the binding sources) is the real code.
function __requestableByQName(qname) {
	var parts = String(qname).split(".");
	if (parts.length !== 2 || parts[0] !== "OrdersDesk" || !flowFile(parts[1]).isFile()) return null;
	return {
		getClass: function () { return { getName: function () { return "com.twinsoft.convertigo.beans.flow.Flow"; } }; },
		getProject: function () { return { getName: function () { return "OrdersDesk"; }, getDirPath: function () { return String(root.getAbsolutePath()); } }; },
		getName: function () { return parts[1]; },
		getFlowSource: function () { return flowSource(parts[1]); },
		getAllVariables: function () { return new java.util.ArrayList(); },
		getAccessibility: function () { return "Public"; }
	};
}
var source = String(FileUtils.readFileToString(new java.io.File(engineDir, "Engine.js"), "UTF-8"));
var anchor = "context: typeof context === \"undefined\" ? null : context\n\t\t};\n\t}\n";
assertTrue(source.split(anchor).length === 2, "Observation anchor changed: the environment of the requestable service");
var engine = eval(source.replace(anchor, "requestableByQName: __requestableByQName, " + anchor));

write("c8oProject.yaml", "↓OrdersDesk [core.Project]:\n");
// The list is built in the Flow: no network. Amounts mix whole and decimal numbers, as real data does.
write("_flow/flows/ListOrders.flow.js", [
	'const _flow = { sourceVersion: 3, inputs: { minTotal: { type: "number", default: 0 }, limit: { type: "integer", default: 10 } } }',
	'',
	'function ListOrders({ input }) {',
	'  const all = [',
	'    { id: 1, customer: "Ada", amount: 1200.5 },',
	'    { id: 2, customer: "Linus", amount: 80 },',
	'    { id: 3, customer: "Grace", amount: 4300 }',
	'  ]',
	'  const orders = all.filter(order => order.amount >= input.minTotal).slice(0, input.limit)',
	'  let total = 0',
	'  for (const order of orders) {',
	'    total += order.amount',
	'  }',
	'  return { orders, total, count: orders.length }',
	'}',
	''
].join("\n"));
// A result the code does not tell: only a run does.
write("_flow/flows/ReadPayload.flow.js", 'const _flow = { sourceVersion: 3, inputs: { payload: { type: "string" } } }\n\nfunction ReadPayload({ input }) {\n  return JSON.parse(input.payload)\n}\n');
write("_flow/flows/ListNames.flow.js", 'const _flow = { sourceVersion: 3 }\n\nfunction ListNames({ input }) {\n  return JSON.parse(input.payload)\n}\n');
// A result the header declares.
write("_flow/flows/ReadStatus.flow.js", 'const _flow = { sourceVersion: 3, outputs: { state: { type: "string" } } }\n\nfunction ReadStatus({ input }) {\n  return JSON.parse(input.payload)\n}\n');
write("_flow/flows/CountOrders.flow.js", 'const _flow = { sourceVersion: 3 }\n\nfunction CountOrders({ input }) {\n  return JSON.parse(input.payload)\n}\n');
write("_flow/flows/ReadByMail.flow.js", 'const _flow = { sourceVersion: 3 }\n\nfunction ReadByMail({ input }) {\n  return JSON.parse(input.payload)\n}\n');
// A Flow that grows: its result has one field when it is first run, more once its code is changed.
function grow(body) { write("_flow/flows/Grow.flow.js", 'const _flow = { sourceVersion: 3 }\n\nfunction Grow({ input }) {\n  return ' + body + '\n}\n'); }
grow('{ count: 1 }');
var model = new java.io.File(root, "_flow/frontbuilder/svelte/model/OrdersDesk/src/routes/+page.flow.svelte");
model.getParentFile().mkdirs();
FileUtils.writeStringToFile(model, [
	'<script module>export const _flow = { sourceVersion: 2 };</script><FlowComponent $$id="home" label="Orders">',
	'  <Variables>',
	'    <State $$id="reply" type="object" />',
	'    <State $$id="payload" type="object" />',
	'    <State $$id="names" type="object" />',
	'    <State $$id="count" type="object" />',
	'    <State $$id="status" type="object" />',
	'    <State $$id="byMail" type="object" />',
	'    <State $$id="grown" type="object" />',
	'  </Variables>',
	'  <Events><OnMount $$id="load"><Actions>',
	'    <CallSequence $$id="listOrders" $$out="page.reply" requestable=".ListOrders" />',
	'    <CallSequence $$id="readPayload" $$out="page.payload" requestable=".ReadPayload" />',
	'    <CallSequence $$id="listNames" $$out="page.names" requestable=".ListNames" />',
	'    <CallSequence $$id="countOrders" $$out="page.count" requestable=".CountOrders" />',
	'    <CallSequence $$id="readStatus" $$out="page.status" requestable=".ReadStatus" />',
	'    <CallSequence $$id="readByMail" $$out="page.byMail" requestable=".ReadByMail" />',
	'    <CallSequence $$id="grow" $$out="page.grown" requestable=".Grow" />',
	'  </Actions></OnMount></Events>',
	'  <Structure><Text $$id="title" text="Orders" /></Structure>',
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

function findNode(node, id) {
	var definition = {};
	try { definition = node && typeof node.definition === "string" ? JSON.parse(node.definition) : node && node.definition || {}; }
	catch (e) {}
	if (node && (String(node.id || "") === id || String(definition.id || "") === id)) return node;
	var children = node && node.children || [];
	for (var i = 0; i < children.length; i++) {
		var found = findNode(children[i], id);
		if (found) return found;
	}
	return null;
}
function nodeInfo(node) {
	return node && (typeof node.info === "string" ? JSON.parse(node.info) : node.info) || {};
}
function tree(options) {
	var value = { surface: "frontend", builder: "svelte", engineSource: engineSource, projectDir: String(root.getAbsolutePath()), detail: "full" };
	Object.keys(options || {}).forEach(function (key) { value[key] = options[key]; });
	return JSON.parse(engine.authoringTree(JSON.stringify(value)));
}
var titlePath = findNode(tree(), "title").path;
// The picker of a property, as the Studio opens it on the State a value reads (studio.flowpicker.Get).
function stateSource(name) {
	var value = { mode: "source", source: { category: "local", name: name, scopeId: "home" }, path: [] };
	var info = nodeInfo(findNode(tree({ focusPath: titlePath, property: "text", maxDepth: 0, includeBindings: true,
		includeFrontendCatalog: false, includeFlowCatalog: false, bindingDetail: "lazy", bindingValue: JSON.stringify(value) }), "title"));
	var sources = info.propertyDefinitions && info.propertyDefinitions.text && info.propertyDefinitions.text.bindingSources || [];
	return sources.filter(function (candidate) { return candidate.label === "page." + name; })[0];
}
function pathType(candidate, path) {
	var entry = (candidate.paths || []).filter(function (row) { return row.path === path; })[0];
	return entry ? String(entry.type) : "";
}
// The answer of requestable.schema, as an agent reads it.
function requestableSchema(name) {
	return JSON.parse(String(engine.requestableSchema(JSON.stringify({ requestable: "." + name, project: "OrdersDesk",
		projectDir: String(root.getAbsolutePath()) }))));
}
function run(name, input, learn) {
	var request = { flowName: name, flowSource: flowSource(name), input: input || {} };
	if (learn) request.learnResultSchema = true;
	return JSON.parse(String(engine.run(JSON.stringify(request))));
}

try {
	// Nothing ran yet. A result the code does not tell has no path: the State says why, and what to do.
	var unknown = stateSource("payload");
	assertTrue(unknown && (unknown.paths || []).length === 0, "a result never seen listed paths: " + JSON.stringify(unknown));
	assertTrue(unknown.pathsOrigin === "unknown" &&
		/No result schema is known for the Flow ReadPayload yet: run it once in the Execution tab/.test(String(unknown.pathsHint)),
		"the State of a Flow never run does not say what to do: " + JSON.stringify(unknown));

	// A result the code tells is listed as the code reads it, and says so: its types are not those of a run (the
	// list of orders is read as a number here), and a human must not take them for the truth.
	var read = stateSource("reply");
	assertTrue(read && read.pathsOrigin === "code" && pathType(read, "orders") !== "" && pathType(read, "orders[0].amount") === "",
		"a result read from the code is not listed as such: " + JSON.stringify(read));
	assertTrue(String(read.pathsHint) === "The result of the Flow ListOrders is read from its code only: run it once in the Execution tab to get its real paths.",
		"the State of a Flow read from its code does not say to run it: " + JSON.stringify(read.pathsHint));
	assertTrue(requestableSchema("ListOrders").schemaOrigin === "code" && requestableSchema("ReadPayload").schemaOrigin === "code",
		"requestable.schema does not say that the schema is read from the code: " + JSON.stringify(requestableSchema("ListOrders").schemaOrigin));
	// The outputs a header declares are the contract of the Flow: nothing to run, nothing to say.
	var declared = stateSource("status");
	assertTrue(declared && declared.pathsOrigin === "declared" && !declared.pathsHint && pathType(declared, "state") === "string" &&
		requestableSchema("ReadStatus").schemaOrigin === "declared", "declared outputs are not told as declared: " + JSON.stringify(declared));

	// A plain run (an application, a production engine) learns nothing.
	var plain = run("ListOrders", { minTotal: 100 });
	assertTrue(plain.result.count === 2 && !resultSchemaFile("ListOrders").exists() && !(plain.schemaUpdates || []).length,
		"a plain run learned the schema of its result");
	run("ReadPayload", { payload: '{"city":"Paris"}' });
	assertTrue(!resultSchemaFile("ReadPayload").exists() && String(stateSource("payload").pathsHint || "") !== "" &&
		stateSource("reply").pathsOrigin === "code", "a plain run made the result known to the picker");

	// The run of a developer in the Studio learns it, beside the schemas of the blocks. A first run without rows tells
	// as much as the code: what the run returned is what is listed (a list of orders, which the code read as a
	// number), and said as learned. The fields of an order wait for a run with rows.
	var learnedEmpty = run("ListOrders", { minTotal: 100000 }, true);
	assertTrue(resultSchemaFile("ListOrders").isFile() && learnedEmpty.schemaUpdates && learnedEmpty.schemaUpdates.length === 1,
		"the run of a developer did not learn the schema of the result");
	var firstRun = stateSource("reply");
	assertTrue(firstRun.pathsOrigin === "learned" && !firstRun.pathsHint && pathType(firstRun, "orders") === "array" &&
		pathType(firstRun, "orders[0].amount") === "" && requestableSchema("ListOrders").schemaOrigin === "learned",
		"the origin does not say what is listed after a first run without rows: " + JSON.stringify(firstRun));
	var learned = run("ListOrders", { minTotal: 100 }, true);
	assertTrue(learned.schemaUpdates && learned.schemaUpdates.length === 1, "a run with rows did not complete the schema of the result");
	var orders = resultSchema("ListOrders");
	assertTrue(orders.type === "object" && orders.properties.orders.type === "array" &&
		orders.properties.orders.items.properties.customer.type === "string" &&
		orders.properties.orders.items.properties.amount.type === "number" && orders.properties.count.type === "integer",
		"whole and decimal amounts are numbers: " + JSON.stringify(orders));

	// An object: the State the call writes to lists the paths of the result, with their types.
	var reply = stateSource("reply");
	assertTrue(reply && reply.schema && reply.schema.type === "object" && !reply.pathsHint && reply.pathsOrigin === "learned" &&
		requestableSchema("ListOrders").schemaOrigin === "learned", "page.reply is not described by the result: " + JSON.stringify(reply));
	assertTrue(pathType(reply, "orders") === "array" && pathType(reply, "orders[0].id") === "integer" &&
		pathType(reply, "orders[0].customer") === "string" && pathType(reply, "orders[0].amount") === "number" &&
		pathType(reply, "total") === "number" && pathType(reply, "count") === "integer",
		"page.reply does not list the paths of the result: " + JSON.stringify(reply.paths));

	// A later run completes what is known and forgets nothing: an answer without rows keeps the fields of a row, a new
	// field is added, and a run that changes nothing writes nothing.
	run("ReadPayload", { payload: '{"city":"Paris","rows":[]}' }, true);
	run("ReadPayload", { payload: '{"city":"Paris","rows":[{"id":1}],"zip":75001}' }, true);
	var again = run("ReadPayload", { payload: '{"city":"Lyon","rows":[]}' }, true);
	var payloadSchema = resultSchema("ReadPayload");
	assertTrue(payloadSchema.properties.city.type === "string" && payloadSchema.properties.zip.type === "integer" &&
		payloadSchema.properties.rows.items.properties.id.type === "integer" && !(again.schemaUpdates || []).length,
		"a later run did not complete the result: " + JSON.stringify(payloadSchema));
	var payload = stateSource("payload");
	assertTrue(!payload.pathsHint && pathType(payload, "city") === "string" && pathType(payload, "rows[0].id") === "integer",
		"the State does not follow the result learned since: " + JSON.stringify(payload));

	// An array of objects, and a scalar: the State is what the call writes, whatever its declared type.
	run("ListNames", { payload: '[{"id":1,"name":"Ada"},{"id":2,"name":"Linus"}]' }, true);
	var names = stateSource("names");
	assertTrue(names.schema.type === "array" && pathType(names, "[0].name") === "string" && pathType(names, "[0].id") === "integer",
		"an array result is not listed by its items: " + JSON.stringify(names));
	run("CountOrders", { payload: "42" }, true);
	var count = stateSource("count");
	assertTrue(count.schema.type === "integer" && (count.paths || []).length === 0 && !count.pathsHint,
		"a scalar result is not a scalar State: " + JSON.stringify(count));

	// A number that becomes an object: the object tells paths, and it stays whatever comes next.
	run("CountOrders", { payload: '{"count":42}' }, true);
	run("CountOrders", { payload: "42" }, true);
	assertTrue(resultSchema("CountOrders").type === "object" && pathType(stateSource("count"), "count") === "integer",
		"a result that became an object kept its former type");

	// A map (keys that are data: e-mails) is offered as itself, never by its keys, in a field as at the root.
	run("ReadByMail", { payload: '{"owner":"team","byMail":{"ada@example.com":{"n":1},"linus@example.com":{"n":2}}}' }, true);
	var byMail = stateSource("byMail");
	assertTrue(byMail.pathsOrigin === "learned" && !byMail.pathsHint && pathType(byMail, "owner") === "string" && pathType(byMail, "byMail") === "object" &&
		(byMail.paths || []).filter(function (row) { return /^byMail./.test(row.path) || /example/.test(row.path); }).length === 0,
		"a map is not offered as itself: " + JSON.stringify(byMail.paths));
	FileUtils.forceDelete(resultSchemaFile("ReadByMail"));
	run("ReadByMail", { payload: '{"ada@example.com":{"n":1}}' }, true);
	var rootMap = stateSource("byMail");
	assertTrue(rootMap.pathsOrigin === "learned" && !rootMap.pathsHint && (rootMap.paths || []).length === 0 && rootMap.schema.type === "object",
		"a result that is a map is not a known result: " + JSON.stringify(rootMap));

	// A learned result that tells less than the code is not the one listed, and is not said to be: a Flow changed since
	// its last run lists the paths read from its code, with what to do. The run that follows makes them learned.
	run("Grow", {}, true);
	var grown = stateSource("grown");
	assertTrue(grown.pathsOrigin === "learned" && !grown.pathsHint && pathType(grown, "count") === "integer" && pathType(grown, "orders") === "",
		"the result of a first run is not the one listed: " + JSON.stringify(grown));
	grow('{ orders: [{ id: 1, amount: 12.5 }], count: 1 }');
	var changed = stateSource("grown");
	assertTrue(changed.pathsOrigin === "code" && /read from its code only: run it once in the Execution tab/.test(String(changed.pathsHint)) &&
		pathType(changed, "orders[0].amount") === "number" && pathType(changed, "count") === "integer" &&
		requestableSchema("Grow").schemaOrigin === "code",
		"paths read from the code of a Flow changed since its last run are told as learned: " + JSON.stringify(changed));
	run("Grow", {}, true);
	var rerun = stateSource("grown");
	assertTrue(rerun.pathsOrigin === "learned" && !rerun.pathsHint && pathType(rerun, "orders[0].amount") === "number" &&
		requestableSchema("Grow").schemaOrigin === "learned", "the run of the changed Flow did not make its paths learned: " + JSON.stringify(rerun));
} finally {
	FileUtils.deleteDirectory(root);
}
print("frontend-call-result-picker OK (" + checks + " checks)");
