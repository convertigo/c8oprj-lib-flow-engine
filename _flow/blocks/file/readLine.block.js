const _meta = {
  "sourceVersion": 2,
  "version": 1,
  "icon": "mdi:file-find-outline",
  "tags": [
    "resource",
  ],
  "description": "Reads one line from a file reader handle.",
  "properties": {
    "reader": {
      "label": "Reader",
      "kind": "expression",
      "type": "handle<file.reader>",
      "default": "local.reader",
      "description": "Reader handle produced by file.withReader.",
    },
    "line": {
      "label": "Line destination",
      "kind": "path",
      "mode": "write",
      "description": "Optional variable that receives the line or null at EOF.",
    },
    "eof": {
      "label": "End-of-file destination",
      "kind": "path",
      "mode": "write",
      "description": "Optional variable that receives true when the reader reached EOF.",
    },
  },
  "runtime": "rhino",
  "hooks": {
    "file": "readLine.hooks.js",
  },
}

(function () {
	function prop(node, key) {
		return node && node.props && node.props[key] !== undefined ? node.props[key] : node && node[key];
	}

	return {
		run: function (ctx, node) {
			var props = ctx.props(node);
			var reader = ctx.handleValue(ctx.expr(props.reader || "local.reader"), "file.reader");
			var raw = reader.readLine();
			var eof = raw === null;
			var result = {
				line: eof ? null : String(raw),
				eof: eof
			};
			if (props.line) {
				ctx.write(props.line, result.line);
			}
			if (props.eof) {
				ctx.write(props.eof, result.eof);
			}
			return result;
		},
		debug: {
			resolve: function (ctx, node) {
				var props = ctx.props(node);
				var readerHandle = ctx.expr(props.reader || "local.reader"),
					reader = ctx.handleValue(readerHandle, "file.reader");
				var args = { reader: readerHandle, line: props.line, eof: props.eof };
				Object.defineProperties(args, { __reader: { value: reader }, __props: { value: props } });
				return args;
			},
			run: function (ctx, node, args) {
				var reader = args.__reader,
					props = args.__props;
				var raw = reader.readLine();
				var eof = raw === null;
				var result = {
					line: eof ? null : String(raw),
					eof: eof
				};
				if (props.line) {
					ctx.write(props.line, result.line);
				}
				if (props.eof) {
					ctx.write(props.eof, result.eof);
				}
				return result;
			}
		}
	};
}())
