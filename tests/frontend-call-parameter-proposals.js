// A page calls a Flow with parameters (CallSequence > Variable). The name of a parameter proposes the inputs the header
// of the Flow declares, each with its type and its default, and still takes a typed name: a Flow may read an input it
// does not declare, which the page says with a warning, not an error. A parameter named after a number or boolean
// input is edited as such. The "Output schema" of the call shows the result of the Flow, or says how it gets known.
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

var root = new java.io.File(Packages.java.lang.System.getProperty("java.io.tmpdir"), "flow-call-parameter-proposals").getCanonicalFile();
if (root.isDirectory()) {
	FileUtils.deleteDirectory(root);
}
var __flowProjectDir = String(root.getAbsolutePath());
function write(path, text) { FileUtils.writeStringToFile(new java.io.File(root, path), text, "UTF-8"); }
function flowFile(name) { return new java.io.File(root, "_flow/flows/" + name + ".flow.js"); }
function flowSource(name) { return String(FileUtils.readFileToString(flowFile(name), "UTF-8")); }

// Standalone there are no Convertigo objects: the requestables of the project are given as the engine finds them, a
// Flow from its source and a sequence with its variables. The header is read by the real code.
function variable(name, type) {
	return { getName: function () { return name; }, getSchemaType: function () { return type; }, isMultiValued: function () { return false; },
		isRequired: function () { return false; }, getDescription: function () { return ""; } };
}
function __requestableByQName(qname) {
	var parts = String(qname).split(".");
	if (parts.length !== 2 || parts[0] !== "OrdersDesk") return null;
	var project = { getName: function () { return "OrdersDesk"; }, getDirPath: function () { return String(root.getAbsolutePath()); } };
	if (parts[1] === "LegacySearch") {
		var variables = new java.util.ArrayList();
		variables.add(variable("text", "xsd:string"));
		variables.add(variable("limit", "xsd:integer"));
		return {
			getClass: function () { return { getName: function () { return "com.twinsoft.convertigo.beans.core.Sequence"; } }; },
			getProject: function () { return project; },
			getName: function () { return parts[1]; },
			getAllVariables: function () { return variables; },
			getAccessibility: function () { return "Public"; }
		};
	}
	if (!flowFile(parts[1]).isFile()) return null;
	return {
		getClass: function () { return { getName: function () { return "com.twinsoft.convertigo.beans.flow.Flow"; } }; },
		getProject: function () { return project; },
		getName: function () { return parts[1]; },
		getFlowSource: function () { return flowSource(parts[1]); },
		// The variables of the object may lag behind the header: the header is what is read.
		getAllVariables: function () { return new java.util.ArrayList(); },
		getAccessibility: function () { return "Public"; }
	};
}
var source = String(FileUtils.readFileToString(new java.io.File(engineDir, "Engine.js"), "UTF-8"));
var anchor = "context: typeof context === \"undefined\" ? null : context\n\t\t};\n\t}\n";
assertTrue(source.split(anchor).length === 2, "Observation anchor changed: the environment of the requestable service");
var engine = eval(source.replace(anchor, "requestableByQName: __requestableByQName, " + anchor));

