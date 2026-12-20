// FlowScript v3 is a subset of JavaScript, and the Rhino parser of the reader accepts more (a label on a const, for
// one): a text the engine writes is parsed by acorn, the JavaScript parser in the node modules of the Svelte frontbuilder
// (FLOW_FRONTBUILDER_RESOURCE_ROOT, set by tools/run-library-tests.cjs, or the path given).
function javascriptParser(resourceRoot) {
	var root = String(resourceRoot || java.lang.System.getenv("FLOW_FRONTBUILDER_RESOURCE_ROOT") || "");
	var file = new java.io.File(root, "node_modules/acorn/dist/acorn.js");
	if (!root || !file.isFile()) throw new Error("acorn is not in " + file + ": run npm ci in the Svelte frontbuilder, or set FLOW_FRONTBUILDER_RESOURCE_ROOT");
	var source = String(Packages.org.apache.commons.io.FileUtils.readFileToString(file, "UTF-8"));
	var acorn = (function () {
		var exports = {}, module = { exports: exports };
		eval(source);
		return exports;
	})();
	return {
		// what acorn says of a text that is not JavaScript, or null
		error: function (text) {
			try {
				acorn.parse(String(text), { ecmaVersion: "latest", sourceType: "script" });
				return null;
			} catch (e) {
				return String(e.message);
			}
		}
	};
}
