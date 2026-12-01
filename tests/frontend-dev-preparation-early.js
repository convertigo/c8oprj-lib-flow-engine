// A first frontend does not wait for its dependencies. In the Studio, a runtime created (the first Flow call, the start
// of a conversation of the Assistant) prepares the dependencies of the Svelte builder in the background, never twice at
// the same time, and checks them again at the next runtime once finished (frontendBuilderWarmup), without any call of an
// agent. A dev start (the bootstrap of a frontend,
// dev.ensure) goes on by itself from the builder dependencies to the application (generated from the sources it has,
// its dependencies installed) and to Vite, without any page synchronized (frontendStartDevActivationWatcher). A state
// file is replaced in one step, retried while another process holds it (replaceFile): Windows refused the copy over the
// production state file Vite keeps open (FileAlreadyExistsException).
var engineDir = new java.io.File(arguments[0]).getCanonicalFile();
var File = java.io.File;
var FileUtils = Packages.org.apache.commons.io.FileUtils;
var source = String(FileUtils.readFileToString(new File(engineDir, "Engine.js"), "UTF-8"));
var count = 0;
function assert(value, message) { count++; if (!value) throw new Error(message); }
function functionText(name) {
	var start = source.indexOf("\n\tfunction " + name + "(");
	assert(start >= 0, name + " must remain extractable");
	return source.substring(start, source.lastIndexOf("\n\t}", source.indexOf("\n\tfunction ", start + 1)) + 3).trim();
}
function extract(name, replacements) {
	var text = functionText(name);
	(replacements || []).forEach(function (r) { text = text.split(r[0]).join(r[1]); });
	return eval("(" + text + ")");
}
var logs = [];
function frontendStudioLog(message) { logs.push(String(message)); }
function canonicalPath(file) { return String(file.getCanonicalPath()); }
var root = java.nio.file.Files.createTempDirectory("flow-dev-preparation-early-").toFile();

