// A number of pages needs a rounding and a remainder: Math.ceil(total / size) was read as a call of an unknown block
// (FLOWSCRIPT_INVALID_BLOCK_CALL_SIGNATURE), total % size refused (Unsupported expression character: %), and an
// author fell back to (total / size + 0.4999).toFixed(0) * 1. The expressions now give floor, ceil, abs, min, max,
// their Math.* spellings and the % operator.
var engineDir = String(new java.io.File(arguments.length > 0 ? arguments[0] : "_flow").getAbsolutePath());
var __flowEngineDir = engineDir;
var __flowProjectDir = String(java.nio.file.Files.createTempDirectory("lib-flow-engine-rounding").toFile().getAbsolutePath());
var engine = eval(String(Packages.org.apache.commons.io.FileUtils.readFileToString(new java.io.File(engineDir, "Engine.js"), "UTF-8")));
var checks = 0;

function assertTrue(condition, message) {
	checks++;
	if (!condition) {
		throw new Error(message);
	}
}

function run(lines, input) {
	var response = JSON.parse(engine.run(JSON.stringify({ flowSource: lines.join("\n"), input: input, includeTrace: false })));
	assertTrue(response.ok === true, "Flow run failed: " + JSON.stringify(response));
	return response.result;
}

var paging = run([
	"function Paging({ input, result }) {",
	"  result.pages = Math.ceil(input.total / input.size)",
	"  result.full = Math.floor(input.total / input.size)",
	"  result.pagesShort = ceil(input.total / input.size)",
	"  result.fullShort = floor(input.total / input.size)",
	"  result.rest = input.total % input.size",
	"  result.lastStart = input.total - input.total % input.size",
	"  result.even = input.total % 2 === 0",
	"  result.rounded = Math.round(input.ratio)",
	"  result.roundedTwo = round(input.ratio, 2)",
	"  result.smallest = Math.min(input.total, input.size)",
	"  result.largest = max(input.total, input.size, 40)",
	"  result.distance = Math.abs(input.size - input.total)",
	"  result.nested = Math.max(1, Math.ceil(input.total / input.size))",
	"  if (input.total % input.size > 0) {",
	"    result.partial = true",
	"  }",
	"}"
], { total: 23, size: 10, ratio: 2.456 });
assertTrue(paging.pages === 3 && paging.full === 2 && paging.pagesShort === 3 && paging.fullShort === 2, "ceil and floor: " + JSON.stringify(paging));
assertTrue(paging.rest === 3 && paging.lastStart === 20 && paging.even === false, "remainder: " + JSON.stringify(paging));
assertTrue(paging.rounded === 2 && paging.roundedTwo === 2.46, "round: " + JSON.stringify(paging));
assertTrue(paging.smallest === 10 && paging.largest === 40 && paging.distance === 13 && paging.nested === 3, "min, max, abs: " + JSON.stringify(paging));
assertTrue(paging.partial === true, "% in a condition");

// round works on the decimal as it is written, never on its binary double: 1.005 is stored as 1.00499999999999989…
// and Math.round(1.005 * 100) / 100 gave 1. A half goes away from zero (HALF_UP, as number.format).
var decimal = run([
	"function Decimal({ input, result }) {",
	"  result.literal = round(1.005, 2)",
	"  result.fromInput = round(input.price, 2)",
	"  result.banker = round(2.675, 2)",
	"  result.below = round(1.0049, 2)",
	"  result.negative = round(-1.005, 2)",
	"  result.negativeInput = round(input.debit, 2)",
	"  result.whole = round(123.456)",
	"  result.half = round(2.5)",
	"  result.negativeHalf = round(-2.5)",
	"  result.carry = round(999.995, 2)",
	"  result.sum = round(0.1 + 0.2, 1)",
	"  result.hundreds = round(1250, -2)",
	"  result.large = round(input.large, 2)",
	"  result.largeTens = round(123456789012345, -3)",
	"  result.huge = round(input.huge, -24)",
	"  result.tiny = round(0.00000015, 7)",
	"  result.zero = round(-0.004, 2)",
	"  result.text = round(\"1.005\", 2)",
	"  result.digitsText = round(1.005, \"2\")",
	"  result.nan = Number.isNaN(round(NaN, 2))",
	"  result.infinite = round(Infinity, 2) === Infinity && round(-Infinity) === -Infinity",
	"  if (round(input.price, 2) === 1.01) {",
	"    result.condition = true",
	"  }",
	"}"
], { price: 1.005, debit: -1.005, large: 1e21, huge: 1.2345e25 });
var decimalExpected = { literal: 1.01, fromInput: 1.01, banker: 2.68, below: 1, negative: -1.01, negativeInput: -1.01, whole: 123,
	half: 3, negativeHalf: -3, carry: 1000, sum: 0.3, hundreds: 1300, large: 1e21, largeTens: 123456789012000, huge: 1.2e25,
	tiny: 2e-7, zero: 0, text: 1.01, digitsText: 1.01, nan: true, infinite: true, condition: true };
