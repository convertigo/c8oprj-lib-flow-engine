// How much of a FlowScript v3 text a tree mutation writes again, measured on the v3 samples the tests hold: the fences
// of the specification and of the guides, the rendering cases, the examples of the grammar, the bodies of the bench
// forms and of the patterns. On each sample, every property of every node is changed once, then its comment, "Is
// active" and its name, and the node is deleted and moved up. Each answer is counted by what was written (sourceEdit:
// local, statement, whole). A no-op counts as local and a missing sourceEdit counts as whole. The measure counts the
// lines absent from the result and lists the forms written again. Each text written is parsed by acorn
// (tests/support/javascript-parser.js, from the Svelte frontbuilder): a sample that is JavaScript must stay JavaScript.
// Usage: bash tools/flowscript-v3-local-edit-measure.sh [sample id fragment] [mutation path to print, or *]
var engineDir = new java.io.File(arguments[0]).getCanonicalFile();
var __flowEngineDir = String(engineDir.getAbsolutePath());
var project = java.nio.file.Files.createTempDirectory("flow-v3-local-edit-measure-").toFile();
var __flowProjectDir = String(project.getAbsolutePath());
var files = Packages.org.apache.commons.io.FileUtils;
var engine = eval(String(files.readFileToString(new java.io.File(engineDir, "Engine.js"), "UTF-8")));
function api(name, request) { return JSON.parse(String(engine[name](JSON.stringify(request)))); }
var root = engineDir.getParentFile();
function read(path) { return String(files.readFileToString(new java.io.File(root, path), "UTF-8")); }
load(new java.io.File(root, "tests/support/javascript-parser.js"));
var javascript = javascriptParser(java.lang.System.getenv("FLOW_FRONTBUILDER_RESOURCE_ROOT") || new java.io.File(root, "../lib_flow_frontbuilder_svelte/_flow/frontbuilder/svelte").getCanonicalPath());

