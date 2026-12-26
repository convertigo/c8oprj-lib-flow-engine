var engineDir = new java.io.File(arguments[0]).getCanonicalFile();
var __flowEngineDir = String(engineDir);
var project = java.nio.file.Files.createTempDirectory("describe-missing-block-").toFile();
var __flowProjectDir = String(project);
var files = Packages.org.apache.commons.io.FileUtils;
var sourceFile = new java.io.File(project, "_flow/flows/Example.flow.js");
function read(file) { return String(files.readFileToString(file, "UTF-8")); }
function assert(condition, message) { if (!condition) throw new Error(message); }

try {
	var engine = eval(read(new java.io.File(engineDir, "Engine.js")));
	function call(method, args) { return JSON.parse(engine[method](JSON.stringify(args))); }
	function steps(children) {
		return (children || []).reduce(function (all, node) {
			return all.concat(node.kind === "node" ? [node] : [], steps(node.children));
		}, []);
	}
	function checkTree(response, paths) {
		assert(response.ok, JSON.stringify(response.error));
		var nodes = steps(response.children);
		var missing = nodes.filter(function (node) { return node.type === "missing.block"; });
		assert(JSON.stringify(missing.map(function (node) { return node.path; })) === JSON.stringify(paths),
			"Missing steps must keep their positions: " + JSON.stringify(nodes.map(function (node) { return node.path; })));
		assert(nodes[0].type === "set" && nodes[nodes.length - 1].type === "set", "Preserve neighboring steps");
		missing.forEach(function (node) {
			assert(node.summary === "missing.block" && JSON.parse(node.definition).props.x === 1,
				"Show the missing block name and written property");
			var diagnostic = node.diagnostics[0];
			assert(node.diagnostics.length === 1 && diagnostic.severity === "error" && diagnostic.code === "UNKNOWN_BLOCK" &&
				diagnostic.message === "Unknown Flow block: missing.block" && /library/.test(diagnostic.hint), "Show a repair hint on the step");
		});
	}
	var missing = { block: "missing.block", id: "missing", props: { x: 1 } };
	var before = { block: "set", id: "before", props: { path: "local.before", value: 1 } };
	var after = { block: "set", id: "after", props: { path: "result.after", value: 2 } };
	checkTree(call("describeTree", { target: "flow", definition: { nodes: [
		before, { block: "if", props: { condition: true }, then: [missing], else: [missing] },
		{ block: "missing.parent", props: {}, body: [missing] }, after
	] } }), ["nodes[1].then[0]", "nodes[1].else[0]", "nodes[2].body[0]"]);

	var source = [
		'const _flow = { sourceVersion: 2, inputs: { flag: { type: "boolean" } } }',
		'function Example({ input, config, result }) {',
		'  local.before = 1',
		'  if (input.flag) {',
		'    local.value = missing.block({ x: 1 })',
		'  } else {',
		'    missing.block({ x: 1 })',
		'  }',
		'  result.after = 2',
		'}'
	].join("\n");
	[2, 3].forEach(function (version) {
		var code = source.replace("sourceVersion: 2", "sourceVersion: " + version);
		var args = { target: "flow", name: "Example", flowSource: code };
		files.writeStringToFile(sourceFile, code, "UTF-8");
		checkTree(call("describeTree", args), ["nodes[1].then[0]", "nodes[1].else[0]"]);
		checkTree(call("describeTree", { target: "flow", name: "Example", sourceFile: String(sourceFile) }), ["nodes[1].then[0]", "nodes[1].else[0]"]);
		var properties = call("describeTree", Object.assign({}, args, { detail: "inspect", includeProperties: true }));
		assert(properties.ok, "Property inspection: " + JSON.stringify(properties.error));
		var inspected = steps(properties.children).filter(function (node) { return node.type === "missing.block"; })[0];
		assert(inspected.props.x === 1 && inspected.propertyDefinitions.x.label === "x", "Describe the unknown block's written properties: " + JSON.stringify(inspected));
		var palette = call("authoringPalette", Object.assign({}, args, { focusPath: "nodes[1].then[0]", position: "after" }));
		assert(!palette.ok && palette.error.code === "FLOWSCRIPT_CANONICAL_INVALID", "The palette adds nothing to a Flow that cannot be changed");
		var check = call("flowSourceValidate", { name: "Example", code: code });
		assert(!call("flowCodeCheck", { name: "Example", code: code }).ok, "Code check must refuse unknown blocks");
		assert(!check.ok && check.diagnostics.some(function (diagnostic) {
			return diagnostic.code === "UNKNOWN_BLOCK" && diagnostic.message === "Unknown Flow block: missing.block";
		}), "Code check must refuse unknown blocks with the same message");
		assert(!call("run", args).ok, "Execution must refuse an unknown block");
		var saved = call("flowCodeSet", { name: "Example", code: code });
		assert(!saved.ok && !saved.written, "Saving must refuse an unknown block");
		var promoted = call("flowCodePromote", { name: "Example", code: code, revision: check.revision });
		assert(!promoted.ok && promoted.error.code === "FLOWSCRIPT_VALIDATION_FAILED", "Promotion must refuse invalid code");
		assert(!call("applyMutation", Object.assign({}, args, {
			mutation: { op: "replace", path: "nodes[0].props.value", value: 3 }
		})).ok, "Mutating a neighboring step must still refuse invalid source");
		assert(!call("describeTree", Object.assign({}, args, { flowSource: code + "\n}" })).ok, "Syntax errors must still fail");
		assert(read(sourceFile) === code, "Inspection must preserve the source bytes");

		var selected = call("describeTree", Object.assign({}, args, {
			flowSource: code.replace("result.after = 2", "result.after = missing.read({ y: 1 }).rows") }));
		assert(selected.ok && steps(selected.children).some(function (node) { return node.type === "missing.read" && node.diagnostics[0].code === "UNKNOWN_BLOCK"; }),
			"Describe a value selected in the result of a missing block in v" + version + ": " + JSON.stringify(selected.error));
		if (version === 2) {
			var byName = { target: "flow", name: "Example" };
			checkTree(call("describeTree", byName), ["nodes[1].then[0]", "nodes[1].else[0]"]);
			files.writeStringToFile(sourceFile, code.replace(/missing\.block\(\{ x: 1 \}\)/, "3").replace("missing.block({ x: 1 })", "result.other = 3"), "UTF-8");
			var fixed = steps(call("describeTree", byName).children);
			assert(fixed.length && !fixed.some(function (node) { return (node.diagnostics || []).length; }), "A corrected file must be described again");
			files.writeStringToFile(sourceFile, code, "UTF-8");
			assert(call("describeTree", { target: "flow", name: "" }).ok === false, "Without a name nor a source, keep the original error");
		}

		var wrapped = code.replace("local.value = missing.block({ x: 1 })", function () {
			var value = version === 2 ? "missing.child({ value: input.text })" : "input.text";
			return "missing.wrap({ x: " + value + ", $$body() { result.inside = 1 } })";
		});
		var wrappedTree = call("describeTree", Object.assign({}, args, { flowSource: wrapped }));
		assert(wrappedTree.ok, JSON.stringify(wrappedTree.error));
		var wrappedNodes = steps(wrappedTree.children);
		assert(wrappedNodes.some(function (node) { return node.type === "missing.wrap" && node.diagnostics[0].code === "UNKNOWN_BLOCK"; }) &&
			wrappedNodes.some(function (node) { return /\.body\[0\]$/.test(node.path) && node.type === "set"; }),
			"Describe the missing wrapper and its body in v" + version);
		assert(!call("flowCodeCheck", { name: "Example", code: wrapped }).ok, "Check must still refuse the missing wrapper");
		if (version === 2) {
			var wrapper = wrappedNodes.filter(function (node) { return node.type === "missing.wrap"; })[0];
			assert(JSON.parse(wrapper.definition).props.x === "missing.child({ value: input.text })",
				"Preserve the written nested call on the missing block");
		}
	});

	var dependency = new java.io.File(project, "_flow/blocks/demo/dependent.block.js");
	files.writeStringToFile(dependency, 'const _meta = { runtime: "rhino", requiresBlocks: ["missing.library"] };\n' +
		'(function () { return { run: function () {} }; }());', "UTF-8");
	var dependent = source.replace("local.value = missing.block({ x: 1 })", "demo.dependent({})")
		.replace("missing.block({ x: 1 })", "result.other = 3");
	var dependentTree = call("describeTree", { target: "flow", name: "Example", flowSource: dependent, includeProperties: true });
	assert(dependentTree.ok, JSON.stringify(dependentTree.error));
	var dependentStep = steps(dependentTree.children).filter(function (node) { return node.type === "demo.dependent"; })[0];
	assert(dependentStep.diagnostics.some(function (diagnostic) {
		return diagnostic.code === "BLOCK_DEPENDENCY_MISSING" && /missing\.library/.test(diagnostic.message);
	}), "Keep the dependency diagnostic on its step");
	assert(!call("flowCodeCheck", { name: "Example", code: dependent }).ok, "Check must still refuse the missing dependency");
	print("describe-missing-block: passed");
} finally {
	files.deleteDirectory(project);
}
