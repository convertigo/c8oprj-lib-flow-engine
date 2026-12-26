// A project that references a library, without the library this one needs, was offered blocks it could not add: the
// refusal named a block nobody wrote and said to fix a .flow.js file. It names the library to reference.
var engineDir = new java.io.File(arguments[0]).getCanonicalFile();
var __flowEngineDir = String(engineDir);
var files = Packages.org.apache.commons.io.FileUtils;
var root = java.nio.file.Files.createTempDirectory("flow-missing-library-").toFile().getCanonicalFile();
var __flowProjectDir = String(new java.io.File(root, "Shop"));
var checks = 0;
function same(actual, expected, message) { checks++; if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(message + ": " + JSON.stringify(actual)); }
function write(path, text) { files.writeStringToFile(new java.io.File(root, path), text, "UTF-8"); }
function project(name, references) {
	write(name + "/c8oProject.yaml", "↑" + name + ":\n" + references.map(function (reference, index) {
		return "  ↓project" + index + " [references.ProjectSchemaReference]:\n    projectName: " + reference + "\n";
	}).join(""));
}
function block(meta, body) { return "const _meta = " + JSON.stringify(Object.assign({ sourceVersion: 2, version: 1, runtime: "rhino", description: "A block of the test.", properties: {} }, meta)) + ";\n\n({ run: function (ctx, node) { return " + body + "; } })\n"; }
try {
	project("lib_base", []);
	write("lib_base/_flow/blocks/base/read.block.js", block({}, "1"));
	project("lib_shop", ["lib_base"]);
	write("lib_shop/_flow/blocks/shop/list.block.js", block({ requiresBlocks: { "base.read": "lib_base" } }, "2"));
	write("lib_shop/_flow/blocks/shop/lost.block.js", block({ requiresBlocks: { "nowhere.read": "lib_nowhere" } }, "3"));
	var engine = eval(String(files.readFileToString(new java.io.File(engineDir, "Engine.js"), "UTF-8")));
	function add(name) {
		return JSON.parse(String(engine.authoringMutate(JSON.stringify({ target: "flow", name: "Example", projectDir: __flowProjectDir,
			flowSource: "const _flow = { sourceVersion: 3 }\n\nfunction Example({ input, config, result }) {\n  result.a = 1\n}\n",
			mutation: { op: "append", path: "nodes", value: { block: name, props: {} } } }))));
	}
	project("Shop", ["lib_shop"]);
	var refused = add("shop.list");
	same([refused.ok, refused.error.message, refused.error.hint], [false, "This project needs the library lib_base, which holds the block base.read.",
		"Add a Project reference to lib_base, save the project, then try again."], "the refusal names the library to reference");
	same(refused.error.details[0].code, "BLOCK_DEPENDENCY_MISSING", "with its details");
	var lost = add("shop.lost");
	same([lost.ok, /unavailable block nowhere\.read/.test(lost.error.message)], [false, true], "a block no library holds is told as before");
	project("Shop", ["lib_shop", "lib_base"]);
	var added = add("shop.list");
	same([added.ok, added.error], [true, undefined], "the block is added with the reference");
	print("missing-library OK (" + checks + " checks)");
} finally {
	files.deleteQuietly(root);
}
