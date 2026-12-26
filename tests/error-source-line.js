// In the Studio, the error of a run names the FlowScript line of its node (sourceLine), and an error of the runtime itself
// names the innermost node it went through (path): a human goes from the error to the statement without a debugger
// (audit 11/12, E8). On a server, the envelope has no line.
var engineDir = new java.io.File(arguments.length ? arguments[0] : "_flow").getCanonicalFile();
var __flowEngineDir = String(engineDir.getAbsolutePath()), files = Packages.org.apache.commons.io.FileUtils;
var __flowProjectDir = String(java.nio.file.Files.createTempDirectory("flow-error-source-line-").toFile().getAbsolutePath());
var checks = 0;
function assert(value, message) { checks++; if (!value) throw new Error(message); }
var source = String(files.readFileToString(new java.io.File(engineDir, "Engine.js"), "UTF-8"));
// Packages with Engine.isStudioMode() answering true, all else unchanged (as build-acceptance-studio.js)
function overlay(real, path, leaf) {
	return new Proxy({}, { get: function (target, key) {
		if (String(key) !== path[0]) return real[key];
		return path.length === 1 ? leaf(real[key]) : overlay(real[key], path.slice(1), leaf);
	} });
}
var studioPackages = overlay(Packages, ["com", "twinsoft", "convertigo", "engine", "Engine"], function (engineClass) {
	return new Proxy({}, { get: function (target, key) {
		return String(key) === "isStudioMode" ? function () { return true; } : engineClass[key];
	} });
});
var server = eval(source);
var studio = (function (Packages) { return eval(source); })(studioPackages);
function run(engine, name, code, trace) {
	return JSON.parse(String(engine.flowCodeRun(JSON.stringify({ name: name, code: code, input: {}, includeTrace: trace === true }))));
}
function v3(name, body) { return "const _flow = { sourceVersion: 3 }\nfunction " + name + "({ input, config, result }) {\n" + body + "\n}\n"; }

var thrown = v3("Thrown", "  let n = 1\n  n += 1\n  throw { code: \"BROKEN\", message: \"broken here\" }");
var inStudio = run(studio, "Thrown", thrown);
assert(inStudio.ok === false && inStudio.error.code === "BROKEN" && inStudio.error.sourceLine === 5,
	"the Studio error names the line of the throw: " + JSON.stringify(inStudio).substring(0, 600));
var onServer = run(server, "Thrown", thrown);
assert(onServer.ok === false && onServer.error.code === "BROKEN" && onServer.error.sourceLine === undefined,
	"a server error has no source line: " + JSON.stringify(onServer).substring(0, 600));

// The message of a throw of the Flow stays its own (an application shows it); an error of the runtime says its line
assert(inStudio.error.message === "broken here", "the message of a throw is unchanged: " + inStudio.error.message);

// An error of the runtime itself (a property of undefined) names the line of its statement too
var broken = run(studio, "Broken", v3("Broken", "  let n = 1\n  result.x = n.toFixed(200)\n  return result"));
assert(broken.ok === false && broken.error.sourceLine === 4, "a runtime error names its line: " + JSON.stringify(broken).substring(0, 600));
assert(/ \(step "result\.x = local\.n\.toFixed\(200\)", line 4\)$/.test(broken.error.message),
	"the message of a runtime error says the step, as the tree shows it, and the line: " + broken.error.message);

// A nested node gives its own line, not the one of its loop
var nested = run(studio, "Nested", v3("Nested", "  for (const item of [1, 2]) {\n    if (item > 1) {\n      throw { code: \"TOO_BIG\", message: \"too big\" }\n    }\n  }"));
assert(nested.ok === false && nested.error.code === "TOO_BIG" && nested.error.sourceLine === 5,
	"the innermost node gives the line: " + JSON.stringify(nested).substring(0, 600));

// On a server too, an error of the runtime names its node
var serverBroken = run(server, "Broken", v3("Broken", "  let n = 1\n  result.x = n.toFixed(200)\n  return result"));
assert(serverBroken.ok === false && serverBroken.error.path !== "" && serverBroken.error.sourceLine === undefined,
	"a server runtime error names its node, without a line: " + JSON.stringify(serverBroken).substring(0, 600));
// After an edit in the same session, the line follows the names the run gave (its session), not fresh names
assert(run(studio, "Edited", v3("Edited", "  let n = 1\n  result.x = 1\n  return result")).ok === true, "the first version runs");
var edited = run(studio, "Edited", v3("Edited", "  let n = 1\n  result.x = n.toFixed(200)\n  result.x = 1\n  return result"));
assert(edited.ok === false && edited.error.sourceLine === 4, "an edited Flow gives the line of the statement: " + JSON.stringify(edited).substring(0, 600));

// An error of a called Flow names its node there: the line is the one of the call, not of a namesake in the caller
files.writeStringToFile(new java.io.File(__flowProjectDir, "_flow/flows/Child.flow.js"),
	v3("Child", "  let n = 1\n  result.y = 2\n  result.x = n.toFixed(200)\n  return result"), "UTF-8");
var called = run(studio, "Parent", v3("Parent", "  result.x = 1\n  let n = 2\n  local.child = flow.call({ flow: \"Child\" })\n  return result"));
assert(called.ok === false && called.error.sourceLine === 5 && called.error.path === "child", "an error of a called Flow gives the line and the name of the call: " + JSON.stringify(called).substring(0, 600));
// Without name, the run names its session from the qname: the line follows that session after an edit
function runAs(engine, request) { return JSON.parse(String(engine.flowCodeRun(JSON.stringify(Object.assign({ input: {} }, request))))); }
assert(runAs(studio, { qname: "P.Renamed", code: v3("Renamed", "  let n = 1\n  result.x = 1\n  return result") }).ok === true, "the qname version runs");
var byQName = runAs(studio, { qname: "P.Renamed", code: v3("Renamed", "  let n = 1\n  result.x = n.toFixed(200)\n  result.x = 1\n  return result") });
assert(byQName.ok === false && byQName.error.sourceLine === 4, "a run named by its qname gives the line: " + JSON.stringify(byQName).substring(0, 600));
// Without code, the run reads the saved Flow: its line too
var saved = runAs(studio, { name: "Child" });
assert(saved.ok === false && saved.error.sourceLine === 5, "a run of the saved Flow gives the line: " + JSON.stringify(saved).substring(0, 600));
// A block that calls another block fails in a node of its own, which the source has not: the error names the step around it
var within = v3("Within", "  result.x = 1\n  for (const item of [1]) {\n    result.y = 2\n    const rows = date.today({ timeZone: \"Nowhere\" })\n  }\n  return result");
var inner = run(studio, "Within", within);
assert(inner.error.sourceLine === 6 && inner.error.path === "rows", "the step that calls the block: " + JSON.stringify(inner).substring(0, 600));
// On a server, a run tells the line to the session of a developer only (learnResultSchema, set by the host)
function requested(more) {
	return JSON.parse(String(server.run(JSON.stringify(Object.assign({ flowName: "Within", projectDir: __flowProjectDir, flowSource: within, input: {} }, more)))));
}
var developer = requested({ learnResultSchema: true }), anyone = requested({ input: { learnResultSchema: true } });
assert(developer.error.sourceLine === 6 && developer.error.path === inner.error.path, "a developer has the line of the step: " + JSON.stringify(developer).substring(0, 600));
assert(anyone.error.code === inner.error.code && anyone.error.sourceLine === undefined && anyone.error.path === "call:date.calendar", "anyone else has the error alone: " + JSON.stringify(anyone).substring(0, 600));
print("error-source-line OK (" + checks + " checks)");
