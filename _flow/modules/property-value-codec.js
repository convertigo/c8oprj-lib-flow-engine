(function () {
	var REFERENCE = /^@(?:[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*(?:#[\w$-]+)?|\[\d+\])*|(?:\.[A-Za-z_$][\w$]*(?:#[\w$-]+)?|\[\d+\])+)$/;
	// Editor transport is textual; the provider's descriptor, never the previous
	// runtime value, determines how that text becomes an AST value.
	// The text of an expression or of a template that holds an object or a list, shown as JSON, is that object or that
	// list: its strings hold ${expression}. Any other text is the expression itself.
	function structured(text) {
		try {
			var value = JSON.parse(text);
			return value && typeof value === "object" ? value : text;
		} catch (error) {
			return text;
		}
	}
	function decode(text, definition, type) {
		definition = definition || {};
		type = type || {};
		text = text == null ? "" : String(text);
		var editor = type.editor || {};
		var encoding = definition.valueEncoding || editor.valueEncoding || "typed";
		if (encoding === "text") return /^(object|array|unknown|any)$/.test(definition.type) ? structured(text) : text;
		// a reference typed as a source of a page writes one (@page.reason, @.orders_list.total). A single name (@value) is one
		// where the page gives this value, which the provider of the page knows.
		if (definition.kind === "binding" && REFERENCE.test(text.trim())) return text.trim();
		if (encoding !== "typed" && encoding !== "json") throw new Error("Unknown editor value encoding: " + encoding);
		if (editor.expressions === true && /\$\{[\s\S]*\}|\{\{[\s\S]*\}\}/.test(text)) return text;
		var shape = encoding === "json" ? type.type : definition.literalType || definition.type || type.type;
		if (shape === "value" || shape === "literal") shape = "unknown";
		if (shape === "string") return text;
		var value;
		try { value = JSON.parse(text.trim()); }
		catch (error) {
			if ((!shape || shape === "unknown") && encoding !== "json") return text;
			throw new Error("Enter a valid " + (shape || "JSON") + " value.");
		}
		if (value === null && definition.nullable === true) return value;
		var actual = value === null ? "null" : Array.isArray(value) ? "array" : typeof value;
		if (shape && shape !== "unknown" && (shape === "integer"
			? actual !== "number" || !isFinite(value) || Math.floor(value) !== value
			: actual !== shape || actual === "number" && !isFinite(value))) {
			throw new Error("Expected " + shape + ", received " + actual + ".");
		}
		return value;
	}
	return { decode: decode };
}())
