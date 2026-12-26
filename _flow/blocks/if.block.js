const _meta = {
  longDescription: "```flowscript\nif (input.value > 0) {\n  result.positive = true\n}\n```",
  "sourceVersion": 2,
  "version": 1,
  "icon": "mdi:source-branch",
  "tags": [
    "control",
  ],
  "description": "Runs then when condition is truthy, else otherwise.",
  "summary": "if {{condition}}",
  "slots": [
    {
      "name": "then",
      "label": "Then",
      "acceptsFrom": "parentSlot",
      "scope": "caller",
      "description": "Runs in the caller scope when the condition is truthy.",
    },
    {
      "name": "else",
      "label": "Else",
      "acceptsFrom": "parentSlot",
      "scope": "caller",
      "description": "Runs in the caller scope when the condition is falsy.",
    },
  ],
  "properties": {
    "condition": {
      "label": "Condition",
      "kind": "expression",
      "type": "boolean",
      "default": "true",
      "suggestions": ["true", "false"],
      "description": "Boolean expression deciding which branch runs.",
    },
  },
  "runtime": "rhino",
  "outputs": { "out": { "type": "unknown", "hidden": true } },
  "hooks": {
    "file": "if.hooks.js",
  },
  "children": [
    "then",
    "else",
  ],
}

(function () {
	function prop(node, key) {
		return node && node.props && node.props[key] !== undefined ? node.props[key] : node && node[key];
	}

	return {
		stateless: true,
		prepareNode: function (node, helpers) {
			var condition = helpers.compileExpression(helpers.props.condition);
			var runner = function (ctx, runNode) {
				var ok = !!condition(ctx);
				return ctx.runNodes(ok ? (runNode.then || []) : (runNode["else"] || []));
			};
			return helpers.debug ? helpers.debug(runner,
				function (ctx) { return { condition: !!condition(ctx) }; },
				function (ctx, runNode, args) { return ctx.runNodes(args.condition ? (runNode.then || []) : (runNode["else"] || [])); }) : runner;
		},
		run: function (ctx, node) {
			var props = ctx.props(node);
			var ok = !!ctx.expr(props.condition);
			return ctx.runNodes(ok ? (node.then || []) : (node["else"] || []));
		}
	};
}())
