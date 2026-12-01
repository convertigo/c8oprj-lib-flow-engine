// The authoring contract of a code-get is a read: computed under withReadOnlyMemo, as a palette is, so that the catalogs,
// icons and resources it walks are canonicalized once in the call (61 % of the first code-get of a frontend on Windows
// went to canonical paths). Nothing is kept beyond the call. The cache key of the traits is the absolute path of their
// files, as the version of a file is, never their canonical path.
var engineDir = new java.io.File(arguments[0]).getCanonicalFile();
var File = java.io.File;
var FileUtils = Packages.org.apache.commons.io.FileUtils;
var count = 0;
function assert(value, message) { count++; if (!value) throw new Error(message); }
var runtimeSource = String(FileUtils.readFileToString(new File(engineDir, "modules/flow-runtime-service.js"), "UTF-8"));
var start = runtimeSource.indexOf("ctx.authoringContractSource = function (args) {");
var contract = runtimeSource.substring(start, runtimeSource.indexOf("\n\t\t\t};", start));
assert(start >= 0 && /return withReadOnlyMemo\(function \(\) \{\s*return authoringContractRequest\(args, loadBlocks\(\)\);/.test(contract),
	"the contract and the blocks it loads are read under the memo of the call");
assert(/var withReadOnlyMemo = env\.withReadOnlyMemo \|\| function \(callback\) \{ return callback\(\); \};/.test(runtimeSource),
	"an engine without it computes as before");
var engineSource = String(FileUtils.readFileToString(new File(engineDir, "Engine.js"), "UTF-8"));
assert(/authoringContractRequest: authoringContractRequest,\n\t+withReadOnlyMemo: withReadOnlyMemo,/.test(engineSource), "the engine gives it");

// the traits: canonical paths for their folders only, the key is made of the absolute paths of their files
var loader = eval(String(FileUtils.readFileToString(new File(engineDir, "modules/catalog-loader-service.js"), "UTF-8")));
var root = java.nio.file.Files.createTempDirectory("flow-traits-key-").toFile();
try {
	var traits = new File(root, "traits");
	traits.mkdirs();
	FileUtils.writeStringToFile(new File(traits, "a.trait.js"), "({})\n", "UTF-8");
	FileUtils.writeStringToFile(new File(traits, "b.trait.js"), "({})\n", "UTF-8");
	var canonicals = [];
	var env = {
		File: File,
		Arrays: java.util.Arrays,
		engineDir: function () { return root; },
		projectDir: function () { return null; },
		sourcePaths: { path: function (name) { return "_flow/" + name; } },
		canonicalPath: function (file) { canonicals.push(String(file.getName())); return String(file.getCanonicalPath()); }
	};
	var key;
	try { key = loader.traitsCacheKey(env, []); } catch (e) { throw new Error("traitsCacheKey with a minimal env: " + e); }
	assert(key.indexOf(String(new File(traits, "a.trait.js").getAbsolutePath()) + "@") >= 0, "absolute paths in the key: " + key);
	assert(canonicals.indexOf("a.trait.js") < 0 && canonicals.indexOf("b.trait.js") < 0, "no canonical path per file: " + canonicals);
} finally {
	FileUtils.deleteDirectory(root);
}
print("authoring-contract-read-memo OK (" + count + " checks)");
