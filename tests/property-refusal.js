// A value refused in a property of a step is told about this value: neither about the text of the Flow and its lines,
// nor with an advice to go and edit this text. A fault that was already elsewhere in the Flow keeps its own message.
var engineDir = new java.io.File(arguments.length ? arguments[0] : "_flow").getCanonicalFile();
var __flowEngineDir = String(engineDir.getAbsolutePath());
var __flowProjectDir = String(java.nio.file.Files.createTempDirectory("flow-property-refusal-").toFile().getAbsolutePath());
var engine = eval(String(Packages.org.apache.commons.io.FileUtils.readFileToString(new java.io.File(engineDir, "Engine.js"), "UTF-8")));
var checks = 0;
function same(actual, expected, message) { checks++; if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(message + ": " + JSON.stringify(actual)); }
function source(version, extra) {
	return "const _flow = { sourceVersion: " + version + ', inputs: { a: { type: "string" }, b: { type: "array" } } }\n\nfunction Steps({ input, config, result }) {\n' +
		"  local.x = 1\n  if (input.a) {\n    result.y = 1\n  }\n" + (extra || "") + "  return result\n}\n";
}
function refused(text, path, value) {
	var out = JSON.parse(String(engine.applyMutation(JSON.stringify({ target: "flow", name: "Steps", flowSource: text, mutation: { op: "replace", path: path, value: value } }))));
	if (out.ok) throw new Error(value + " is accepted");
	return out.error;
}
var condition = "nodes[1].props.condition", unfinished = "This expression is not complete";
var between = unfinished + ", or an operator is missing between two of its parts.";
[3, 2].forEach(function (version) {
	var text = source(version);
	[["(input.a", unfinished + ": ) is missing."], ["input.b[0", unfinished + ": ] is missing."], ['input.a === "OPEN', unfinished + ': " is missing.'], ["input.a && ", between],
		["foo(input.a)", "Unknown expression function: foo. Use FlowScript expressions"], ["status", "Unknown expression identifier: status. "]].forEach(function (entry) {
		var error = refused(text, condition, entry[0]);
		same(error.message.indexOf(entry[1]), 0, "version " + version + ", " + entry[0] + ": " + error.message);
		if (entry[0] === "status") same(/Quote literal text \("status"\)/.test(error.message), true, "its advice is told: " + error.message);
		same(/\bline \d|Code tab|\.flow\.js/.test(error.message + error.hint), false, "its advice stays in the field: " + error.hint);
	});
});
same(refused(source(3), condition, "input.a b").message, between, "two parts without an operator");
same(refused(source(3), "nodes[0].props.value", "Hello ${input.a").message, "This value opens ${ without closing it with }.", "a value opened in a text");
var date = refused(source(3), condition, "new Date()");
same(date.message, "This expression cannot be written in a property of a step. Use date blocks.", "JavaScript a property does not hold");
// a Flow already at fault elsewhere: the message names this fault, whatever is typed here
var before = refused(source(2, "  if (foo(input.a)) {\n    result.z = 1\n  }\n"), condition, "input.a");
same([before.code, /Unknown expression function: foo/.test(before.message), /The FlowScript/.test(before.message)], ["FLOWSCRIPT_CANONICAL_INVALID", true, true], "a fault elsewhere: " + before.message);
print("property-refusal OK (" + checks + " checks)");
