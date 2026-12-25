const _meta = {
  "sourceVersion": 2,
  "version": 1,
  "icon": "mdi:code-json",
  "description": "Parses JSON text into a native value.",
  "summary": "parse {{text}}",
  "targets": [
    "backend",
    "frontend",
  ],
  "effects": [],
  "implementations": {
    "backend": {
      "runtime": "rhino",
    },
    "frontend": {
      "runtime": "browser",
      "file": "parse.browser.js",
    },
  },
  "properties": {
    "text": {
      "label": "JSON text",
      "kind": "template",
      "type": "string",
      "default": "${local.text}",
      "description": "JSON text to parse.",
    },
  },
  "outputs": {
    "out": {
      "type": "unknown", "description": "Value read from the JSON text.",
    },
  },
  "runtime": "rhino",
  "hooks": {
    "file": "parse.hooks.js",
  },
}

(function () {
	function prop(node, key) {
		return node && node.props && node.props[key] !== undefined ? node.props[key] : node && node[key];
	}

	return {
		run: function (ctx, node) {
			var props = ctx.props(node);
			var text = ctx.template(props.text);
			if (typeof text !== "string") {
				return text;
			}
			return JSON.parse(text);
		},
		debug: {
			resolve: function (ctx, node) {
				return { text: ctx.template(ctx.props(node).text) };
			},
			run: function (ctx, node, args) {
				return typeof args.text !== "string" ? args.text : JSON.parse(args.text);
			}
		}
	};
}())
