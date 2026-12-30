// An object of a step is edited in the Properties panel as JSON, whose strings hold ${expression}. One entry changed there
// is one entry changed in the source: the others stay the JavaScript expressions their author wrote.
var engineDir = new java.io.File(arguments[0] || "_flow").getCanonicalFile();
var __flowEngineDir = String(engineDir);
var project = java.nio.file.Files.createTempDirectory("flow-property-object-").toFile();
var __flowProjectDir = String(project.getAbsolutePath());
var files = Packages.org.apache.commons.io.FileUtils;
function assert(ok, message) { if (!ok) throw new Error(message); }

try {
	files.writeStringToFile(new java.io.File(project, "_flow/blocks/demo/save.block.js"), [
		'const _meta = { sourceVersion: 3, version: 1, targets: ["backend"], description: "Saves.", properties: {',
		'  values: { type: "object", kind: "expression", default: {} },',
		'  query: { type: "object", kind: "template", default: {} },',
		'  tags: { type: "array", kind: "expression", default: [] },',
		'  extra: { type: "object", kind: "fields" },',
		'  plain: { type: "object", kind: "object" },',
		'  bare: { type: "object" },',
		'}, outputs: { out: { type: "object" } } }',
		'const _flow = { sourceVersion: 3 }',
		'',
		'function block({ input, config, result }) {',
		'  return { out: input.values }',
		'}', ''].join("\n"), "UTF-8");
	var engine = eval(String(files.readFileToString(new java.io.File(engineDir, "Engine.js"), "UTF-8")));
	function api(name, request) { return JSON.parse(String(engine[name](JSON.stringify(request)))); }

	[3, 2].forEach(function (version) {
		var source = [
			'const _flow = { sourceVersion: ' + version + ', inputs: { item: { type: "object" }, period: { type: "string" } } }',
			'',
			'function Save({ input, config, result }) {',
			'  local.row = demo.save({',
			'    values: {',
			'      item: input.item.key.id,',
			'      responsible: input.item.values.responsible,',
			'      period: input.period,',
			'      state: "PENDING",',
			'    },',
			'    query: { period: input.period, state: "PENDING" },',
			'    tags: [input.period, "PENDING"],',
			'  })',
			'}', ''].join("\n");
		var step = api("describeTree", { target: "flow", name: "Save", flowSource: source }).children.filter(function (child) { return child.path === "nodes"; })[0];
		var node = (step ? step.children : api("describeTree", { target: "flow", name: "Save", flowSource: source }).children)
			.filter(function (child) { return child.type === "demo.save"; })[0];
		var props = JSON.parse(node.definition).props, definitions = JSON.parse(typeof node.info === "string" ? node.info : JSON.stringify(node.info)).propertyDefinitions;
		// shown as in the code, and typed so
		var info = JSON.parse(typeof node.info === "string" ? node.info : JSON.stringify(node.info));
		assert(info.propertyTexts.tags === '[input.period, "PENDING"]' && info.propertyTexts.query === '{ period: input.period, state: "PENDING" }',
			"a short value holds in a line: " + JSON.stringify(info.propertyTexts));
		assert(info.propertyTexts.values === source.split("\n").slice(4, 10).map(function (line) { return line.replace(/^ {4}/, ""); }).join("\n").replace(/^values: /, "").replace(/,$/, ""),
			"a long value takes a line by entry: " + info.propertyTexts.values);
		["values", "query", "tags"].forEach(function (name) {
			var typed = api("propertyValue", { propertyDefinition: definitions[name], text: info.propertyTexts[name] });
			assert(typed.ok && JSON.stringify(typed.value) === JSON.stringify(props[name]), name + " typed as shown is its value: " + JSON.stringify(typed));
			var out = api("applyMutation", { target: "flow", name: "Save", flowSource: source, mutations: [{ op: "replace", path: node.path + ".props." + name,
				value: api("propertyValue", { propertyDefinition: definitions[name], text: info.propertyTexts[name].replace("PENDING", "DONE") }).value }] });
			var changed = out.source.split("\n").filter(function (line, index) { return line !== source.split("\n")[index]; });
			assert(out.ok && changed.length === 1 && changed[0].indexOf("DONE") > 0, name + " changes its line only (v" + version + "):\n" + out.source);
		});
		// the object of a step is written as an author writes it, with its expressions, whatever declares it an object
		["extra", "plain", "bare"].forEach(function (name) {
			["{ status: \"OPEN\" }", "{ status: input.period, at: \"PENDING\" }", "{ status: `n ${input.period}`, tags: [input.period] }", "{}"].forEach(function (text) {
				var typed = api("propertyValue", { propertyDefinition: definitions[name], text: text });
				assert(typed.ok, name + " " + text + ": " + JSON.stringify(typed));
				var out = api("applyMutation", { target: "flow", name: "Save", flowSource: source, mutations: [{ op: "replace", path: node.path + ".props." + name, value: typed.value }] });
				assert(out.ok && out.source.replace(/\s+/g, "").indexOf(name + ":" + text.replace(/\s+/g, "")) > 0, name + " is written " + text + " (v" + version + "): " + JSON.stringify(out.error || out.source));
				var shown = null;
				(function visit(items) { items.forEach(function (item) {
					if (item.type === "demo.save") shown = { props: JSON.parse(item.definition).props, texts: (typeof item.info === "string" ? JSON.parse(item.info) : item.info).propertyTexts || {} };
					visit(item.children || []);
				}); })(api("describeTree", { target: "flow", name: "Save", flowSource: out.source }).children);
				assert(JSON.stringify(shown.props[name] || {}) === JSON.stringify(typed.value), name + " is read back: " + JSON.stringify(shown.props[name]) + " for " + JSON.stringify(typed.value));
				assert(text === "{}" || shown.texts[name] === text, name + " is shown as it is written: " + shown.texts[name] + " for " + text);
			});
			// an object an earlier version stored as a page does: shown as stored, and put right once it is typed
			var wrong = api("applyMutation", { target: "flow", name: "Save", flowSource: source, mutations: [{ op: "replace", path: node.path + ".props." + name, value: { mode: "expression", expression: "{ a: 1 }" } }] });
			(function visit(items) { items.forEach(function (item) {
				if (item.type === "demo.save") assert(!((typeof item.info === "string" ? JSON.parse(item.info) : item.info).propertyTexts || {})[name], name + ": what the block receives is not hidden");
				visit(item.children || []);
			}); })(api("describeTree", { target: "flow", name: "Save", flowSource: wrong.source }).children);
			assert(!api("propertyValue", { propertyDefinition: definitions[name], text: "{ ...input.item, state: 1 }" }).ok, name + ": a text no source of a step can hold is refused");
		});
		// a declaration that tells the kind or the type alone takes the same texts
		[{ kind: "fields" }, { type: "fields" }, { kind: "object" }, { type: "object" }].forEach(function (declared) {
			[["{ status: \"OPEN\" }", { status: "OPEN" }], ["{\"status\":\"OPEN\"}", { status: "OPEN" }], ["{ a: input.period }", { a: "${input.period}" }], ["", {}]].forEach(function (entry) {
				var typed = api("propertyValue", { propertyDefinition: declared, text: entry[0] });
				assert(typed.ok && JSON.stringify(typed.value) === JSON.stringify(entry[1]), JSON.stringify(declared) + " " + entry[0] + ": " + JSON.stringify(typed));
			});
		});
		assert(!api("propertyValue", { propertyDefinition: definitions.extra, text: "OPEN" }).ok, "a text that is no object is refused");
		var call = api("propertyValue", { propertyDefinition: definitions.values, text: "{ ...input.item, state: 1 }" });
		assert(call.ok && call.value === "{ ...input.item, state: 1 }", "a text which is no plain object stays an expression: " + JSON.stringify(call));
		var typedText = "{\n  item: input.item, // the item\n  state: 1\n}";
		var commented = api("propertyValue", { propertyDefinition: definitions.values, text: typedText });
		assert(commented.ok && commented.value === typedText, "a comment stays where it is typed: " + JSON.stringify(commented));
		// a text that holds ${ itself, a comment kept in the source: shown as text, they would be read as something else
		var kept = source.replace('state: "PENDING" },\n    tags', 'state: "costs ${price}" },\n    tags').replace('tags: [input.period, "PENDING"]', 'tags: ["${price}", "PENDING"]')
			.replace("period: input.period,\n      state", "period: input.period /* the month */,\n      state");
		(function visit(item) {
			var itemInfo = item.type === "demo.save" ? typeof item.info === "string" ? JSON.parse(item.info) : item.info : {};
			Object.keys(itemInfo.propertyTexts || {}).forEach(function (name) {
				var back = api("propertyValue", { propertyDefinition: definitions[name], text: itemInfo.propertyTexts[name] });
				assert(back.ok && JSON.stringify(back.value) === JSON.stringify(JSON.parse(item.definition).props[name]),
					name + " is shown as code only when it is read back: " + itemInfo.propertyTexts[name] + " -> " + JSON.stringify(back.value));
			});
			(item.children || []).forEach(visit);
		})({ children: api("describeTree", { target: "flow", name: "Save", flowSource: kept }).children });
		["values", "query", "tags"].forEach(function (name) {
			// what the host does with the text of the editor: its value, then the mutation of the property
			var text = JSON.stringify(props[name], null, 2).replace("PENDING", "DONE");
			var decoded = api("propertyValue", { propertyDefinition: definitions[name], text: text });
			assert(decoded.ok, JSON.stringify(decoded));
			var out = api("applyMutation", { target: "flow", name: "Save", flowSource: source,
				mutations: [{ op: "replace", path: node.path + ".props." + name, value: decoded.value }] });
			assert(out.ok, name + " of a v" + version + " source is written: " + JSON.stringify(out.error));
			assert(out.source.indexOf("${") < 0 && out.source.indexOf('"input.') < 0, name + " keeps its expressions (v" + version + "):\n" + out.source);
			if (version !== 3) return;
			var expected = source.split("\n").map(function (line) {
				return name === "values" && /^      state:/.test(line) || line.indexOf("    " + name + ": ") === 0 ? line.replace("PENDING", "DONE") : line;
			}).join("\n");
			assert(out.source === expected, name + " changes its line only:\n" + out.source);
		});
	});
} finally {
	files.deleteQuietly(project);
}
print("property object source: one entry changed in the panel keeps the expressions of the others OK");
