// FLOWSCRIPT_HARDCODED_SERVICE_URL is for a URL written in the code of a Flow. A URL of the _flow header (a default of
// _flow.config, an input's default) is the weakest layer of the Flow's configuration, which the project's FlowEngine
// config replaces per environment: it is not hard-coded, and the warning sent an agent to move it to engine.yaml.
var engineDir = new java.io.File(arguments.length ? arguments[0] : "_flow").getCanonicalFile();
var __flowEngineDir = String(engineDir.getAbsolutePath());
var project = java.nio.file.Files.createTempDirectory("flow-hardcoded-url-").toFile();
var __flowProjectDir = String(project.getAbsolutePath());
var files = Packages.org.apache.commons.io.FileUtils;
var checks = 0;
function assert(value, message) { checks++; if (!value) throw new Error(message); }
try {
	var engine = eval(String(files.readFileToString(new java.io.File(engineDir, "Engine.js"), "UTF-8")));
	function api(name, request) { return JSON.parse(String(engine[name](JSON.stringify(request)))); }
	var USERS = "https://jsonplaceholder.typicode.com/users";
	function flow(header, body) {
		return 'const _flow = {\n  sourceVersion: 3,\n  accessibility: "public",\n' + header +
			'  inputs: { numero: { type: "string", default: "" } },\n}\n\nfunction Chercher({ input, config, result }) {\n' + body + '\n}\n';
	}
	function warnings(source) {
		var out = api("flowSourceValidate", { name: "Chercher", code: source });
		assert(out.ok, "The source is valid: " + JSON.stringify(out.diagnostics) + "\n" + source);
		return (out.diagnostics || []).filter(function (d) { return d.code === "FLOWSCRIPT_HARDCODED_SERVICE_URL"; });
	}
	var fromConfig = '  const reponse = http.get({ url: config.usersUrl + "/" + input.numero })\n  return { nom: reponse.body.name }';
	var inCode = '  const reponse = http.get({ url: "' + USERS + '/" + input.numero })\n  return { nom: reponse.body.name }';

	// the case of ds2-A-flow: the URL is a default of _flow.config, the code reads config
	assert(warnings(flow('  config: { usersUrl: "' + USERS + '" },\n', fromConfig)).length === 0,
		"A URL of _flow.config is a default of the configuration, not a hard-coded URL");
	// an input's default is not hard-coded either
	assert(warnings(flow('  config: {},\n', '  return { url: input.numero }').replace('default: ""', 'default: "' + USERS + '"')).length === 0,
		"A URL default of an input is not hard-coded");
	// a URL in the code is, at its line, with the hint naming both places of a default
	var found = warnings(flow('  config: {},\n', inCode));
	assert(found.length === 1 && found[0].urlCount === 1 && found[0].line === 9, "A URL in the code is hard-coded: " + JSON.stringify(found));
	assert(/default in _flow\.config or in the project's FlowEngine config/.test(found[0].hint), found[0].hint);
	// the same URL in the header and in the code: the code's is counted
	found = warnings(flow('  config: { usersUrl: "' + USERS + '/" },\n', inCode));
	assert(found.length === 1 && found[0].urlCount === 1 && found[0].line === 9, "The code's copy of a header URL is hard-coded: " + JSON.stringify(found));

	print("OK flowscript-hardcoded-url (" + checks + " checks)");
} finally {
	files.deleteQuietly(project);
}