try {
	// 1. the builder dependencies at the creation of a runtime, in the Studio, once per builder folder
	var TestEngine = { studio: true, isStudioMode: function () { return this.studio; } };
	var builder = new File(root, "builder");
	builder.mkdirs();
	FileUtils.writeStringToFile(new File(builder, "package.json"), "{}", "UTF-8");
	var toolRoot = builder;
	function frontendSvelteToolRoot() { return toolRoot; }
	var ensured = [];
	var entered = new java.util.concurrent.CountDownLatch(1);
	var release = new java.util.concurrent.CountDownLatch(1);
	var finished = new java.util.concurrent.CountDownLatch(2);
	function ensureFrontendDocumentDependencies(resourceRoot) {
		ensured.push(String(resourceRoot));
		entered.countDown();
		release.await(10, java.util.concurrent.TimeUnit.SECONDS);
		finished.countDown();
	}
	var frontendBuilderWarmup = extract("frontendBuilderWarmup", [["Packages.com.twinsoft.convertigo.engine.Engine", "TestEngine"]]);
	assert(frontendBuilderWarmup() === true, "a runtime created in the Studio starts the preparation");
	assert(entered.await(10, java.util.concurrent.TimeUnit.SECONDS) && ensured.length === 1 && ensured[0] === String(builder),
		"the builder dependencies are prepared in the background, without any call of an agent: " + ensured);
	assert(frontendBuilderWarmup() === false && ensured.length === 1, "never twice at the same time");
	release.countDown();
	for (var wait = 0; wait < 100 && java.lang.System.getProperties().containsKey(
		"convertigo.flow.frontendBuilderWarmup.running." + String(builder.getAbsolutePath())); wait++) java.lang.Thread.sleep(50);
	// dependencies removed or a new version of the builder: the next runtime created checks them again
	assert(frontendBuilderWarmup() === true, "once finished, a runtime created checks them again");
	assert(finished.await(10, java.util.concurrent.TimeUnit.SECONDS) && ensured.length === 2, "checked again: " + ensured);
	TestEngine.studio = false;
	toolRoot = new File(root, "other");
	toolRoot.mkdirs();
	FileUtils.writeStringToFile(new File(toolRoot, "package.json"), "{}", "UTF-8");
	assert(frontendBuilderWarmup() === false, "not on a server: its builds prepare their dependencies when asked");
	TestEngine.studio = true;
	toolRoot = new File(root, "none");
	assert(frontendBuilderWarmup() === false, "nothing without a loaded builder");
	assert(/\n\tfrontendBuilderWarmup\(\);\n\treturn sharedRuntime \? Object\.freeze\(api\) : api;/.test(source),
		"each runtime created asks for it");

	// 2. a dev start goes on from the builder dependencies to the application and Vite, without any page synchronized
	var calls = [];
	function frontendFinishPreparation(entry, wait) { calls.push("finish:" + entry.setupKind); entry.status = entry.failNext ? "failed" : "prepared"; }
	function frontendExecutable() { return "npm"; }
	function frontendExecutablePathPrefix() { return ""; }
	function frontendSvelteResourceRoot() { return builder; }
	function frontendProjectRootFile() { return root; }
	function frontendGeneratedRootFile() { return new File(root, "_private/svelte"); }
	function frontendPrepareGeneratedApp(request, blocks, info, entry) { calls.push("app"); entry.setupKind = "app"; entry.status = "starting"; }
	function frontendWriteDevState() { calls.push("state"); }
	function frontendActivatePreparedDev(request, blocks, info, entry) { calls.push("vite:" + entry.status); }
	var frontendContinueDevWithApp = extract("frontendContinueDevWithApp");
	var frontendStartDevActivationWatcher = extract("frontendStartDevActivationWatcher");
	function watch(entry) {
		frontendStartDevActivationWatcher({}, {}, {}, entry);
		if (entry.activationThread) entry.activationThread.join(10000);
	}
	var entry = { setupKind: "builder", status: "starting" };
	watch(entry);
	assert(calls.join(",") === "finish:builder,app,state,finish:app,vite:prepared",
		"builder, then the application, then Vite, by itself: " + calls);
	calls = [];
	watch({ setupKind: "builder", status: "starting", failNext: true });
	assert(calls.join(",") === "finish:builder,state", "a failed builder preparation goes no further: " + calls);
	calls = [];
	watch({ setupKind: "app", status: "starting" });
	assert(calls.join(",") === "finish:app,vite:prepared", "an application preparation starts Vite, as before: " + calls);
	calls = [];
	watch({ setupKind: "builder", status: "failed" });
	assert(calls.length === 0, "nothing for a failed start");

	// 3. a state file replaced in one step, retried while another process holds it
	var ResourceFiles = java.nio.file.Files;
	var ResourceCopyOption = java.nio.file.StandardCopyOption;
	var replaceFile = extract("replaceFile");
	var target = new File(root, ".flow-svelte-production.json");
	FileUtils.writeStringToFile(target, "old", "UTF-8");
	var temporary = new File(root, "flow-svelte-production-1.json");
	FileUtils.writeStringToFile(temporary, "new", "UTF-8");
	replaceFile(temporary, target);
	assert(String(FileUtils.readFileToString(target, "UTF-8")) === "new" && !temporary.exists(), "an existing file is replaced");
	var failures = 2, tries = 0;
	var real = ResourceFiles;
	ResourceFiles = { move: function (from, to, a, b) { tries++; if (failures-- > 0) throw new java.nio.file.FileAlreadyExistsException(String(to)); return real.move(from, to, a, b); } };
	replaceFile = extract("replaceFile");
	FileUtils.writeStringToFile(temporary, "again", "UTF-8");
	replaceFile(temporary, target);
	assert(tries === 3 && String(FileUtils.readFileToString(target, "UTF-8")) === "again", "retried while the file is held: " + tries);
	failures = 99; tries = 0;
	FileUtils.writeStringToFile(temporary, "never", "UTF-8");
	var refused = false;
	try { replaceFile(temporary, target); } catch (e) { refused = true; }
	assert(refused && tries === 5, "it gives up after 5 attempts: " + tries);
	["frontendWriteProductionState"].forEach(function (name) {
		var text = functionText(name);
		assert(text.indexOf("replaceFile(temporary, file)") >= 0 && text.indexOf("renameTo") < 0 && text.indexOf("copyFile") < 0,
			name + " replaces its file in one step");
	});
} finally {
	FileUtils.deleteDirectory(root);
}
print("frontend-dev-preparation-early OK (" + count + " checks)");