write("c8oProject.yaml", "↓OrdersDesk [core.Project]:\n");
var listOrders = [
	'const _flow = { sourceVersion: 3, inputs: { minTotal: { type: "number", default: 0 }, limit: { type: "integer", default: 10 }, vip: { type: "boolean" }, customer: { type: "string", default: "Ada" } } }',
	'',
	'function ListOrders({ input }) {',
	'  return JSON.parse(input.payload)',
	'}',
	''
];
write("_flow/flows/ListOrders.flow.js", listOrders.join("\n"));
// The same header written with the line ends of Windows.
write("_flow/flows/ListOrdersCrlf.flow.js", listOrders.join("\r\n").replace("function ListOrders(", "function ListOrdersCrlf("));
write("_flow/flows/Ping.flow.js", 'const _flow = { sourceVersion: 3 }\n\nfunction Ping({ input }) {\n  return { pong: "pong", echo: input.echo }\n}\n');
var model = new java.io.File(root, "_flow/frontbuilder/svelte/model/OrdersDesk/src/routes/+page.flow.svelte");
model.getParentFile().mkdirs();
function call(id, requestable, variables) {
	return '    <CallSequence $$id="' + id + '" $$out="page.reply" requestable="' + requestable + '"><Variables>' + variables.map(function (entry) {
		return '<Variable $$id="' + entry[0] + '" name="' + entry[1] + '" type="string" value="" />';
	}).join("") + '</Variables></CallSequence>';
}
FileUtils.writeStringToFile(model, [
	'<script module>export const _flow = { sourceVersion: 2 };</script><FlowComponent $$id="home" label="Orders">',
	'  <Variables>',
	'    <State $$id="reply" type="object" />',
	'  </Variables>',
	'  <Events><OnMount $$id="load"><Actions>',
	call("listOrders", ".ListOrders", [["fresh", "variable"], ["byTotal", "minTotal"], ["byLimit", "limit"], ["byVip", "vip"], ["byCustomer", "customer"], ["byRegion", "region"]]),
	call("listCrlf", ".ListOrdersCrlf", [["crlf", "variable"]]),
	call("ping", ".Ping", [["echo", "echo"]]),
	call("legacy", ".LegacySearch", [["legacyText", "text"], ["legacyTypo", "txt"]]),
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
function tree() {
	return JSON.parse(engine.authoringTree(JSON.stringify({ surface: "frontend", builder: "svelte", engineSource: engineSource,
		projectDir: String(root.getAbsolutePath()), detail: "full" })));
}
function definitions(described, id) {
	return nodeInfo(findNode(described, id)).propertyDefinitions || {};
}
function diagnosticsOf(value, out) {
	out = out || [];
	if (Object.prototype.toString.call(value) === "[object Array]") {
		value.forEach(function (entry) { diagnosticsOf(entry, out); });
	} else if (value && typeof value === "object") {
		if (value.code === "FRONTEND_CALLSEQUENCE_VARIABLE_UNKNOWN" && !out.some(function (known) { return known.path === value.path; })) out.push(value);
		Object.keys(value).forEach(function (key) {
			var child = value[key];
			if (typeof child === "string" && child.indexOf("FRONTEND_CALLSEQUENCE_VARIABLE_UNKNOWN") >= 0 && (child.charAt(0) === "{" || child.charAt(0) === "[")) {
				try { child = JSON.parse(child); } catch (e) {}
			}
			if (child && typeof child === "object") diagnosticsOf(child, out);
		});
	}
	return out;
}

function unknownOf(described, requestable, name) {
	return diagnosticsOf(described).filter(function (diagnostic) { return diagnostic.requestable === requestable && diagnostic.variable === name; })[0];
}

try {
	var described = tree();

	// A parameter just added (the palette names it "variable"): its name proposes the declared inputs, in the order of
	// the header, each with its type and its default, and keeps what is typed.
	var fresh = definitions(described, "fresh").name;
	assertTrue(JSON.stringify(fresh["enum"]) === JSON.stringify(["minTotal", "limit", "vip", "customer", "variable"]) && fresh.freeText === true,
		"the name of a parameter does not propose the declared inputs: " + JSON.stringify(fresh));
	assertTrue(fresh.enumLabels.minTotal === "number, default 0" && fresh.enumLabels.limit === "integer, default 10" &&
		fresh.enumLabels.vip === "boolean" && fresh.enumLabels.customer === "string, default Ada",
		"a proposed input does not show its type and its default: " + JSON.stringify(fresh.enumLabels));
	assertTrue(/Declared inputs: minTotal \(number, default 0\), limit \(integer, default 10\), vip \(boolean\), customer \(string, default Ada\)\./.test(fresh.description) &&
		/Another name is sent as it is typed/.test(fresh.description), "the description does not list the inputs: " + fresh.description);

	// The value of a parameter named after a number or a boolean input is edited as a number or a boolean, and stored so.
	assertTrue(definitions(described, "byTotal").value.type === "number" && definitions(described, "byLimit").value.type === "integer" &&
		definitions(described, "byVip").value.type === "boolean", "the value of a typed input is not typed");
	assertTrue(definitions(described, "byTotal").value.kind === "binding" && /Value sent for minTotal \(number, default 0\)/.test(definitions(described, "byTotal").value.description),
		"the value of a parameter does not name its input: " + JSON.stringify(definitions(described, "byTotal").value));
	assertTrue(definitions(described, "byCustomer").value.type === "binding" && definitions(described, "byRegion").value.type === "binding",
		"the value of a text or an undeclared parameter changed its editor");

	// A name the Flow does not declare is said, and the write goes on: a warning, with the declared inputs.
	var region = unknownOf(described, ".ListOrders", "region");
	assertTrue(region && region.severity === "warning" && region.level === "warning" && !region.fix &&
		/"region" is not an input declared by \.ListOrders \(declared inputs: customer, limit, minTotal, vip\)/.test(region.message) &&
		/receives it as input\.region all the same/.test(region.message) && /declare "region" in the _flow\.inputs/.test(region.next),
		"an undeclared input is not a warning that names the declared ones: " + JSON.stringify(region));
	assertTrue(!unknownOf(described, ".ListOrders", "minTotal") && !unknownOf(described, ".ListOrders", "vip"), "a declared input is reported");

	// The same header with the line ends of Windows.
	var crlf = definitions(described, "crlf").name;
	assertTrue(JSON.stringify(crlf["enum"]) === JSON.stringify(["minTotal", "limit", "vip", "customer", "variable"]) &&
		crlf.enumLabels.minTotal === "number, default 0", "a CRLF source does not propose its inputs: " + JSON.stringify(crlf));

	// A Flow without declared input: nothing to propose but the name written, and the page says the Flow declares none.
	var echo = definitions(described, "echo").name;
	assertTrue(JSON.stringify(echo["enum"]) === JSON.stringify(["echo"]) && echo.freeText === true && /\.Ping declares no input\./.test(echo.description),
		"a Flow without input proposes something: " + JSON.stringify(echo));
	var undeclared = unknownOf(described, ".Ping", "echo");
	assertTrue(undeclared && undeclared.severity === "warning" && !undeclared.fix && /\(it declares no input\)/.test(undeclared.message),
		"a parameter of a Flow without input is not a warning: " + JSON.stringify(undeclared));

	// An input declared since is proposed, without a change of the page that names it.
	write("_flow/flows/ListOrders.flow.js", listOrders.join("\n").replace('customer: { type: "string", default: "Ada" }',
		'customer: { type: "string", default: "Ada" }, region: { type: "string", required: true }'));
	var later = tree();
	assertTrue(definitions(later, "fresh").name["enum"].indexOf("region") === 4 && definitions(later, "fresh").name.enumLabels.region === "string, required" &&
		!unknownOf(later, ".ListOrders", "region"), "an input declared since is not proposed: " + JSON.stringify(definitions(later, "fresh").name));

	// The call shows the result of its Flow: how it gets known, then its schema once a developer ran the Flow.
	var before = definitions(described, "listOrders").outputSchema;
	assertTrue(before["default"] === undefined && before.defaultValue === undefined &&
		/Not known yet: run the Flow ListOrders once in the Execution tab/.test(before.description),
		"the Output schema of a call does not say how it gets known: " + JSON.stringify(before));
	var ran = JSON.parse(String(engine.run(JSON.stringify({ flowName: "ListOrders", flowSource: flowSource("ListOrders"), learnResultSchema: true,
		input: { region: "EU", payload: '{"orders":[{"id":1,"amount":12.5}],"count":1}' } }))));
	assertTrue(ran.ok === true && ran.schemaUpdates && ran.schemaUpdates.length === 1, "the run of a developer did not learn the result: " + JSON.stringify(ran));
	var after = definitions(tree(), "listOrders").outputSchema;
	var shown = after["default"] || after.defaultValue;
	assertTrue(shown && shown.properties.orders.items.properties.amount.type === "number" && shown.properties.count.type === "integer" &&
		/Schema of the result of the Flow ListOrders, learned from its runs in the Studio/.test(after.description) && after.readOnly === true,
		"the Output schema of a call does not show the result of its Flow: " + JSON.stringify(after));
	// A later run completes the schema and removes nothing: the call says how the fields of an older version leave.
	assertTrue(/a later run adds what it sees and removes nothing/.test(after.description) &&
		after.description.indexOf("until the file _flow/schemas/ListOrders/result.out.schema.json is removed") > 0,
		"the Output schema of a call does not say that older fields stay: " + after.description);
	// A result read from the code only is shown as such: its types are a reading, a run gives the real ones.
	var fromCode = definitions(tree(), "ping").outputSchema;
	var read = fromCode["default"] || fromCode.defaultValue;
	assertTrue(read && read.properties.pong.type === "string" &&
		/Schema of the result of the Flow Ping, read from its code only: run the Flow once in the Execution tab/.test(fromCode.description),
		"the Output schema of a call does not say that it is read from the code: " + JSON.stringify(fromCode));
	assertTrue(!/outputSchema/.test(String(FileUtils.readFileToString(model, "UTF-8"))), "showing the schema wrote the page");

	// Choosing the name of a declared input also writes its type, and the value typed next is stored as that type:
	// the Flow receives 1000, not "1000". The Studio sends the name, then the value of its field, as texts.
	// As the Studio sends it: with the path of the root of the page in its tree (authoringRootPath), whose answer
	// (authoringTree) replaces the objects of the page in the Studio.
	function pageRoot(node) {
		if (nodeInfo(node).sourceMutationPath === "frontAst") return node;
		var children = node && node.children || [];
		for (var i = 0; i < children.length; i++) {
			var found = pageRoot(children[i]);
			if (found) return found;
		}
		return null;
	}
	function mutate(id, property, value) {
		var current = tree();
		var info = nodeInfo(findNode(current, id));
		var answer = JSON.parse(engine.applySourceMutation(JSON.stringify({
			sourceFile: String(model.getCanonicalPath()), source: String(FileUtils.readFileToString(model, "UTF-8")),
			engineSource: engineSource, projectDir: String(root.getAbsolutePath()), authoringRootPath: pageRoot(current).path,
			mutation: { op: "replace", path: (info.sourcePropertyMutationPaths || {})[property]
				|| info.sourceMutationPath + "." + info.propertyDefinitions[property].definitionPath, value: value }
		})));
		assertTrue(answer.ok === true && typeof answer.source === "string", "the mutation was refused: " + JSON.stringify(answer).substring(0, 600));
		FileUtils.writeStringToFile(model, answer.source, "UTF-8");
		return answer;
	}
	function variableTag(id) {
		return (String(FileUtils.readFileToString(model, "UTF-8")).match(new RegExp("<Variable\\s+\\$\\$id=\"" + id + "\"[^>]*/>")) || [""])[0];
	}
	var named = mutate("fresh", "name", "minTotal");
	assertTrue(/name="minTotal"/.test(variableTag("fresh")) && /type="number"/.test(variableTag("fresh")) &&
		named.results[0].followUp && named.results[0].followUp.value === "number",
		"the name of a number input did not write its type: " + variableTag("fresh"));
	// The objects the Studio shows after this change are those of its answer: the parameter still proposes the
	// declared inputs there, its value is edited as the number its input is, and the call still shows its result.
	// (They were described without any of it: in the Studio a parameter added or renamed proposed nothing.)
	var projected = named.authoringTree && named.authoringTree.ok === true && named.authoringTree.children.length === 1 ? named.authoringTree.children[0] : null;
	assertTrue(projected && findNode(projected, "fresh"), "the change of a page does not answer its tree: " + JSON.stringify(named.authoringTree).substring(0, 400));
	var projectedName = definitions(projected, "fresh").name;
	assertTrue(JSON.stringify(projectedName["enum"]) === JSON.stringify(["minTotal", "limit", "vip", "customer", "region"]) && projectedName.freeText === true &&
		projectedName.enumLabels.limit === "integer, default 10" && /Declared inputs: minTotal \(number, default 0\)/.test(projectedName.description),
		"after a change of the page a parameter no longer proposes the declared inputs: " + JSON.stringify(projectedName));
	assertTrue(definitions(projected, "fresh").value.type === "number" && definitions(projected, "byVip").value.type === "boolean",
		"after a change of the page the value of a typed input is no longer typed: " + JSON.stringify(definitions(projected, "fresh").value));
	var projectedSchema = definitions(projected, "listOrders").outputSchema;
	assertTrue((projectedSchema["default"] || projectedSchema.defaultValue || {}).type === "object" &&
		/Schema of the result of the Flow ListOrders, learned from its runs in the Studio/.test(projectedSchema.description),
		"after a change of the page the call no longer shows the result of its Flow: " + JSON.stringify(projectedSchema));
	mutate("fresh", "value", { mode: "literal", value: "1000" });
	assertTrue(/value=\{1000\}/.test(variableTag("fresh")), "the value of a number parameter is stored as a text: " + variableTag("fresh"));
	mutate("fresh", "name", "vip");
	mutate("fresh", "value", { mode: "literal", value: "true" });
	assertTrue(/type="boolean"/.test(variableTag("fresh")) && /value=\{true\}/.test(variableTag("fresh")),
		"the value of a boolean parameter is stored as a text: " + variableTag("fresh"));
	// A name the Flow does not declare, and the name of a text input, leave the type as it is.
	var undeclaredName = mutate("fresh", "name", "anything");
	assertTrue(/type="boolean"/.test(variableTag("fresh")) && !undeclaredName.results[0].followUp, "an undeclared name changed the type");
	mutate("byCustomer", "name", "customer");
	assertTrue(/type="string"/.test(variableTag("byCustomer")), "the name of a text input changed its type");
	// The variable of a sequence takes its type the same way.
	mutate("legacyTypo", "name", "limit");
	assertTrue(/name="limit"/.test(variableTag("legacyTypo")) && /type="integer"/.test(variableTag("legacyTypo")),
		"the variable of a sequence did not take its type: " + variableTag("legacyTypo"));

	// A parameter the palette adds is an input the call does not send yet, with its type; once all are sent, it keeps
	// the name of the palette.
	function add(callId) {
		var current = tree();
		var answer = JSON.parse(engine.applySourceMutation(JSON.stringify({
			sourceFile: String(model.getCanonicalPath()), source: String(FileUtils.readFileToString(model, "UTF-8")),
			engineSource: engineSource, projectDir: String(root.getAbsolutePath()), authoringRootPath: pageRoot(current).path,
			mutation: { op: "append", path: nodeInfo(findNode(current, callId)).sourceMutationPath + ".slots.variables.children",
				value: { id: "variable", kind: "variable", tag: "Variable", name: "variable", type: "string", value: "" } }
		})));
		assertTrue(answer.ok === true, "the parameter was not added: " + JSON.stringify(answer).substring(0, 600));
		FileUtils.writeStringToFile(model, answer.source, "UTF-8");
		var added = answer.results[0].mutation.value;
		return added.name + ":" + added.type;
	}
	assertTrue(add("listCrlf") === "minTotal:number" && add("listCrlf") === "limit:integer" && add("listCrlf") === "vip:boolean" &&
		add("listCrlf") === "customer:string" && add("listCrlf") === "variable:string", "an added parameter is not an input the call lacks");
	assertTrue(add("ping") === "variable:string", "a Flow without input gave a name to an added parameter");
	assertTrue(/name="minTotal"\s+type="number"/.test(String(FileUtils.readFileToString(model, "UTF-8"))), "the added parameter is not in the page");

	// A sequence keeps its rule: its variables are proposed, another name is an error with its correction.
	var legacy = definitions(described, "legacyText").name;
	assertTrue(JSON.stringify(legacy["enum"]) === JSON.stringify(["text", "limit"]) && legacy.enumLabels.limit === "integer" && legacy.freeText === true,
		"the variables of a sequence are not proposed: " + JSON.stringify(legacy));
	var typo = unknownOf(described, ".LegacySearch", "txt");
	assertTrue(typo && typo.severity === "error" && typo.fix && typo.fix.value === "text" && /Unknown CallSequence variable "txt"/.test(typo.message),
		"an unknown variable of a sequence is no longer an error: " + JSON.stringify(typo));
	assertTrue(!/Flow/.test(definitions(described, "legacy").outputSchema.description || ""), "the Output schema of a sequence speaks of a Flow");
} finally {
	FileUtils.deleteDirectory(root);
}
print("frontend-call-parameter-proposals OK (" + checks + " checks)");
