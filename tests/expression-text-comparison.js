// <, <=, > and >= compare two numeric texts as numbers (value rule of FlowScript: inputs often arrive as text) and any
// other pair as JavaScript does. Each side was turned into a number on its own, so "a" > "9" compared "a" with 9 and was
// false, as were "a" < "9", "a" >= "9" and "a" <= "9": the digit test of the light bench, ch < "0" || ch > "9", let
// "abc" through as digits (two agents of i215, 30/11/2026). JavaScript compares two texts by their code units.
var engineDir = String(new java.io.File(arguments.length > 0 ? arguments[0] : "_flow").getAbsolutePath());
var __flowEngineDir = engineDir;
var __flowProjectDir = String(java.nio.file.Files.createTempDirectory("lib-flow-engine-text-comparison").toFile().getAbsolutePath());
var files = Packages.org.apache.commons.io.FileUtils;
var engine = eval(String(files.readFileToString(new java.io.File(engineDir, "Engine.js"), "UTF-8")));
var checks = 0;

function assertTrue(condition, message) {
	checks++;
	if (!condition) {
		throw new Error(message);
	}
}

function result(lines, input) {
	var response = JSON.parse(String(engine.run(JSON.stringify({ flowSource: lines.join("\n"), input: input || {}, includeTrace: false }))));
	assertTrue(response.ok === true, "run failed: " + JSON.stringify(response).substring(0, 1200));
	return response.result;
}

// 1. The four operators on two values of the inputs, against JavaScript itself
var compare = [
	"const _flow = { sourceVersion: 3, inputs: { a: { type: \"unknown\" }, b: { type: \"unknown\" } } }",
	"",
	"function Compare({ input, config, result }) {",
	"  return { lt: input.a < input.b, le: input.a <= input.b, gt: input.a > input.b, ge: input.a >= input.b }",
	"}"
];
function javascript(a, b) {
	return { lt: a < b, le: a <= b, gt: a > b, ge: a >= b };
}
[
	["a", "9"], ["a", "0"], ["9", "a"], ["abc", "ab"], ["B", "a"], [".", "0"], [" ", "0"], ["", "5"],
	["a", 9], ["10", 9], [9, "10"], [1, 2], ["7", "7"]
].forEach(function (pair) {
	var got = result(compare, { a: pair[0], b: pair[1] });
	assertTrue(JSON.stringify(got) === JSON.stringify(javascript(pair[0], pair[1])),
		JSON.stringify(pair[0]) + " against " + JSON.stringify(pair[1]) + ": " + JSON.stringify(got) + ", JavaScript " + JSON.stringify(javascript(pair[0], pair[1])));
});

// 2. Two numeric texts compare as numbers (the documented value rule, kept): "10" < "9" is false, where JavaScript says true
[["10", "9", { lt: false, le: false, gt: true, ge: true }], [" 2", "10", { lt: true, le: true, gt: false, ge: false }],
	["1e3", "999", { lt: false, le: false, gt: true, ge: true }]].forEach(function (c) {
	var got = result(compare, { a: c[0], b: c[1] });
	assertTrue(JSON.stringify(got) === JSON.stringify(c[2]), JSON.stringify(c[0]) + " against " + JSON.stringify(c[1]) + ": " + JSON.stringify(got));
});

// 3. The digit test of the bench, character by character, with literals on the right
var digits = [
	"const _flow = { sourceVersion: 3, inputs: { ch: { type: \"string\" } } }",
	"",
	"function Digit({ input, config, result }) {",
	"  const ch = input.ch",
	"  if (ch < \"0\" || ch > \"9\") {",
	"    return { digit: false }",
	"  }",
	"  return { digit: true }",
	"}"
];
["0", "5", "9"].forEach(function (ch) {
	assertTrue(result(digits, { ch: ch }).digit === true, JSON.stringify(ch) + " is a digit");
});
["a", "z", ".", "/", ":", " "].forEach(function (ch) {
	assertTrue(result(digits, { ch: ch }).digit === false, JSON.stringify(ch) + " is no digit");
});

print("expression-text-comparison: " + checks + " checks");
