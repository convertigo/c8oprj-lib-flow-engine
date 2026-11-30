// FlowScript v3: a block call written as the value of a property of another block call, as in
// text.trim({ text: value.toText({ value: input.shelf, fallback: "" }) }), was read by the Java reader as a projection
// block that only the select of list.map runs: text.trim received the call itself and the Flow answered "[object Object]"
// (light bench i215, 30/11/2026), where JavaScript passes the result. The v2 reading (the oracle) refuses it. Both readers
// now refuse it at its line (FLOWSCRIPT_V3_NESTED_CALL) with the two statements to write; the select of list.map keeps
// its projection block.
var engineDir = new java.io.File(arguments.length ? arguments[0] : "_flow").getCanonicalFile();
var __flowEngineDir = String(engineDir.getAbsolutePath());
var project = java.nio.file.Files.createTempDirectory("flow-v3-nested-call-").toFile();
var __flowProjectDir = String(project.getAbsolutePath());
var files = Packages.org.apache.commons.io.FileUtils;
var Reader = Packages.com.convertigo.libflowengine.FlowScriptV3Reader;
var checks = 0;
function check(ok, message) { checks++; if (!ok) throw new Error(message); }
var engine = eval(String(files.readFileToString(new java.io.File(engineDir, "Engine.js"), "UTF-8")));
var bridge = eval(String(files.readFileToString(new java.io.File(engineDir, "modules/flowscript-v3-prototype.js"), "UTF-8")));
function api(name, request) { return JSON.parse(String(engine[name](JSON.stringify(request)))); }
function program(body, after) {
	return 'const _flow = { sourceVersion: 3, inputs: { shelf: { type: "string" }, names: { type: "array" } } }\n\n' +
		'function Example({ input, config, result }) {\n' + body + '\n}\n' + (after || '');
}

// 1. Refused at the line of the inner call, by the reader, the bridge and the code tools, with the proposal
function refused(label, body, line, proposal, after) {
	var code = program(body, after);
	var read = JSON.parse(String(Reader.read(code, null))).diagnostics[0] || {};
	check(read.code === "FLOWSCRIPT_V3_NESTED_CALL" && read.line === line && String(read.hint).indexOf(proposal) >= 0, label + ": " + JSON.stringify(read));
	var lowered = bridge.translate(code).diagnostics[0] || {};
	check(lowered.code === read.code && lowered.line === read.line, label + " bridge: " + JSON.stringify(lowered));
	var run = api("flowCodeRun", { name: "Example", code: code, input: { shelf: " Atelier " }, includeTrace: false });
	check(!run.ok && JSON.stringify(run).indexOf("FLOWSCRIPT_V3_NESTED_CALL") >= 0, label + " run: " + JSON.stringify(run).substring(0, 800));
}
refused("the bench quote", '  const shelf = text.trim({ text: value.toText({ value: input.shelf, fallback: "" }) })\n  return { shelf }', 4,
	'const v = value.toText({ … }); text.trim({ text: v, … })');
refused("in a returned object", '  return { shelf: text.trim({ text: value.toText({ value: input.shelf }) }) }', 4, 'const v = value.toText');
refused("in a thrown object", '  if (input.shelf == "") {\n    throw { code: "BAD_INPUT", message: text.trim({ text: input.shelf }) }\n  }\n  return {}', 5,
	'throw({ message: v, … })');
refused("in a helper call", '  return { n: count({ rows: list.reverse({ items: input.names }) }) }', 4, 'const v = list.reverse',
	'\nfunction count({ rows }) {\n  return rows.length\n}\n');
refused("in the projection block of list.map", '  const names = list.map({ items: input.names, select: text.trim({ text: value.toText({ value: current }) }) })\n  return { names }', 4,
	'text.trim({ text: v, … })');

// 2. The select of list.map keeps its projection block, run for each item
var projection = program('  const names = list.map({ items: input.names, select: text.trim({ text: current }) })\n  return { names }');
var mapped = api("flowCodeRun", { name: "Example", code: projection, input: { names: [" A ", " B "] }, includeTrace: false });
check(mapped.ok && JSON.stringify(mapped.result) === JSON.stringify({ names: ["A", "B"] }), "projection: " + JSON.stringify(mapped).substring(0, 800));

// 3. The proposal gives the JavaScript result
var proposal = program('  const raw = value.toText({ value: input.shelf, fallback: "" })\n  const shelf = text.trim({ text: raw })\n  return { shelf }');
var fixed = api("flowCodeRun", { name: "Example", code: proposal, input: { shelf: " Atelier " }, includeTrace: false });
check(fixed.ok && JSON.stringify(fixed.result) === JSON.stringify({ shelf: "Atelier" }), "proposal: " + JSON.stringify(fixed).substring(0, 800));

print("flowscript-v3-nested-call: " + checks + " checks");
