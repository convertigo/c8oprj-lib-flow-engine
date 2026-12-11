// A Flow or a composite block created in the Studio is born in FlowScript v3 (audit 11/12, A.1): the two sources the
// Studio writes (Flow.DEFAULT_FLOW_SOURCE and FlowEngineBridge.defaultFlowBlockCode, copied here) are accepted as they
// are, stay v3, and run. A v2 source already written keeps its version.
var engineDir = new java.io.File(arguments.length > 0 ? arguments[0] : "_flow").getAbsoluteFile();
var __flowEngineDir = String(engineDir.getAbsolutePath());
var __flowProjectDir = String(java.nio.file.Files.createTempDirectory("flow-new-sources-v3-").toAbsolutePath());
var files = Packages.org.apache.commons.io.FileUtils;
var engine = eval(String(files.readFileToString(new java.io.File(engineDir, "Engine.js"), "UTF-8")));
var checks = 0;
function assertTrue(value, message) { checks++; if (!value) throw new Error(message); }

var newFlow = "const _flow = { sourceVersion: 3 }\nfunction Flow({ input, config, result }) {\n  return result\n}\n";
var run = JSON.parse(String(engine.flowCodeRun(JSON.stringify({ name: "GetOrders", code: newFlow, input: {} }))));
assertTrue(run.ok === true, "the source of a new Flow runs under its own name: " + JSON.stringify(run).substring(0, 400));
var tree = JSON.parse(String(engine.describeTree(JSON.stringify({ target: "flow", name: "GetOrders", flowName: "GetOrders", flowSource: newFlow }))));
assertTrue(tree.ok !== false, "the tree of a new Flow is described: " + JSON.stringify(tree.error || "").substring(0, 400));

var newBlock = [
	"const _meta = {",
	"  \"sourceVersion\": 3,",
	"  \"version\": 1,",
	"  \"runtime\": \"flow\",",
	"  \"icon\": \"mdi:source-branch\",",
	"  \"description\": \"New composite Flow block.\",",
	"  \"tags\": [\"composite\"],",
	"  \"properties\": {},",
	"  \"outputs\": {",
	"    \"out\": { \"type\": \"unknown\" }",
	"  }",
	"}",
	"",
	"const _flow = { sourceVersion: 3 }",
	"",
	"function prepare({ input, config, result }) {",
	"  return result",
	"}",
	""].join("\n");
var created = JSON.parse(String(engine.blockCreate(JSON.stringify({ name: "shop.prepare", projectDir: __flowProjectDir, code: newBlock }))));
assertTrue(created.ok !== false, "the Studio template of a new block is accepted: " + JSON.stringify(created).substring(0, 500));
var written = String(files.readFileToString(new java.io.File(__flowProjectDir, "_flow/blocks/shop/prepare.block.js"), "UTF-8"));
assertTrue(/"sourceVersion": 3/.test(written) && /const _flow = \{ sourceVersion: 3 \}/.test(written),
	"the new block stays v3: " + written.substring(0, 500));
print("studio-new-sources-v3 OK (" + checks + " checks)");
