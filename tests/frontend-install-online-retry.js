// An npm install with --prefer-offline takes the package documents of the cache without revalidating them: a cache
// older than a pinned version fails (ETARGET, seen on a Windows machine whose cache predated @sveltejs/kit 3). A failed
// install is run once more with --prefer-online, by the synchronous steps (frontendRunProcess) and by the background
// preparation of the dev mode; another command, or a second failure, is not retried.
var engineDir = new java.io.File(arguments[0]).getCanonicalFile();
var File = java.io.File;
var FileUtils = Packages.org.apache.commons.io.FileUtils;
var source = String(FileUtils.readFileToString(new File(engineDir, "Engine.js"), "UTF-8"));
var count = 0;
function assert(value, message) { count++; if (!value) throw new Error(message); }
function extract(name) {
	var start = source.indexOf("\n\tfunction " + name + "(");
	assert(start >= 0, name + " must remain extractable");
	var end = source.lastIndexOf("\n\t}", source.indexOf("\n\tfunction ", start + 1)) + 3;
	return eval("(" + source.substring(start, end).trim() + ")");
}

var logs = [];
function frontendStudioLog(message) { logs.push(String(message)); }
function javaStringList(values) { var list = new java.util.ArrayList(); values.forEach(function (v) { list.add(String(v)); }); return list; }
function frontendReadProcessOutput(stream) { return String(new java.lang.String(stream.readAllBytes(), "UTF-8")); }
var frontendCancellableBuild = new Packages.java.lang.ThreadLocal();
function frontendDestroyProcessTree() {}
function frontendDependencyFingerprint() { return "fingerprint"; }
var stamps = [];
function writeFrontendDependencyInstallStamp(root, fingerprint, kind) { stamps.push(kind); }
function frontendExecutable() { return "npm"; }
function frontendKeepSharedAppModules() {}
function frontendLogTail(file) { return String(FileUtils.readFileToString(file, "UTF-8")); }
function frontendProcessAlive() { return false; }
var runtimeState = { frontendDependencyFingerprints: {} };

var frontendOnlineRetryArgs = extract("frontendOnlineRetryArgs");
var frontendRunProcessOnce = extract("frontendRunProcessOnce");
var frontendRunProcess = extract("frontendRunProcess");
var frontendStartDependencyPreparation = extract("frontendStartDependencyPreparation");
var frontendFinishPreparation = extract("frontendFinishPreparation");

var root = java.nio.file.Files.createTempDirectory("flow-install-online-retry-").toFile();
// npm of a stale cache: an install fails with --prefer-offline and succeeds with --prefer-online; each run is counted
var npm = new File(root, "npm");
var runs = new File(root, "runs.txt");
FileUtils.writeStringToFile(npm, [
	"#!/bin/sh",
	"echo \"$*\" >> '" + runs.getAbsolutePath() + "'",
	"case \"$*\" in *--prefer-offline*) echo 'npm error code ETARGET'; exit 1;; esac",
	"case \"$*\" in *fail-always*) exit 1;; esac",
	"echo 'added 1 package'; exit 0"
].join("\n") + "\n", "UTF-8");
npm.setExecutable(true);
function runLines() { return runs.isFile() ? String(FileUtils.readFileToString(runs, "UTF-8")).trim().split("\n") : []; }
function resetRuns() { FileUtils.deleteQuietly(runs); }

try {
	var install = [String(npm.getAbsolutePath()), "--prefix", String(root.getAbsolutePath()), "install", "--prefer-offline", "--no-audit", "--no-fund"];
	assert(frontendOnlineRetryArgs(install).join(" ") === install.join(" ").replace("--prefer-offline", "--prefer-online"), "the retry prefers online");
	assert(frontendOnlineRetryArgs([String(npm.getAbsolutePath()), "run", "build"]) === null, "another command is not retried");

	// 1. a synchronous install: one failed attempt, then one online, which succeeds
	var run = frontendRunProcess(install, root, {});
	assert(run.exitCode === 0, "the install succeeds online: " + run.output);
	assert(runLines().length === 2 && /--prefer-offline/.test(runLines()[0]) && /--prefer-online/.test(runLines()[1]),
		"one retry, with --prefer-online: " + runLines());
	assert(run.output.indexOf("ETARGET") >= 0 && run.output.indexOf("added 1 package") >= 0, "the output keeps both attempts");

	// 2. a command that is not an install is run once
	resetRuns();
	var build = frontendRunProcess([String(npm.getAbsolutePath()), "run", "fail-always"], root, {});
	assert(build.exitCode === 1 && runLines().length === 1, "a failed build is not retried: " + runLines());

	// 3. an install that fails online too fails, after a single retry
	resetRuns();
	var always = frontendRunProcess(install.concat(["fail-always"]), root, {});
	assert(always.exitCode === 1 && runLines().length === 2, "no second retry: " + runLines());

	// 4. the background preparation of the dev mode: retried once, prepared, the log keeps the first attempt
	resetRuns();
	var entry = { generatedRoot: String(root.getAbsolutePath()) };
	frontendStartDependencyPreparation(entry, install, root, {}, root, "fingerprint", "app");
	frontendFinishPreparation(entry, true);
	assert(entry.status === "prepared", "the background install is prepared after its retry: " + entry.status + " " + JSON.stringify(entry.error || null));
	assert(runLines().length === 2 && /--prefer-online/.test(runLines()[1]), "one background retry: " + runLines());
	var log = String(FileUtils.readFileToString(new File(entry.setupLogFile), "UTF-8"));
	assert(log.indexOf("ETARGET") >= 0 && log.indexOf("added 1 package") >= 0, "the setup log keeps both attempts: " + log);

	// 5. a new preparation of the same entry (the app after the builder) gets its own retry
	resetRuns();
	frontendStartDependencyPreparation(entry, install, root, {}, root, "fingerprint", "app");
	frontendFinishPreparation(entry, true);
	assert(entry.status === "prepared" && runLines().length === 2, "a new preparation is retried too: " + runLines());

	// 6. a background install that fails online too is failed
	resetRuns();
	var failing = { generatedRoot: String(root.getAbsolutePath()) };
	frontendStartDependencyPreparation(failing, install.concat(["fail-always"]), root, {}, root, "fingerprint", "builder");
	frontendFinishPreparation(failing, true);
	assert(failing.status === "failed" && runLines().length === 2, "failed after one retry: " + failing.status + " " + runLines());
} finally {
	FileUtils.deleteDirectory(root);
}
print("frontend-install-online-retry OK (" + count + " checks)");
