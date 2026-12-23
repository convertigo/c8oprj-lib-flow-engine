var engineDir = new java.io.File(arguments[0]).getCanonicalFile();
var __flowEngineDir = String(engineDir);
var project = java.nio.file.Files.createTempDirectory("list-page-diagnostic-").toFile();
var __flowProjectDir = String(project);
var files = Packages.org.apache.commons.io.FileUtils;
var checks = 0;
function read(relative) { return String(files.readFileToString(new java.io.File(engineDir, relative), "UTF-8")); }
function assert(condition, message) { checks++; if (!condition) throw new Error(message); }

try {
	var engine = eval(read("Engine.js").replace("frontendBuilderWarmup();\n\treturn sharedRuntime",
		'api.parseForTest = function (code) { var blocks = loadBlocks(); return { definition: parseFlowScript(blocks, code), blocks: blocks, env: flowScriptValidationEnv() }; };\n\treturn sharedRuntime'));
	var diagnostics = eval(read("modules/flow-script-validation-service.js"));
	var page = { type: "object", properties: { rows: { type: "array" }, columns: { type: "array" }, hasMore: { type: "boolean" }, total: { type: "number" } } };
	function fixtureBlock(name, properties, schema) {
		files.writeStringToFile(new java.io.File(project, "_flow/blocks/" + name + ".block.js"),
			"const _meta = " + JSON.stringify({ runtime: "rhino", properties: properties, outputs: { out: schema } }) +
			";\n(function () { return { run: function () { return {}; } }; }());", "UTF-8");
	}
	var object = { type: "object", kind: "expression" };
	var number = { type: "number", kind: "expression" };
	fixtureBlock("demo/read", { options: object }, page);
	fixtureBlock("demo/nested", { limit: Object.assign({ default: 50 }, number), offset: number },
		{ type: "object", properties: { page: page } });
	fixtureBlock("entity/list", { options: object }, page);

	function check(body, options, header) {
		var parsed = engine.parseForTest((header || "") + "function Demo({ input, result }) {\n" + body + "\n}");
		return diagnostics.listPageDiagnostics(parsed.definition, parsed.blocks, parsed.env, options);
	}
	var list = "local.page = demo.read({ options: { limit: 8 } })\n";
	var items = "return { items: local.page.rows }";
	var found = check(list + items);
	assert(found.length === 1 && found[0].severity === "info" && found[0].line === 2 &&
		found[0].path === "/nodes/0" && found[0].block === "demo.read" && /8 records/.test(found[0].message),
		"Reports the generic read on its own step: " + JSON.stringify(found));
	assert(check("local.page = demo.nested({ limit: 8 })\nreturn local.page.page.rows").length === 1, "Nested page");
	assert(check(list + "local.alias = local.page\nresult.items = list.filter({ items: local.alias.rows, where: current.id > 0 })").length === 1,
		"Rows flow through aliases and transforms");
	assert(check(list + 'result.label = "local.page.hasMore"\n' + items).length === 1, "A string is not a read");
	assert(check(list + 'result.items = list.pluck({ items: local.page.rows, path: "id" })').length === 1,
		"Rows flow through an array-producing block");
	assert(check(list + items, {}, "const _flow = { sourceVersion: 3 }\n").length === 1, "Version 3 reader");
	assert(check(list + 'json.array({path: "result.items", itemType: {type: "object"}})\n' +
		'forEach({items: local.page.rows, $$nodes: function () { json.push({path: "result.items", value: {id: current.id}}) }})').length === 1,
		"Iterated rows are assembled into the result");
	assert(check(list + "if (local.page.rows.length === 0) { return {} }\n" + items).length === 1, "Length guard with rows returned");
	assert(check(list + "return local.page.rows || []").length === 1, "Rows with an empty-array fallback");
	assert(check(list + "return input.visible ? local.page.rows : []", {}, "const _flow = { sourceVersion: 3 }\n").length === 1,
		"Version 3 conditional response with rows");
	assert(check(list + "return { label: `Rows: ${local.page.rows || []}` }").length === 0, "A text that quotes the rows is not a list");
	["0", '"0"'].forEach(function (offset) {
		assert(check(list.replace("limit: 8", "limit: 8, offset: " + offset) + items).length === 1,
			"A fixed first page stays partial with offset " + offset);
	});
	assert(check(list.replace("limit: 8", "limit: 8, offset: 2") + items).length === 0, "A nonzero offset is pagination");
	assert(check(list.replace("limit: 8", "limit: 8, offset: input.offset") + items).length === 0, "A caller offset is pagination");
	assert(check(list.replace("demo.read", "entity.list") + "// @flow-disabled\nresult.count = local.page.rows.length\n" + items).length === 1,
		"A disabled count does not hide the page information");
	[
		list.replace("limit: 8", "limit: input.limit") + items,
		list.replace("limit: 8", "limit: 4 + 4") + items,
		list.replace("limit: 8", 'limit: "8"') + items,
		list.replace("limit: 8", "limit: 1") + items,
		list.replace("limit: 8", "limit: 8, cursor: input.cursor") + items,
		"// @flow-disabled\n" + list + items,
		list + "return { items: local.page.rows, total: local.page.total }",
		list + 'local.more = local.page["hasMore"]\n' + items,
		list + "return local.page",
		list + "return { first: local.page.rows[0] }",
		list + "return local.page.columns",
		list + "return { any: local.page.rows.length > 0 }",
		list + "forEach({items: local.page.rows, $$nodes: function () { log.info({message: current.id}) }})",
		list + "result.items = local.page.rows\nresult.items = []",
		list + "result.items = local.page.rows\nreturn false",
		list.replace("demo.read", "entity.list") + "return {items: local.page.rows, n: local.page.rows.length}"
	].forEach(function (body, index) {
		var found = check(body);
		assert(found.length === 0, "Excluded fixture " + index + ": " + JSON.stringify(found));
	});
	var omitted = "local.page = demo.read({})\n" + items;
	assert(check(omitted)[0].message === "Reads one page of records, as no limit is written, and the answer does not say if more remain.",
		"An unspecified default does not invent a limit");
	assert(/50 records/.test(check("local.page = demo.nested({})\nreturn local.page.page.rows")[0].message),
		"The default comes from the block contract");
	function api(method, request) { return JSON.parse(engine[method](JSON.stringify(request))); }
	var parsed = engine.parseForTest("function Demo() {\n" + list + items + "\n}");
	var helperOnly = { helpers: [{ name: "readRows", nodes: parsed.definition.nodes }] };
	assert(diagnostics.listPageDiagnostics(helperOnly, parsed.blocks, parsed.env).length === 0,
		"A helper's result may never reach the response");
	[{ helpers: {} }, { helpers: [null, { name: "empty" }], nodes: [] }].forEach(function (definition) {
		var legacyTree = api("describeTree", { target: "flow", definition: definition });
		assert(Array.isArray(legacyTree.children), "The tree still reads historical helper shapes: " + JSON.stringify(legacyTree));
	});
	var code = "const _flow = { sourceVersion: 3 }\nfunction orders_list() {\n" +
		list.replace("demo.read", "entity.list") + items + "\n}";
	var request = { name: "orders_list", code: code };
	var validated = api("flowSourceValidate", request);
	var reported = validated.diagnostics.filter(function (d) { return d.code === found[0].code; })[0];
	assert(validated.ok && reported.severity === "info" && reported.line === 3 && reported.message === found[0].message,
		"Validation reports the information on the source line");
	var tree = api("describeTree", { target: "flow", name: request.name, flowSource: code });
	var folder = tree.children.filter(function (node) { return node.path === "nodes"; })[0];
	var projected = { severity: reported.severity, code: reported.code, message: reported.message, hint: reported.hint };
	assert(JSON.stringify(folder.children[0].diagnostics) === JSON.stringify([projected]) &&
		JSON.stringify(JSON.parse(folder.children[0].info).diagnostics) === JSON.stringify([projected]),
		"The tree tells the same information on the step");
	assert(!folder.diagnostics && !folder.children[1].diagnostics && !tree.diagnostics,
		"The information stays on the step");
	var compact = api("describeTree", { target: "flow", flowSource: code, detail: "compact" });
	assert(compact.children.filter(function (node) { return node.path === "nodes"; })[0].children[0].diagnostics[0].severity === "info",
		"The compact tree keeps the information too");
	var mixed = Object.assign({}, request, { code: code.replace(items, 'return { items: local.page.rows, tag: input.tag }'), maxDiagnostics: 1 });
	var limited = api("flowCodeCheck", mixed);
	assert(limited.ok && limited.diagnostics.length === 1 && limited.diagnostics[0].severity === "warning" &&
		limited.diagnosticCount > 1 && limited.hasMore, "Warnings precede information and the unshown count is retained: " + JSON.stringify(limited));
	print("list-page-diagnostic: " + checks + " checks passed");
} finally {
	files.deleteDirectory(project);
}
