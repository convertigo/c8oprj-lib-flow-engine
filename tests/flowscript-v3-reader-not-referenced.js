// A Flow of a project that does not reference lib_flow_engine: the reader of its source, a class of lib_flow_engine, is
// not on the class path of its project. Rhino answered "read is not a function, it is an object" (the name of a class
// that is not found is a package); the error now says what the project misses.
var engineDir = new java.io.File(arguments.length ? arguments[0] : "_flow").getCanonicalFile();
var __flowEngineDir = String(engineDir.getAbsolutePath());
var __flowProjectDir = String(java.nio.file.Files.createTempDirectory("flow-v3-not-referenced-").toFile().getAbsolutePath());
var files = Packages.org.apache.commons.io.FileUtils;
var engine = eval(String(files.readFileToString(new java.io.File(engineDir, "Engine.js"), "UTF-8")));
var checks = 0;
function check(ok, message) { checks++; if (!ok) throw new Error(message); }
function validate() {
	return JSON.parse(String(engine.flowSourceValidate(JSON.stringify({ name: "Example",
		code: "const _flow = { sourceVersion: 3 }\n\nfunction Example({ input, config, result }) {\n  return result\n}\n" }))));
}
check(validate().ok === true, "the source is read with the reader on the class path: " + JSON.stringify(validate()));
// The class path of a project without the reference: the name of the reader finds no class there, as any name of a
// package without classes.
var classPath = Packages;
function without(base, name, value) { return Object.create(base, (function (own) { own[name] = { value: value }; return own; })({})); }
try {
	Packages = without(classPath, "com", without(classPath.com, "convertigo",
		without(classPath.com.convertigo, "libflowengine", classPath.com.convertigo.notOnTheClassPath)));
	check(typeof Packages.com.convertigo.libflowengine.FlowScriptV3Reader.read === "object", "the reader is hidden as a class that is not found");
	check(typeof Packages.com.twinsoft.convertigo.engine.Engine === "function", "the classes of the engine stay");
	var refused = validate();
	check(refused.ok === false && refused.error.code === "FLOW_ENGINE_REFERENCE_MISSING" &&
		/add a project reference to lib_flow_engine and save the project/.test(refused.error.message), "the error says what to add: " + JSON.stringify(refused));
} finally {
	Packages = classPath;
}
check(validate().ok === true, "the source is read again with the reader");
print("flowscript v3 reader not referenced: " + checks + " checks");
