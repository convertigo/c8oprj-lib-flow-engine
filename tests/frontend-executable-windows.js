// The program the engine starts for node, npm or npx (frontendExecutable): on Windows <name>.exe or <name>.cmd only,
// never the file without extension beside them (the sh script of the Node installer), which Windows cannot start
// ("CreateProcess error=193"); elsewhere the name itself, as before.
var engineDir = new java.io.File(arguments[0]).getCanonicalFile();
var File = java.io.File;
var Arrays = java.util.Arrays;
var FileUtils = Packages.org.apache.commons.io.FileUtils;
var source = String(FileUtils.readFileToString(new File(engineDir, "Engine.js"), "UTF-8"));
var count = 0;
function assert(value, message) { count++; if (!value) throw new Error(message); }

var start = source.indexOf("\n\tfunction frontendExecutable(");
assert(start >= 0, "frontendExecutable must remain extractable");
var text = source.substring(start, source.lastIndexOf("\n\t}", source.indexOf("\n\tfunction ", start + 1)) + 3)
	.replace(/Packages\.java\.lang\.System/g, "TestSystem")
	.replace(/Packages\.com\.twinsoft\.convertigo\.engine\.Engine/g, "TestEngine")
	.replace(/Packages\.com\.twinsoft\.convertigo\.engine\.util\.ProcessUtils/g, "TestProcessUtils");
function frontendCheckServerBuild() {}
function frontendStudioLog() {}
var frontendExecutable = eval("(" + text.trim() + ")");

var root = java.nio.file.Files.createTempDirectory("flow-frontend-executable-").toFile();
var bin = new File(root, "bin"), managed = new File(root, "managed"), home = new File(root, "home");
var TestSystem = { getenv: function () { return String(bin.getAbsolutePath()); }, getProperty: function () { return String(home.getAbsolutePath()); } };
var TestEngine = { windows: false, isWindows: function () { return this.windows; } };
var TestProcessUtils = {
	getDefaultNodeVersion: function () { return "26.0.0"; },
	getDefaultNodeDir: function () { return managed; },
	getNodeDir: function () { return managed; }
};
// the files of the folders, executable as Windows reports any file
function files(dir, names) {
	FileUtils.deleteDirectory(dir);
	dir.mkdirs();
	names.forEach(function (name) {
		var file = new File(dir, name);
		FileUtils.writeStringToFile(file, "", "UTF-8");
		file.setExecutable(true);
	});
}
function found(name, windows) {
	TestEngine.windows = windows;
	var path = String(frontendExecutable(name, "authoring"));
	var base = String(root.getAbsolutePath()) + File.separator;
	return path.indexOf(base) === 0 ? path.substring(base.length) : path;
}

try {
	home.mkdirs();
	files(bin, ["npm", "npm.cmd", "node", "node.exe"]);
	files(managed, ["npm.cmd", "node.exe"]);
	assert(found("npm", true) === "bin/npm.cmd".replace("/", File.separator), "on Windows the PATH gives npm.cmd, not the sh script: " + found("npm", true));
	assert(found("node", true) === "bin/node.exe".replace("/", File.separator), "and node.exe: " + found("node", true));
	assert(found("npm", false) === "bin/npm".replace("/", File.separator), "elsewhere the name itself, as before: " + found("npm", false));
	// only the sh script on the PATH: the managed Node of the Studio
	files(bin, ["npm"]);
	assert(found("npm", true) === "managed/npm.cmd".replace("/", File.separator), "the managed npm.cmd: " + found("npm", true));
} finally {
	FileUtils.deleteDirectory(root);
}
print("frontend-executable-windows OK (" + count + " checks)");
