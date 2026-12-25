const _meta = {
  "sourceVersion": 2,
  "version": 1,
  "icon": "mdi:select-search",
  "description": "Reads a nested value from a JSON object.",
  "summary": "{{source}} . {{path}}",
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
      "file": "select.browser.js",
    },
  },
  "properties": {
    "source": {
      "label": "Source object",
      "kind": "expression",
      "type": "object",
      "default": "local.source",
      "hidden": true,
      "description": "Backing source expression edited by the data path selector.",
    },
    "path": {
      "label": "Data path",
      "kind": "selector",
      "type": "string",
      "mode": "read",
      "sourceProperty": "source",
      "default": "",
      "description": "Relative path to read inside the source object. Supports indexes like rss.channel.item[0].title.",
    },
  },
  "outputs": {
    "out": {
      "type": "unknown", "description": "Value found at the path.",
    },
  },
  "runtime": "rhino",
  "hooks": {
    "file": "select.hooks.js",
  },
}

(function () {
	function prop(node, key) {
		return node && node.props && node.props[key] !== undefined ? node.props[key] : node && node[key];
	}

	return {
		run: function (ctx, node) {
			var props = ctx.props(node);
			var source = ctx.expr(props.source);
			return ctx.readObjectPath(source, props.path);
		},
		debug: {
			resolve: function (ctx, node) {
				var p = ctx.props(node);
				return { source: ctx.expr(p.source), path: p.path };
			},
			run: function (ctx, node, args) {
				return ctx.readObjectPath(args.source, args.path);
			}
		}
	};
}())