Object.keys(decimalExpected).forEach(function (key) {
	assertTrue(decimal[key] === decimalExpected[key], "round, " + key + ": expected " + decimalExpected[key] + ", got " + JSON.stringify(decimal[key]));
});
assertTrue(1 / decimal.zero === Infinity, "round(-0.004, 2) is 0, never -0");

// The function itself, on values a Flow gets from Java: a BigDecimal and a BigInteger are rounded on all their
// digits (beyond the 17 of a double), a Double on its shortest text
var roundFunction = eval(String(Packages.org.apache.commons.io.FileUtils.readFileToString(new java.io.File(engineDir, "modules/expression-utils.js"), "UTF-8")))
	.expressionFunctions({ sanitizeRuntimeValue: function (value) { return value; } }).round;
var BigDecimal = java.math.BigDecimal;
assertTrue(roundFunction(new BigDecimal("1.005"), 2) === 1.01, "BigDecimal 1.005: " + roundFunction(new BigDecimal("1.005"), 2));
assertTrue(roundFunction(new BigDecimal("-1.005"), 2) === -1.01, "BigDecimal -1.005: " + roundFunction(new BigDecimal("-1.005"), 2));
assertTrue(roundFunction(new BigDecimal("2.67500"), 2) === 2.68, "BigDecimal 2.67500: " + roundFunction(new BigDecimal("2.67500"), 2));
// 1.00499999999999999999 as a double is 1.005: its own digits say below the half
assertTrue(roundFunction(new BigDecimal("1.00499999999999999999"), 2) === 1, "BigDecimal below the half: " + roundFunction(new BigDecimal("1.00499999999999999999"), 2));
assertTrue(roundFunction(new BigDecimal("1E+3"), -3) === 1000 && roundFunction(new BigDecimal("1.5E-7"), 7) === 2e-7, "BigDecimal in scientific notation");
assertTrue(roundFunction(new BigDecimal("123456789012345678901234567890.5"), 0) === 1.2345678901234568e29, "a BigDecimal beyond the doubles: " + roundFunction(new BigDecimal("123456789012345678901234567890.5"), 0));
assertTrue(roundFunction(new java.math.BigInteger("1250"), -2) === 1300, "BigInteger: " + roundFunction(new java.math.BigInteger("1250"), -2));
assertTrue(roundFunction(new java.lang.Double(1.005), 2) === 1.01 && roundFunction(new java.lang.Double(1.0e10), 2) === 1e10, "java.lang.Double");
assertTrue(typeof roundFunction(new BigDecimal("1.005"), 2) === "number", "a number comes back");
// digits: absent, null and NaN as 0, truncated to a whole count, the infinities as no rounding and as 0
assertTrue(roundFunction(1.005, null) === 1 && roundFunction(1.005, NaN) === 1 && roundFunction(1.005, 2.9) === 1.01 &&
	roundFunction(1234.5, -1.9) === 1230 && roundFunction(1.005, Infinity) === 1.005 && roundFunction(1.005, -Infinity) === 0, "digits");
assertTrue(roundFunction(1.7976931348623157e308, 2) === 1.7976931348623157e308 && roundFunction(5e-324, 2) === 0 &&
	roundFunction(49, -2) === 0 && roundFunction(50, -2) === 100, "the ends of the doubles and the tens");
assertTrue(roundFunction("abc") !== roundFunction("abc") && roundFunction(undefined) !== roundFunction(undefined) &&
	roundFunction(null) === 0 && roundFunction(true) === 1 && roundFunction("0x1F") === 31, "values that are no decimal read as JavaScript numbers");

// precedence of %: as * and /, before + and -
var precedence = run([
	"function Precedence({ input, result }) {",
	"  result.value = 1 + input.a % 4 * 2",
	"  result.text = \"page \" + (input.a % 4)",
	"}"
], { a: 7 });
assertTrue(precedence.value === 7 && precedence.text === "page 3", "precedence of %: " + JSON.stringify(precedence));

// A block in an arithmetic assignment is lowered to a call followed by the expression.
var nested = JSON.parse(engine.run(JSON.stringify({ flowSource: [
	"function Nested({ input, result }) {",
	"  result.value = date.now({}) + 1",
	"}"
].join("\n"), input: {}, includeTrace: false })));
assertTrue(nested.ok === true && typeof nested.result.value === "number", "a nested block call runs: " + JSON.stringify(nested));

// code-set reads them as the run does: its safe corrections refused Math.max(1, 2) as an unknown block
var written = JSON.parse(engine.flowCodeSet(JSON.stringify({ name: "Written", code: [
	"function Written({ input, result }) {",
	"  result.value = Math.max(1, Math.ceil(input.total / input.size))",
	"  result.length = list.length(input.items)",
	"}"
].join("\n") })));
assertTrue(written.ok === true, "code-set refused an expression function: " + JSON.stringify(written).substring(0, 800));

print("expression-rounding-remainder: " + checks + " checks");
