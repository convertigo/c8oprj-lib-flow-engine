const _meta = {
  "sourceVersion": 2,
  "version": 1,
  "icon": "mdi:file-eye-outline",
  "tags": [
    "resource",
  ],
  "description": "Opens a file reader handle, runs child nodes, then closes it.",
  "slots": [
    {
      "name": "nodes",
      "label": "Flow",
      "inline": true,
    },
  ],
  "uses": ["file-access"],
  "properties": {
    "unrestrictedPath": {"label": "Any project path", "kind":"value","type":"boolean","default":false,"description":"Use a path outside _private/flow-data with explicit author permission."},
    "path": {
      "label": "File path",
      "kind": "template",
      "type": "string",
      "required": true,
      "description": "File path under _private/flow-data. Relative paths resolve from the current project directory.",
    },
    "charset": {
      "label": "Charset",
      "category": "Expert",
      "kind": "text",
      "type": "string",
      "default": "UTF-8",
      "description": "Reader charset.",
      "suggestions": ["UTF-8", "ISO-8859-1", "windows-1252", "US-ASCII", "UTF-16"],
    },
    "as": {
      "label": "Reader handle",
      "kind": "path",
      "mode": "write",
      "default": "local.reader",
      "type": "handle<file.reader>",
      "description": "Variable that receives the reader handle while child nodes run.",
    },
  },
  "runtime": "rhino",
  "hooks": {
    "file": "withReader.hooks.js",
  },
  "children": [
    "nodes",
  ],
}

(function () {
	var File = Packages.java.io.File;
	var FileInputStream = Packages.java.io.FileInputStream;
	var InputStreamReader = Packages.java.io.InputStreamReader;
	var BufferedReader = Packages.java.io.BufferedReader;

	function prop(node, key) {
		return node && node.props && node.props[key] !== undefined ? node.props[key] : node && node[key];
	}

	function resolveFile(ctx, value, unrestricted) {
		var path = String(ctx.template(value || ""));
		if (!path) {
			ctx.raise("MISSING_FILE_PATH", "file.withReader requires path.");
		}
		var file = ctx.lib("file-access").resolve(ctx, path, unrestricted === true);
		if (!file.isFile()) {
			ctx.raise("FILE_NOT_FOUND", "File not found: " + String(file.getAbsolutePath()));
		}
		return file;
	}

	return {
		run: function (ctx, node) {
			var props = ctx.props(node);
			var file = resolveFile(ctx, props.path, props.unrestrictedPath);
			var reader = new BufferedReader(new InputStreamReader(
				new FileInputStream(file),
				String(props.charset || "UTF-8")
			));
			var handle = ctx.createHandle("file.reader", reader, {
				label: String(file.getAbsolutePath()),
				close: function (value) {
					value.close();
				}
			});
			ctx.write(props.as || "local.reader", handle);
			try {
				ctx.runNodes(node.nodes || []);
			} finally {
				ctx.closeHandle(handle);
			}
			return ctx.handleSummary(handle);
		},
		debug: {
			resolve: function (ctx, node) {
				var props = ctx.props(node);
				var file = resolveFile(ctx, props.path, props.unrestrictedPath);
				var capturedArguments = {
					path: String(file.getAbsolutePath()),
					charset: String(props.charset || "UTF-8"),
					as: props.as || "local.reader"
				};
				Object.defineProperty(capturedArguments, "__state", { value: { props: props, file: file } });
				return capturedArguments;
			},
			run: function (ctx, node, args) {
				var capturedState = args.__state;
				var props = capturedState.props;
				var file = resolveFile(ctx, props.path, props.unrestrictedPath);
				var reader = new BufferedReader(
					new InputStreamReader(new FileInputStream(file), String(props.charset || "UTF-8"))
				);
				var handle = ctx.createHandle("file.reader", reader, {
					label: String(file.getAbsolutePath()),
					close: function (value) {
						value.close();
					}
				});
				ctx.write(props.as || "local.reader", handle);
				try {
					ctx.runNodes(node.nodes || []);
				} finally {
					ctx.closeHandle(handle);
				}
				return ctx.handleSummary(handle);
			}
		}
	};
}())
