const _meta = {
  "sourceVersion": 2,
  "version": 1,
  "icon": "mdi:variable",
  "tags": [
    "set",
    "assign",
    "write",
    "scope",
    "variable",
  ],
  "description": "Gives a value to a variable of the Flow (local) or to a field of its result (result).",
  "summary": "{{path}} = {{value}}",
  "longDescription": "Use path to choose the destination and value for the content. A value made of one expression keeps the type of its result.\n\n```flowscript\nresult.answer = input.value + 1\n```",
  "properties": {
    "path": {
      "label": "Destination",
      "kind": "path",
      "mode": "write",
      "default": "result.value",
      "description": "Variable or result field that receives the value, e.g. local.total or result.order.",
    },
    "value": {
      "label": "Value",
      "kind": "value",
      "type": "unknown",
      "default": "",
      "description": "Value to give. Write an expression (a field of a missing value gives nothing instead of an error, and local.items[0] reads an item of a list), a quoted text, or a text holding values such as `Total: ${local.total}`.",
    },
  },
  "runtime": "rhino",
  "outputs": { "out": { "type": "unknown", "hidden": true } },
  "hooks": {
    "file": "set.hooks.js",
  },
}

(function () {
	function prop(node, key) {
		return node && node.props && node.props[key] !== undefined ? node.props[key] : node && node[key];
	}

	return {
		stateless: true,
		prepareNode: function (node, helpers) {
			var write = helpers.compileWrite(helpers.props.path);
			var resolve = helpers.props.value !== undefined ? helpers.compileValue(helpers.props.value) : null;
			var runner = function (ctx) { return write(ctx, resolve ? resolve(ctx) : undefined); };
			return helpers.debug ? helpers.debug(runner,
				function (ctx) { return { path: helpers.props.path, value: resolve ? resolve(ctx) : undefined }; },
				function (ctx, _node, args) { return write(ctx, args.value); }) : runner;
		},
		run: function (ctx, node) {
			var props = ctx.props(node);
			return ctx.write(props.path, ctx.input(props));
		}
	};
}())
