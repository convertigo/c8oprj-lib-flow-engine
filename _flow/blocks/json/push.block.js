const _meta = {
  "sourceVersion": 2,
  "version": 1,
  "targets": ["backend", "frontend"],
  "effects": ["state"],
  "implementations": {"backend": {"runtime": "rhino"}, "frontend": {"runtime": "browser", "file": "push.browser.js", "capabilities": ["collections"]}},
  "icon": "mdi:playlist-plus",
  "tags": [
    "json",
    "array",
    "push",
    "append",
    "add",
  ],
  "description": "Adds a value at the end of a list held by a variable.",
  "summary": "push {{value}} into {{path}}",
  "longDescription": "Use path for the target array and value for the pushed content. A value made of one expression keeps the type of its result.",
  "slots": [
    {
      "name": "nodes",
      "label": "Value",
      "inline": true,
    },
  ],
  "properties": {
    "path": {
      "label": "Array",
      "kind": "path",
      "mode": "write",
      "targetType": "array",
      "default": "result.items",
      "description": "Array (from json.array) receiving the value.",
    },
    "value": {
      "label": "Value",
      "kind": "value",
      "type": "unknown",
      "default": "${current}",
      "description": "Value to push. Write an expression such as current, a quoted text or a template literal.",
    },
  },
  "runtime": "rhino",
  "hooks": {
    "file": "push.hooks.js",
  },
  "children": [
    "nodes",
  ],
}

(function () {
	function prop(node, key) {
		return node && node.props && node.props[key] !== undefined ? node.props[key] : node && node[key];
	}

	return {
		run: function (ctx, node) {
			var props = ctx.props(node);
			var value = node.nodes && node.nodes.length ? ctx.runNodes(node.nodes) : ctx.input(props);
			return ctx.collections.append(props.path, value);
		},
		debug: {
			resolve: function (ctx, node) {
				var args = { path: ctx.props(node).path };
				if (!(node.nodes && node.nodes.length)) args.value = ctx.input(ctx.props(node));
				return args;
			},
			run: function (ctx, node, args) {
				if (node.nodes && node.nodes.length) args.value = ctx.runNodes(node.nodes);
				return ctx.collections.append(args.path, args.value);
			}
		}
	};
}())
