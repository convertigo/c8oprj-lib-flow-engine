// The version of a file (fileFingerprint, a key of the caches) is computed from its absolute path, its date and its
// size, never from its canonical path: canonicalizing cost a millisecond per file on Windows (a native call per path
// component), 73 % of the 50 s a runtime took to be created there (the blocks of the libraries read by every runtime).
var engineDir = new java.io.File(arguments[0]).getCanonicalFile();
var File = java.io.File;
var FileUtils = Packages.org.apache.commons.io.FileUtils;
var count = 0;
function assert(value, message) { count++; if (!value) throw new Error(message); }
var utils = eval(String(FileUtils.readFileToString(new File(engineDir, "modules/fingerprint-utils.js"), "UTF-8")));
var env = { canonicalPath: function () { throw new Error("a file version needs no canonical path"); } };
var root = java.nio.file.Files.createTempDirectory("flow-file-fingerprint-").toFile();
try {
	var file = new File(root, "block.js");
	FileUtils.writeStringToFile(file, "x", "UTF-8");
	var fingerprint = utils.fileFingerprint(file, env);
	assert(fingerprint === String(file.getAbsolutePath()) + "#" + file.lastModified() + ":1", "absolute path, date, size: " + fingerprint);
	FileUtils.writeStringToFile(file, "xy", "UTF-8");
	assert(utils.fileFingerprint(file, env) !== fingerprint, "a change of the file changes its version");
	var missing = new File(root, "missing.js");
	assert(utils.fileFingerprint(missing, env) === "missing:" + String(missing.getAbsolutePath()), "a missing file");
	assert(utils.fileFingerprint(null, env) === "null", "no file");
} finally {
	FileUtils.deleteDirectory(root);
}
// The cache key of an engine module, read at each access to a module outside a memoized call, is its absolute path too.
var engineSource = String(FileUtils.readFileToString(new File(engineDir, "Engine.js"), "UTF-8"));
var start = engineSource.indexOf("\n\tfunction loadEngineModuleUnshared(");
var loader = engineSource.substring(start, engineSource.indexOf("\n\t}\n", start));
assert(start >= 0 && loader.indexOf("var key = String(file.getAbsolutePath());") >= 0, "a module is cached by its absolute path");
assert(loader.indexOf("canonicalPath(") < 0, "a module access canonicalizes no path");
print("file-fingerprint-absolute OK (" + count + " checks)");
