// A caught HTTP session failure must stop the next child before it writes.
var File = java.io.File, files = Packages.org.apache.commons.io.FileUtils;
var __flowEngineDir = String(new File(arguments.length ? arguments[0] : "_flow").getCanonicalPath());
var project = java.nio.file.Files.createTempDirectory("flow-call-session-unavailable-").toFile();
var __flowProjectDir = String(project.getAbsolutePath());
var marker = new File(project, "child.txt");
var servlet = Packages.jakarta.servlet.http;
var RequestWrapper = Packages.com.twinsoft.convertigo.engine.util.HttpServletRequestTwsWrapper;
var failure = new Packages.com.twinsoft.convertigo.engine.sessions.SessionStoreUnavailableException("Session unavailable in fixture");
var Class = java.lang.Class, Proxy = java.lang.reflect.Proxy, InvocationHandler = java.lang.reflect.InvocationHandler;
var handles = java.lang.invoke.MethodHandles;
var sessionType = Class.forName("jakarta.servlet.http.HttpSession");

// Throw from Java so the real session wrapper records the original exception.
var throwing = handles.throwException(Class.forName("java.lang.Object"), failure.getClass()).bindTo(failure);
throwing = handles.dropArguments(throwing, 0, java.util.List.of(
	Class.forName("java.lang.Object"), Class.forName("java.lang.reflect.Method"), Class.forName("[Ljava.lang.Object;")));
var failedRead = java.lang.invoke.MethodHandleProxies.asInterfaceInstance(Class.forName("java.lang.reflect.InvocationHandler"), throwing);
function session(handler) {
	var delegate = Proxy.newProxyInstance(sessionType.getClassLoader(), [sessionType], handler);
	var request = new servlet.HttpServletRequest({
		getCharacterEncoding: function () { return "UTF-8"; },
		getMethod: function () { return "GET"; },
		getQueryString: function () { return null; },
		getParameterMap: function () { return java.util.Collections.emptyMap(); },
		getSession: function () { return delegate; }
	});
	return new RequestWrapper(request).getSession();
}

function assert(ok, message) { if (!ok) throw new Error(message); }
function flow(name, body) {
	return "const _flow = { sourceVersion: 3 }\nfunction " + name + "({ input, config, result }) {\n" + body + "\n}\n";
}
function write(name, body) {
	var file = new File(project, "_flow/flows/" + name + ".flow.js");
	file.getParentFile().mkdirs();
	files.writeStringToFile(file, flow(name, body), "UTF-8");
}
var readAndCatch = [
	"  try {",
	'    const value = session.get({ key: "fixture" })',
	"  } catch (e) {",
	"    result.caught = e.message",
	"  }",
	"  result.continued = true"
].join("\n");
var callChild = '  result.child = flow.call({ flow: "Child", onError: "return" })';
write("Child", '  file.writeIfChanged({ path: ' + JSON.stringify(String(marker.getAbsolutePath())) + ', content: "child ran\\n" })\n' +
	"  return { ran: true }");
write("Middle", readAndCatch + "\n" + callChild);

var global = this;
var engine = eval(String(files.readFileToString(new File(__flowEngineDir, "Engine.js"), "UTF-8")));
function run(httpSession, body) {
	global.context = { httpSession: httpSession };
	try {
		return JSON.parse(String(engine.run(JSON.stringify({ flowSource: flow("Parent", body), includeTrace: false }))));
	} finally {
		delete global.context;
	}
}
function refused(label, body, resultOf) {
	var httpSession = session(failedRead);
	var runResult = run(httpSession, body);
	assert(!marker.exists(), label + ": the child wrote its line after the session failure");
	var recorded = null;
	try { RequestWrapper.throwIfSessionUnavailable(httpSession); } catch (e) { recorded = e.javaException; }
	assert(recorded && recorded.equals(failure), label + ": the real wrapper recorded the failure");
	var result = runResult.ok && resultOf(runResult.result);
	assert(result && result.continued && /Session unavailable in fixture/.test(result.caught) &&
		/Session unavailable in fixture/.test(result.refused), label + ": " + JSON.stringify(runResult));
}
refused("raise", readAndCatch + '\n  try {\n    const child = flow.call({ flow: "Child" })\n' +
	"  } catch (e) {\n    result.refused = e.message\n  }", function (result) { return result; });
function returned(result) {
	return { continued: result.continued, caught: result.caught, refused: result.child && result.child.error && result.child.error.message };
}
refused("return", readAndCatch + "\n" + callChild, returned);
refused("second level", '  result.middle = flow.call({ flow: "Middle" })', function (result) {
	return result.middle && returned(result.middle);
});
var healthy = run(session(new InvocationHandler({ invoke: function () { return null; } })),
	'  result.middle = flow.call({ flow: "Middle" })');
assert(healthy.ok && healthy.result.middle.child.ran && String(files.readFileToString(marker, "UTF-8")) === "child ran\n",
	"the healthy child writes its line: " + JSON.stringify(healthy));
print("flow-call-session-unavailable OK");