var samples = [], seen = {};
function add(id, source) { if (/sourceVersion\s*:\s*3/.test(source) && !seen[source]) { seen[source] = true; samples.push({ id: id, source: source }); } }
function wrap(body) {
	if (/sourceVersion\s*:\s*3/.test(body)) return body;
	if (/\bfunction\s+[\w$]+\s*\(/.test(body)) return "const _flow = { sourceVersion: 3 }\n" + body;
	return "const _flow = { sourceVersion: 3 }\n\nfunction Example({ input, config, result }) {\n" + body.split("\n").map(function (line) { return line ? "  " + line : line; }).join("\n") + "\n}\n";
}
function fences(id, source) {
	var pattern = /```(?:flowscript|javascript|js)(?:[^\n]*)\n([\s\S]*?)\n```/g, match, index = 0;
	while ((match = pattern.exec(source)) !== null) add(id + ":" + (++index), wrap(match[1]));
}
fences("spec", read("docs/flowscript-v3.md"));
JSON.parse(read("docs/flowscript-v3-rendering-cases.json")).cases.forEach(function (item) { add("render:" + item.id, item.v3); });
JSON.parse(read("docs/flowscript-v3-grammar.json")).accepted.forEach(function (entry) {
	(entry.examples || []).forEach(function (text, index) { add("grammar:" + entry.id + "#" + index, wrap(text)); });
});
["guide/authoring.md", "guide/authoring/collections.md", "guide/authoring/data.md", "guide/authoring/source.md", "guide/authoring/blocks.md", "guide/authoring/dialect.md",
	"guide/authoring/expressions.md", "guide/start.md", "guide/start/syntax.md", "skills/convertigo-flow-backend/SKILL.md", "skills/convertigo-flow-mcp/SKILL.md"].forEach(function (path) {
	var file = new java.io.File(root, "../lib_flow_mcp/_flow/resources/" + path);
	if (file.isFile()) fences("guide:" + path, String(files.readFileToString(file, "UTF-8")));
});
// the bodies the bench and pattern tests give to same(label, body, ...)
["tests/flowscript-v3-bench-forms.js", "tests/flowscript-v3-patterns.js"].forEach(function (path) {
	var text = read(path), pattern = /\bsame\(\s*(["'])/g, match, count = 0;
	while ((match = pattern.exec(text)) !== null) {
		var i = match.index + match[0].length - 1, depth = 0, quote = "", args = [], start = i;
		for (; i < text.length; i++) {
			var c = text.charAt(i);
			if (quote) { if (c === "\\") i++; else if (c === quote) quote = ""; continue; }
			if (c === '"' || c === "'" || c === "`") { quote = c; continue; }
			if (c === "(" || c === "[" || c === "{") depth++;
			else if (c === ")" || c === "]" || c === "}") { if (!depth) { args.push(text.substring(start, i)); break; } depth--; }
			else if (c === "," && !depth) { args.push(text.substring(start, i)); start = i + 1; if (args.length === 2) break; }
		}
		if (args.length < 2) continue;
		var body = null;
		try { body = eval("(" + args[1] + ")"); } catch (e) { body = null; }
		if (typeof body === "string") add(path.replace(/^tests\/flowscript-v3-|\.js$/g, "") + ":" + (++count), "const _flow = { sourceVersion: 3 }\nfunction Example({ input, config, result }) {\n" + body + "\n}\n");
	}
});

// A change of a value that keeps its kind: a number, a boolean, an expression (the operand of a +=), a path, a text.
function changed(value) {
	if (typeof value === "number") return value + 1;
	if (typeof value === "boolean") return !value;
	if (typeof value === "string") {
		var compound = /^\$\{((?:local|result|parent)(?:\.[A-Za-z_$][\w$]*)+ (?:[-+*\/%]|\*\*|\?\?|\|\||&&) )\(([\s\S]*)\)\}$/.exec(value);
		if (compound && compound[2].indexOf("${") < 0) return "${" + compound[1] + "((" + compound[2] + "))}";
		var exact = /^\$\{([\s\S]*)\}$/.exec(value);
		if (exact && exact[1].indexOf("${") < 0) return "${(" + exact[1] + ")}";
		if (/^(?:local|result|parent)(?:\.[A-Za-z_$][\w$]*)+$/.test(value)) return value + "M";
		if (/^[A-Za-z_$][\w$.]*(?:\s*[<>=!+\-*\/&|]+\s*[\w$."']+)+$/.test(value)) return "(" + value + ")";
		return value + "x";
	}
	if (Array.isArray(value)) return value.concat([0]);
	if (value && typeof value === "object") { var copy = JSON.parse(JSON.stringify(value)); copy.measure = 1; return copy; }
	return 1;
}
function lines(text) { return String(text).split(/\r\n|\n/); }
// the lines of a text that another text does not hold any more
function lost(before, after) {
	var held = {}, count = 0;
	lines(after).forEach(function (line) { held[line] = (held[line] || 0) + 1; });
	lines(before).forEach(function (line) { if (held[line]) held[line]--; else count++; });
	return count;
}

var FAMILIES = ["property", "comment", "active", "rename", "delete", "move"];
var counts = {}, forms = {}, failures = [], broken = [], parsed = 0, started = java.lang.System.currentTimeMillis(), total = 0, measured = 0;
var sample = arguments.length > 1 ? String(arguments[1]) : "", show = arguments.length > 2 ? String(arguments[2]) : "";
samples.forEach(function (item) {
	if (sample && item.id.indexOf(sample) < 0) return;
	var validation;
	try { validation = api("flowSourceValidate", { name: "Example", code: item.source, skipAnalysis: true }); } catch (e) { return; }
	if (!validation.ok || !validation.definition) return;
	measured++;
	var isJavaScript = javascript.error(item.source) === null;
	function mutate(family, form, mutation) {
		total++;
		var count = counts[family] = counts[family] || { local: 0, statement: 0, whole: 0, refused: 0, lines: 0, lost: 0 }, out;
		try { out = api("applyMutation", { target: "flow", name: "Example", flowSource: item.source, includeTree: false, mutation: mutation }); }
		catch (e) { failures.push(item.id + " " + JSON.stringify(mutation) + ": " + e); return; }
		if (!out.ok) { count.refused++; if (show) print("REFUSED " + JSON.stringify(mutation) + " " + JSON.stringify(out.error).substring(0, 300)); return; }
		if (show === "*" || show && (mutation.from || mutation.path) + (mutation.op === "replace" ? "" : ":" + mutation.op) === show)
			print("=== " + item.id + " " + JSON.stringify(mutation) + " -> " + out.sourceEdit + "\n--- before\n" + item.source + "\n--- after\n" + out.source);
		var kind = out.sourceEdit === "local" || out.sourceEdit === "statement" ? out.sourceEdit : "whole";
		if (isJavaScript) {
			parsed++;
			var error = javascript.error(out.source);
			if (error !== null) broken.push(item.id + " " + JSON.stringify(mutation) + " -> " + kind + ": " + error);
		}
		count[kind]++;
		count.lines += lines(item.source).length;
		count.lost += lost(item.source, out.source);
		if (kind !== "local") {
			var key = family + " " + kind + " " + form;
			forms[key] = forms[key] || { count: 0, example: item.id + " " + (mutation.from || mutation.path) };
			forms[key].count++;
		}
	}
	(function walk(nodes, path) {
		(nodes || []).forEach(function (node, index) {
			var here = path + "[" + index + "]";
			if (node.block !== "comment") {
				Object.keys(node.props || {}).forEach(function (key) { mutate("property", node.block + "." + key, { op: "replace", path: here + ".props." + key, value: changed(node.props[key]) }); });
				mutate("comment", node.block, { op: "replace", path: here + ".comment", value: node.comment ? node.comment + " measured" : "measured" });
				mutate("active", node.block, { op: "replace", path: here + ".disabled", value: true });
				mutate("rename", node.block, { op: "replace", path: here + ".id", value: "renamed" });
			}
			mutate("delete", node.block, { op: "delete", path: here });
			if (index > 0) mutate("move", node.block, { op: "move", from: here, path: path, index: index - 1 });
			Object.keys(node).forEach(function (key) { if (key !== "props" && Array.isArray(node[key])) walk(node[key], here + "." + key); });
		});
	})(validation.definition.nodes, "nodes");
});
files.deleteQuietly(project);
print("samples " + measured + " of " + samples.length + ", mutations " + total + ", " + Math.round((java.lang.System.currentTimeMillis() - started) / 1000) + " s");
print("family    local statement whole refused   lines of the sample written again");
FAMILIES.forEach(function (family) {
	var count = counts[family];
	if (!count) return;
	function cell(value, width) { value = String(value); while (value.length < width) value = " " + value; return value; }
	print((family + "         ").substring(0, 9) + cell(count.local, 6) + cell(count.statement, 10) + cell(count.whole, 6) + cell(count.refused, 8)
		+ "   " + count.lost + " of " + count.lines + " (" + (count.lines ? Math.round(1000 * count.lost / count.lines) / 10 : 0) + " %)");
});
if (failures.length) print("FAILURES " + failures.length + "\n" + failures.slice(0, 12).join("\n"));
print("texts written that are not JavaScript (acorn): " + broken.length + " of " + parsed + (broken.length ? "\n  " + broken.slice(0, 12).join("\n  ") : ""));
var keys = Object.keys(forms).sort(function (a, b) { return forms[b].count - forms[a].count || (a < b ? -1 : 1); });
print("not written in place, by form (" + keys.length + "):");
keys.forEach(function (key) { print("  " + forms[key].count + " x " + key + "   e.g. " + forms[key].example); });
if (broken.length) java.lang.System.exit(1);
