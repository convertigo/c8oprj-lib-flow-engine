const _meta = {
  "sourceVersion": 2,
  "version": 1,
  "private": true,
  "icon": "mdi:puzzle-edit-outline",
  "tags": [
    "block",
    "code",
    "flowscript",
  ],
  "description": "Creates or updates one project-local Flow block implemented with FlowScript code.",
  "traits": [
    "flow.projectScoped",
  ],
  "properties": {
    "name": {
      "label": "Block name",
      "kind": "text",
      "type": "string",
      "description": "Project-local block name, for example text.initials.",
    },
    "code": {
      "label": "Code",
      "kind": "text",
      "type": "string",
      "description": "FlowScript implementation code. Use input.* for block properties and return value for the block result. An optional block name({ input }) { ... } envelope is accepted.",
    },
    "target": {
      "label": "Implementation",
      "kind": "text",
      "type": "string",
      "default": "backend",
      "enum": ["", "backend", "frontend"],
      "keepOtherValues": true,
      "description": "Implementation target: backend or frontend. Frontend code is one browser-compatible function expression.",
    },
    "revision": {
      "label": "Revision",
      "kind": "text",
      "type": "string",
      "description": "Optional revision returned by block.code.get for guarded frontend writes.",
    },
    "finalize": {
      "label": "Finalize",
      "kind": "literal",
      "type": "boolean",
      "default": false,
      "description": "Remove mock metadata after writing a complete frontend-only implementation.",
    },
    "descriptor": {
      "label": "Descriptor",
      "kind": "literal",
      "type": "object",
      "description": "Optional block descriptor object. If omitted, description/properties/outputs are used.",
    },
    "descriptorSource": {
      "label": "Descriptor source",
      "kind": "text",
      "type": "string",
      "description": "Optional descriptor source merged into the canonical block metadata.",
    },
    "description": {
      "label": "Description",
      "kind": "text",
      "type": "string",
      "description": "Short block description when descriptor is omitted.",
    },
    "icon": {
      "label": "Icon",
      "kind": "text",
      "type": "string",
      "default": "mdi:puzzle-outline",
      "description": "Icon id, for example mdi:format-letter-case.",
    },
    "properties": {
      "label": "Properties",
      "kind": "literal",
      "type": "object",
      "description": "Block property descriptors keyed by property name.",
    },
    "outputs": {
      "label": "Result schemas",
      "kind": "literal",
      "type": "object",
      "description": "Optional block output schemas keyed by output property.",
    },
    "tags": {
      "label": "Tags",
      "kind": "literal",
      "type": "array",
      "description": "Optional searchable block tags.",
    },
    "private": {
      "label": "Private",
      "kind": "literal",
      "type": "boolean",
      "default": false,
      "description": "Hide the block from referencing projects.",
    },
    "hooksSource": {
      "label": "Hooks source",
      "kind": "text",
      "type": "string",
      "description": "Optional hooks JavaScript source for displayName/analyze.",
    },
    "overwrite": {
      "label": "Overwrite",
      "kind": "literal",
      "type": "boolean",
      "default": false,
      "description": "Allow replacing an existing project-local block.",
    },
    "dry": {
      "label": "Dry run",
      "kind": "literal",
      "type": "boolean",
      "default": false,
      "description": "Validate without writing.",
    },
  },
  "runtime": "rhino",
  "hooks": {
    "file": "set.hooks.js",
  },
}

(function () {
	function prop(props, key) {
		return props && props[key] !== undefined ? props[key] : undefined;
	}

	function bool(value) {
		return value === true || String(value) === "true";
	}

	function nonEmpty(value) {
		return value !== undefined && value !== null && String(value).trim() !== "";
	}

	function localName(name) {
		var parts = String(name || "").split(".");
		return parts[parts.length - 1] || "block";
	}

	function blockEnvelopeName(code) {
		var match = String(code || "").trim().match(/^block\s+([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*)\s*\(/);
		return match ? match[1] : "";
	}

	function unwrapBlockEnvelope(code) {
		var text = String(code || "").trim();
		var header = text.match(/^block\s+[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*\s*\([^)]*\)\s*\{/);
		if (!header) {
			return text;
		}
		var open = header[0].length - 1;
		var close = text.lastIndexOf("}");
		if (open < 0 || close <= open) {
			return text;
		}
		return text.substring(open + 1, close).trim();
	}

	function descriptorFrom(name, props) {
		if (props.descriptorSource !== undefined && props.descriptorSource !== null) {
			return {
				descriptorSource: String(props.descriptorSource)
			};
		}
		if (props.descriptor !== undefined && props.descriptor !== null) {
			return {
				descriptor: props.descriptor
			};
		}
		var descriptor = {
			version: 1,
			name: String(name),
			icon: nonEmpty(props.icon) ? String(props.icon) : "mdi:puzzle-outline",
			description: nonEmpty(props.description) ? String(props.description) : "Project FlowScript block.",
			props: props.properties || props.props || {},
			implementation: {
				runtime: "flow",
				file: localName(name) + ".flow.js"
			}
		};
		if (props.outputs !== undefined && props.outputs !== null) {
			descriptor.outputs = props.outputs;
		} else {
			descriptor.outputs = {
				out: {
					type: "unknown"
				}
			};
		}
		if (props.tags !== undefined && props.tags !== null) {
			descriptor.tags = props.tags;
		}
		if (props["private"] !== undefined && props["private"] !== null && props["private"] !== "") {
			descriptor["private"] = bool(props["private"]);
		}
		if (props.hooksSource !== undefined && props.hooksSource !== null) {
			descriptor.hooks = {
				file: localName(name) + ".hooks.js"
			};
		}
		return {
			descriptor: descriptor
		};
	}

	function error(code, message, hint, details) {
		var out = {
			code: String(code || "BLOCK_CODE_ERROR"),
			message: String(message || "")
		};
		if (hint) {
			out.hint = String(hint);
		}
		if (details !== undefined && details !== null) {
			out.details = details;
		}
		return out;
	}

	function diagnostics(validation, severity) {
		return (validation && validation.diagnostics || []).filter(function (diagnostic) {
			return !severity || diagnostic.severity === severity;
		});
	}

	function dryBlockWarning(name) {
		return {
			severity: "warning",
			code: "DRY_BLOCK_NOT_REGISTERED",
			message: "Dry validation does not register block " + name + " in the project catalog.",
			hint: "Call block.code.set or flow-block-code-set normally before validating a Flow that calls this block."
		};
	}

	function projectEditableBlock(ctx, name, props) {
		try {
			var current = ctx.blockGet(name, {
				projectDir: props.projectDir,
				detail: "compact",
				includeMeta: true
			});
			return current && current.origin === "project";
		} catch (e) {
			if (String(e.code || "") === "UNKNOWN_BLOCK") {
				return false;
			}
			throw e;
		}
	}

	return {
		run: function (ctx, node) {
			var props = ctx.props(node);
			var code = prop(props, "code");
			var name = String(prop(props, "name") || blockEnvelopeName(code) || "");
			if (!name) {
				return { ok: false, error: error("MISSING_BLOCK_NAME", "block.code.set requires name.") };
			}
			if (!nonEmpty(code)) {
				return { ok: false, name: name, error: error("MISSING_BLOCK_CODE", "block.code.set requires FlowScript code.") };
			}
			code = unwrapBlockEnvelope(code);
			var request = descriptorFrom(name, props);
			request.code = String(code);
			request.projectDir = props.projectDir;
			request.target = props.target || "backend";
			request.revision = props.revision;
			request.finalize = bool(props.finalize);
			request.dry = bool(props.dry) || bool(props.dryRun);
			request.overwrite = bool(props.overwrite);
			if (props.hooksSource !== undefined && props.hooksSource !== null) {
				request.hooksSource = String(props.hooksSource);
			}
			try {
				var result = ctx.blockCodeSet(name, request);
				if (result.dry === true) {
					result.warnings = (result.warnings || []).concat([dryBlockWarning(name)]);
				}
				return result;
			} catch (e) {
				return {
					ok: false,
					name: name,
					error: error(e.code || "BLOCK_CODE_SET_FAILED", e.message || String(e),
						e.hint || "Fix diagnostics and retry block.code.set.", e.details),
					warnings: []
				};
			}
		},
		debug: {
			resolve: function (ctx, node) {
				return Object.assign({}, ctx.props(node));
			},
			run: function (ctx, node, args) {
				var props = args;
				var code = prop(props, "code");
				var name = String(prop(props, "name") || blockEnvelopeName(code) || "");
				if (!name) {
					return { ok: false, error: error("MISSING_BLOCK_NAME", "block.code.set requires name.") };
				}
				if (!nonEmpty(code)) {
					return {
						ok: false,
						name: name,
						error: error("MISSING_BLOCK_CODE", "block.code.set requires FlowScript code.")
					};
				}
				code = unwrapBlockEnvelope(code);
				var request = descriptorFrom(name, props);
				request.code = String(code);
				request.projectDir = props.projectDir;
				request.target = props.target || "backend";
				request.revision = props.revision;
				request.finalize = bool(props.finalize);
				request.dry = bool(props.dry) || bool(props.dryRun);
				request.overwrite = bool(props.overwrite);
				if (props.hooksSource !== undefined && props.hooksSource !== null) {
					request.hooksSource = String(props.hooksSource);
				}
				try {
					var result = ctx.blockCodeSet(name, request);
					if (result.dry === true) {
						result.warnings = (result.warnings || []).concat([dryBlockWarning(name)]);
					}
					return result;
				} catch (e) {
					return {
						ok: false,
						name: name,
						error: error(
							e.code || "BLOCK_CODE_SET_FAILED",
							e.message || String(e),
							e.hint || "Fix diagnostics and retry block.code.set.",
							e.details
						),
						warnings: []
					};
				}
			}
		}
	};
}())
