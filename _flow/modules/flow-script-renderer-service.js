(function () {
	// Characters a reader cannot see, written as escapes: JSON.stringify writes a BOM, a zero-width space, a line or
	// paragraph separator, a bidirectional control or a C1 control as the character itself, so a "\uFEFF" read from
	// the source used to come back invisible. A lone surrogate is escaped by JSON.stringify already.
	var INVISIBLE_CHARACTERS = /[\u007F-\u009F\u00AD\u061C\u180E\u200B-\u200F\u2028-\u202E\u2060-\u2064\u2066-\u206F\uFEFF\uFFF9-\uFFFB]/g;

	function escapeInvisible(text) {
		return String(text).replace(INVISIBLE_CHARACTERS, function (ch) {
			return "\\u" + ("000" + ch.charCodeAt(0).toString(16).toUpperCase()).slice(-4);
		});
	}

	// JSON.stringify for a FlowScript source: the same literal, its invisible characters escaped.
	function sourceLiteral(value) {
		var text = JSON.stringify(value);
		return text === undefined ? text : escapeInvisible(text);
	}

	function flowScriptString(value, env) {
		if (value === undefined) {
			return "null";
		}
		return sourceLiteral(env.normalizeTree(value));
	}

	// Canonical source layout only. Leaf rendering stays with the value-intent
	// writer: indentation must never be inserted into a multiline template value.
	function flowScriptCompound(value, indent, leaf, quotedKeys, column) {
		var array = Array.isArray(value);
		if (!value || typeof value !== "object" || value.__flowBlock) return leaf(value);
		var keys = Object.keys(value), open = array ? "[" : "{", close = array ? "]" : "}";
		if (!keys.length) return open + close;
		function keyPrefix(key) { return array ? "" : (quotedKeys ? sourceLiteral(key) : flowScriptObjectKey(key)) + ": "; }
		var parts = keys.map(function(key) { return keyPrefix(key) + flowScriptCompound(value[key],indent,leaf,quotedKeys,-Infinity); });
		var compact = open + (array ? "" : " ") + parts.join(", ") + (array ? "" : " ") + close;
		if (compact.indexOf("\n") < 0 && (column === undefined ? indent.length : column) + compact.length <= 120) return compact;
		return open + "\n" + keys.map(function(key) {
			var prefix = indent + "  " + keyPrefix(key);
			return prefix + flowScriptCompound(value[key],indent + "  ",leaf,quotedKeys,prefix.length) + ",";
		}).join("\n") + "\n" + indent + close;
	}

	function flowScriptInlineValue(value, env, indent, column) {
		value = env.normalizeTree(value);
		if (value && typeof value === "object") {
			return flowScriptCompound(value, indent || "", sourceLiteral, true, column);
		}
		return flowScriptString(value, env);
	}

	function flowScriptObjectKey(key) {
		key = String(key || "");
		return key.match(/^[A-Za-z_$][\w$]*$/) ? key : sourceLiteral(key);
	}

	function renderFlowScriptTemplateValue(value, locals, env, indent, column) {
		value = env.normalizeTree(value);
		return flowScriptCompound(value,indent || "",function(v) {
			if (v && v.__flowBlock) {
				var node = Object.assign({block:v.__flowBlock,props:v.properties || {}},v.metadata || {});
				var parts = renderFlowScriptArguments(env.renderBlocks || {},node,{},locals,env,indent || "",false);
				return v.__flowBlock + "({ " + parts.join(", ") + " })";
			}
			return typeof v === "string" ? renderFlowScriptTemplateString(v,locals,env) : flowScriptInlineValue(v,env);
		},false,column);
	}

	// A value in the notation of template-syntax.js written as FlowScript: a literal as a quoted string, one
	// expression as the expression, a composition as a template literal.
	function renderFlowScriptTemplateString(value, locals, env) {
		var syntax = env.templateSyntax;
		var exact = syntax.exactExpression(value);
		if (exact !== null) {
			return renderFlowScriptExpression(exact, locals, env);
		}
		if (syntax.hasExpression(value)) {
			return renderFlowScriptTemplateLiteral(value, locals, env);
		}
		var text = syntax.literalText(value);
		return sourceLiteral(text === null ? value : text);
	}

	function flowScriptTopLevelMeta(name, value, lines, env) {
		value = env.normalizeTree(value || {});
		if (!value || typeof value !== "object" || Object.keys(value).length === 0) {
			return;
		}
		lines.push("const _" + name + " = " + flowScriptCompound(value, "", sourceLiteral, false, ("const _" + name + " = ").length));
		lines.push("");
	}

	// One entry of the _flow header written where it stands, or added after the last one: every other character of the
	// text stays as its author wrote it, line endings included. positions are the AST ranges of the header
	// (locations of native-property-contract.js). Answers null for a text without a _flow literal to write in.
	function flowScriptHeaderEntry(code, key, value, positions) {
		code = String(code);
		var header = positions && positions._flow, at = positions && positions["_flow." + key];
		if (!header || code.charAt(header.start) !== "{" || code.charAt(header.end - 1) !== "}") return null;
		var eol = code.indexOf("\r\n") >= 0 ? "\r\n" : "\n";
		function lineStart(offset) { return Math.max(code.lastIndexOf("\n", offset - 1), code.lastIndexOf("\r", offset - 1)) + 1; }
		function indentAt(offset) { return code.substring(lineStart(offset)).match(/^[ \t]*/)[0]; }
		function literal(indent, column) { return flowScriptCompound(value, indent, sourceLiteral, false, column).replace(/\n/g, eol); }
		if (at) return code.substring(0, at.start) + literal(indentAt(at.start), at.start - lineStart(at.start)) + code.substring(at.end);
		var name = flowScriptObjectKey(key) + ": ", last = -1;
		Object.keys(positions).forEach(function (path) { if (path.indexOf("_flow.") === 0) last = Math.max(last, positions[path].end); });
		var lines = /[\r\n]/.test(code.substring(header.start, header.end)), indent, entry;
		if (last < 0) {
			var inside = code.substring(header.start + 1, header.end - 1).replace(/\s+$/, "");
			if (!inside.trim()) {
				return code.substring(0, header.start) + "{ " + name
					+ literal(indentAt(header.start), header.start - lineStart(header.start) + 2 + name.length) + " }" + code.substring(header.end);
			}
			// a header that holds comments only keeps them: the entry comes after the last one, indented as the first
			var end = header.start + 1 + inside.length, first = end - inside.replace(/^\s+/, "").length;
			if (!lines) return code.substring(0, end) + " " + name + literal(indentAt(end), end - lineStart(end) + 1 + name.length) + code.substring(end);
			indent = lineStart(first) > header.start ? indentAt(first) : indentAt(header.start) + "  ";
			return code.substring(0, end) + eol + indent + name + literal(indent, indent.length + name.length) + code.substring(end);
		}
		// after the comma of the last entry when it has one, so that a header written with trailing commas keeps them
		var comma = /^\s*,/.exec(code.substring(last, header.end - 1)), after = comma ? last + comma[0].length : last;
		// and after the comment that ends the line of the last entry, which stays with it
		var kept = /^[ \t]*(?:\/\/[^\r\n]*|\/\*(?:[^*\r\n]|\*(?!\/))*\*\/)/.exec(code.substring(after, header.end - 1));
		var at = kept ? after + kept[0].length : after;
		// the comma the last entry lacks is written before a // comment, which would hold it
		var open = comma ? code.substring(0, at) : kept && /^[ \t]*\/\//.test(kept[0])
			? code.substring(0, last) + "," + code.substring(last, at) : code.substring(0, at) + ",";
		indent = indentAt(last);
		if (lines) {
			return open + eol + indent + name + literal(indent, indent.length + name.length) + (comma ? "," : "") + code.substring(at);
		}
		entry = name + literal(indent, open.length - lineStart(at) + 1 + name.length);
		return open + " " + entry + (comma ? "," : "") + code.substring(at);
	}

	function renderFlowScriptExpression(expr, locals, env, indent) {
		if (expr !== undefined && expr !== null && typeof expr !== "string") {
			return flowScriptInlineValue(expr, env, indent);
		}
		expr = String(expr || "").trim();
		var exact = env.templateSyntax.exactExpression(expr);
		if (exact !== null) {
			expr = exact;
		}
		var replacements = Object.create(null);
		Object.keys(locals || {}).forEach(function (name) {
			var target = locals[name] === true ? "local." + name : String(locals[name] || ("local." + name));
			replacements[target] = name;
		});
		return Object.keys(replacements).length ? env.rewriteExpressionReferences(expr, replacements) : expr;
	}

	// Line endings are escaped: the statement parser trims physical lines. Other controls and invisible characters
	// are escaped too, as in a quoted string.
	function flowScriptTemplateLiteralPart(text) {
		return escapeInvisible(String(text || "")
			.replace(/\\/g, "\\\\")
			.replace(/`/g, "\\`")
			.replace(/\$\{/g, "\\${")
			.replace(/\n/g, "\\n")
			.replace(/\r/g, "\\r")
			.replace(/\t/g, "\\t")
			.replace(/[\u0000-\u001F]/g, function (ch) {
				return "\\u" + ("000" + ch.charCodeAt(0).toString(16).toUpperCase()).slice(-4);
			}));
	}

	function renderFlowScriptTemplateLiteral(text, locals, env) {
		var parts = env.templateSyntax.parts(text);
		if (!parts) {
			return sourceLiteral(String(text));
		}
		return "`" + parts.map(function (part) {
			return part.expression !== undefined
				? "${" + renderFlowScriptExpression(part.expression, locals, env) + "}"
				: flowScriptTemplateLiteralPart(part.literal);
		}).join("") + "`";
	}

	function renderFlowScriptValue(blocks, node, key, value, locals, env, indent, column) {
		var kind = env.flowScriptPropKind(blocks, env.blockName(node), key);
		if (kind === "expression") {
			return value && typeof value === "object"
				? renderFlowScriptTemplateValue(value, locals, env, indent, column)
				: renderFlowScriptExpression(value, locals, env, indent);
		}
		if (kind === "template" || kind === "value" || kind === "binding" || kind === "configOverrides") {
			if (typeof value === "string") {
				return renderFlowScriptTemplateString(value, locals, env);
			}
			if (value && typeof value === "object") {
				return renderFlowScriptTemplateValue(value, locals, env, indent, column);
			}
		}
		// an object holds the expressions its entries are written with
		if ((kind === "object" || kind === "fields") && value && typeof value === "object") {
			return renderFlowScriptTemplateValue(value, locals, env, indent, column);
		}
		// A fixed value holding an expression (a former template) is written as one so that it reads back unchanged.
		if (kind !== "text" && kind !== "secret" && kind !== "schema" && typeof value === "string" && env.templateSyntax.hasExpression(value)) {
			return kind === "path" ? renderFlowScriptTemplateLiteral(value, locals, env) : renderFlowScriptTemplateString(value, locals, env);
		}
		return flowScriptInlineValue(value, env, indent, column);
	}

	function flowScriptArgKeys(node, slotNames) {
		var skip = {
			block: true, props: true, nodes: true, then: true, "else": true, fields: true,
			disabled: true, __fragment: true, __graphBlock: true, __flowScriptLine: true
		};
		(slotNames || []).forEach(function (slot) {
			skip[slot] = true;
		});
		return Object.keys(node || {}).filter(function (key) {
			return key.indexOf("__flow") !== 0 && !skip[key] && node[key] !== undefined && typeof node[key] !== "function";
		});
	}

	function renderFlowScriptArguments(blocks, node, args, locals, env, indent, assignedOutput) {
		var codec = env.sourceAttributeNameCodec();
		var result = [];
		["id", "comment", "disabled", "out"].forEach(function (name) {
			if (name === "out" && assignedOutput) return;
			if (node[name] !== undefined) result.push(codec.encode("engine", name) + ": " + flowScriptInlineValue(node[name], env));
		});
		var values = Object.create(null);
		Object.keys(args).forEach(function (key) {
			if (["id", "comment", "disabled", "out"].indexOf(key) === -1) values[key] = args[key];
		});
		Object.keys(node.props || {}).forEach(function (key) { values[key] = node.props[key]; });
		Object.keys(values).forEach(function (key) {
			result.push(flowScriptObjectKey(codec.encode("property", key)) + ": " + renderFlowScriptValue(blocks, node, key, values[key], locals, env, indent,indent.length + flowScriptObjectKey(codec.encode("property",key)).length + 2));
		});
		return result;
	}

	function flowScriptSlotNames(blocks, node, env) {
		var names = env.childSlotNamesForMutation(blocks, node);
		["nodes", "then", "else", "fields"].forEach(function (name) {
			if (Object.prototype.toString.call(node && node[name]) === "[object Array]" && names.indexOf(name) === -1) {
				names.push(name);
			}
		});
		return names;
	}

	function flowScriptHasTopLevelReturn(nodes, env) {
		return (nodes || []).some(function (node) {
			return env.blockName(node) === "return";
		});
	}

	function renderFlowScriptNodes(blocks, nodes, depth, lines, locals, env) {
		locals = locals || {};
		var indent = new Array(depth + 1).join("  "), skip = 0;
		(nodes || []).forEach(function (original, index) {
			if (skip) { skip--; return; }
			var node = Object.assign({}, original), type = env.blockName(node);
			if (node.__flowBlankBefore && lines.length && lines[lines.length - 1] !== "") lines.push("");
			if (node.comment !== undefined) {
				String(node.comment).split("\n").forEach(function (line) { lines.push(indent + "//" + (line ? " " + line : "")); });
				delete node.comment;
			}
			if (type === "comment") return;
			var explicit = node.id && node.id !== node.__flowImplicitId;
			var labelable = !explicit || /^[A-Za-z_$][\w$]*$/.test(node.id);
			var label = explicit && labelable ? node.id + ": " : "";
			if (labelable) delete node.id;
			var props = node.props || {}, keys = Object.keys(props);
			var plain = node.disabled === undefined && node.out === undefined && labelable;
			var count = node.__flowReturnCount, group = count ? nodes.slice(index,index + count) : [];
			if (group.slice(0,-1).some(function(n,i,all) { return all.slice(0,i).some(function(p) { return p.props && n.props && p.props.path === n.props.path; }); })) count = 0;
			if (plain && count && group.length === count && group[count-1].block === "return" && group[count-1].disabled === undefined && group[count-1].out === undefined && group[count-1].id === group[count-1].__flowImplicitId && Object.keys(group[count-1].props || {}).length === 1 && (group[count-1].props || {}).value === "${result}" && group.slice(0,-1).every(function(n,i) {
				return n.block === "set" && Object.keys(n.props || {}).length === 2 && /^result\.[A-Za-z_$][\w$]*$/.test(n.props.path) && n.disabled === undefined && n.out === undefined && (!i || n.comment === undefined && !n.__flowBlankBefore) && (!i || n.id === n.__flowImplicitId);
			})) {
				var fields = Object.create(null); group.slice(0,-1).forEach(function(n) { Object.defineProperty(fields,n.props.path.substring(7),{value:n.props.value,enumerable:true,configurable:true}); });
				lines.push(indent + label + "return " + renderFlowScriptTemplateValue(fields,locals,env,indent,(indent + label + "return ").length));
				skip = count - 1; return;
			}
			if (plain && type === "set" && keys.length === 2 && keys.indexOf("path") >= 0 && keys.indexOf("value") >= 0 && /^(local|result|parent)(\.[A-Za-z_$][\w$]*)+$/.test(props.path)) {
				lines.push(indent + label + props.path + " = " + renderFlowScriptValue(blocks, node, "value", props.value, locals, env, indent,(indent + label + props.path + " = ").length));
				return;
			}
			if (plain && type === "if" && keys.length === 1 && keys[0] === "condition" && Array.isArray(node.then)) {
				lines.push(indent + label + "if (" + renderFlowScriptValue(blocks, node, "condition", props.condition, locals, env, indent) + ") {");
				renderFlowScriptNodes(blocks, node.then, depth + 1, lines, Object.assign({}, locals), env);
				if (Array.isArray(node.else)) {
					lines.push(indent + "} else {");
					renderFlowScriptNodes(blocks, node.else, depth + 1, lines, Object.assign({}, locals), env);
				}
				lines.push(indent + "}");
				return;
			}
			if (plain && type === "return" && (!keys.length || keys.length===1 && keys[0]==="value")) { lines.push(indent + label + "return" + (keys.length ? " " + renderFlowScriptValue(blocks,node,"value",props.value,locals,env,indent,(indent + label + "return ").length) : "")); return; }
			var assignedOutput = typeof node.out === "string" && /^(local|result|parent)(\.[A-Za-z_$][\w$]*)+$/.test(node.out) ? node.out : "";
			var callPrefix = label + (assignedOutput ? assignedOutput + " = " : "");
			var slotNames = flowScriptSlotNames(blocks, node, env);
			var slots = slotNames.filter(function (slot) { return Array.isArray(node[slot]); });
			var args = Object.create(null);
			flowScriptArgKeys(node, slotNames).forEach(function (key) { args[key] = node[key]; });
			var parts = renderFlowScriptArguments(blocks, node, args, locals, env, indent + "  ", assignedOutput);
			var naturalThrow = plain && type === "throw" && !slots.length;
			var open = naturalThrow ? "throw {" : type + "({";
			var close = naturalThrow ? "}" : "})";
			var inline = indent + callPrefix + open + (parts.length ? " " + parts.join(", ") + " " : "") + close;
			if (!slots.length && inline.indexOf("\n") < 0 && inline.length <= 120) { lines.push(inline); return; }
			lines.push(indent + callPrefix + open);
			parts.forEach(function (part) { lines.push(indent + "  " + part + ","); });
			slots.forEach(function (slot) {
				var params = env.childSlotParams ? env.childSlotParams(blocks, node, slot) : [];
				lines.push(indent + "  " + flowScriptObjectKey(env.sourceAttributeNameCodec().encode("engine", slot)) + ": function ("
					+ (params.length ? "{" + params.join(", ") + "}" : "") + ") {");
				renderFlowScriptNodes(blocks, node[slot], depth + 2, lines, Object.assign({}, locals), env);
				lines.push(indent + "  },");
			});
			lines.push(indent + close);
		});
	}

	function helperParamLocals(helper) {
		var locals = {};
		(helper.params || Object.keys(helper.props || {})).forEach(function (param) {
			locals[param] = "input." + param;
		});
		return locals;
	}

	function renderFlowScriptHelpers(blocks, helpers, lines, env) {
		(helpers || []).forEach(function (helper) {
			var params = helper.params || Object.keys(helper.props || {});
			lines.push("function " + env.safeIdentifier(helper.name || "helper") + "(" + params.join(", ") + ") {");
			renderFlowScriptNodes(blocks, helper.nodes || [], 1, lines, helperParamLocals(helper), env);
			lines.push("}");
			lines.push("");
		});
	}

	function renderFlowScript(blocks, name, flowSource, request, env) {
		request = request || {};
		env = Object.assign({},env,{renderBlocks:blocks});
		var definition = env.parseSource(flowSource);
		if (definition.flow && definition.flow.sourceVersion === 3) {
			// A v3 definition is written in v3, and only when reading the text back gives the same definition.
			var v3 = env.renderFlowScriptV3(blocks, name, definition, request);
			if (!v3.ok) {
				var refusal = new Error("This change cannot be written in the source of this Flow: read back, it gives other steps. Nothing was written.");
				refusal.code = "FLOWSCRIPT_V3_RENDER_CHANGED_PROGRAM";
				refusal.hint = "Edit the text of the Flow: the Code tab of the Studio, code-patch or code-set. Technical reason: " + v3.reason;
				refusal.details = { reason: v3.reason };
				if (v3.hint) refusal.details.hint = v3.hint;
				throw refusal;
			}
			return v3.code;
		}
		var renderBlocks = env.blocksWithFlowHelpers ? env.blocksWithFlowHelpers(blocks, definition) : blocks;
		var lines = [];
		if (request.includeHeader === true) {
			// Informational comment only: nothing parses it, and sources written with
			// an earlier wording keep parsing (comments are ignored).
			lines.push("// c8o: Flow source (FlowScript, sourceVersion 2). Calls are Flow blocks; plain keys are business properties, $$ keys are engine attributes and slots.");
			lines.push("// c8o: Edit in the Studio or with the Flow MCP code tools; patch with the returned revision.");
		}
		if (request.includeContext === true) {
			var analysis = env.analyzeFlowDefinition(blocks, definition, request);
			var paths = [];
			(analysis.paths || []).slice(0, 30).forEach(function (path) {
				paths.push(typeof path === "string" ? path : path.path);
			});
			if (paths.length) {
				lines.push("// c8o: Known paths: " + paths.join(", "));
			}
		}
		if (lines.length) {
			lines.push("");
		}
		flowScriptTopLevelMeta("flow", definition.flow, lines, env);
		renderFlowScriptHelpers(renderBlocks, definition.helpers || [], lines, env);
		lines.push("function " + env.safeIdentifier(name || "Flow") + "({ input, config, result }) {");
		renderFlowScriptNodes(renderBlocks, definition.nodes || [], 1, lines, {}, env);
		if (request.includeImplicitReturn === true && !flowScriptHasTopLevelReturn(definition.nodes || [], env)) {
			lines.push("  return result");
		}
		lines.push("}");
		lines.push("");
		return layoutFlowScriptLines(lines).join("\n");
	}

	// Break only at existing operator whitespace. Literals and comments are indivisible and never reflowed.
	function layoutFlowScriptLines(lines) {
		var output = [];
		lines.join("\n").split("\n").forEach(function(line) {
			if (line.length <= 120 || /^\s*\/\//.test(line)) { output.push(line); return; }
			var continuation = line.match(/^\s*/)[0] + "  ", quote = "", candidates = [];
			for (var i=0;i<line.length;i++) {
				var ch=line.charAt(i);
				if (quote) { if (ch === "\\") i++; else if (ch === quote) quote=""; continue; }
				if (ch === '"' || ch === "'" || ch === "`") { quote=ch;continue; }
				if (ch === "/" && line.charAt(i+1) === "/") break;
				if (ch === " " && line.charAt(i+1) !== " " && /\s(?:&&|\|\||===?|!==?|<=?|>=?|[+*\/%?:=-])$/.test(line.substring(0,i))) candidates.push(i);
			}
			var offset=0,prefix="";
			while (prefix.length+line.length-offset>120) {
				var eligible=candidates.filter(function(pos){return pos>offset && prefix.length+pos-offset<=120;});
				if (!eligible.length) break;
				var cut=eligible[eligible.length-1];output.push(prefix+line.substring(offset,cut));offset=cut+1;prefix=continuation;
			}
			output.push(prefix+line.substring(offset));
		});
		return output;
	}

	function normalizeFlowScriptCode(code, env) {
		return String(code || "");
	}

	function stripFlowScriptMirrorHeader(code) {
		var lines = String(code || "").replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n");
		if (!lines.length || lines[0].indexOf("// c8o-flow: generated FlowScript mirror") !== 0) {
			return String(code || "");
		}
		while (lines.length && String(lines[0]).indexOf("// c8o-flow:") === 0) {
			lines.shift();
		}
		if (lines.length && String(lines[0]).trim() === "") {
			lines.shift();
		}
		return lines.join("\n");
	}

	function flowScriptMirrorCode(blocks, name, source, args, env) {
		args = args || {};
		var code = args.code !== undefined && args.code !== null
			? String(args.code)
			: renderFlowScript(blocks, name, source, { includeHeader: false }, env);
		return normalizeFlowScriptCode(stripFlowScriptMirrorHeader(code), env);
	}

	function writeFlowCodeMirrorFile(blocks, name, source, file, args, env) {
		args = args || {};
		if (args.flowCodeMirror === false || args.mirrorCode === false || args.saveCode === false) {
			return null;
		}
		file.getParentFile().mkdirs();
		var code = flowScriptMirrorCode(blocks, name, source, args, env);
		env.FileUtils.writeStringToFile(file, code, "UTF-8");
		return {
			file: String(file.getAbsolutePath()),
			code: code,
			revision: env.sha256Hex(code)
		};
	}

	function writeProjectFlowCodeMirror(blocks, name, source, args, env) {
		args = args || {};
		if (args.flowCodeMirror === false || args.mirrorCode === false || args.saveCode === false) {
			return null;
		}
		return writeFlowCodeMirrorFile(blocks, name, source, env.projectFlowCodeFile(name), args, env);
	}

	function writeProjectFlowCodeCanonical(blocks, name, source, args, env) {
		args = args || {};
		var file = env.projectFlowCodeFile(name);
		file.getParentFile().mkdirs();
		var code = flowScriptMirrorCode(blocks, name, source, args, env);
		env.FileUtils.writeStringToFile(file, code, "UTF-8");
		return {
			file: String(file.getAbsolutePath()),
			code: code,
			revision: env.sha256Hex(code)
		};
	}

	function writeFlowCodeMirrorRequest(request, blocks, env) {
		request = request || {};
		var source = env.sourceForWriteRequest(request, request.source || request.flowSource);
		source = env.sourceFromDefinition(env.parseSource(source));
		var name = String(request.name || request.flowName || "Flow");
		var sourceFile = request.sourceFile ? new env.File(String(request.sourceFile)) : null;
		var codeFile = request.codeFile ? new env.File(String(request.codeFile))
			: (sourceFile ? env.flowCodeFileFromYamlFile(sourceFile, name) : env.projectFlowCodeFile(name));
		var mirror = writeFlowCodeMirrorFile(blocks, name, source, codeFile, request, env);
		return {
			ok: true,
			name: name,
			sourceFile: sourceFile ? String(sourceFile.getAbsolutePath()) : "",
			codeFile: mirror ? mirror.file : "",
			codeRevision: mirror ? mirror.revision : ""
		};
	}

	function flowScriptCodeFromMirror(blocks, name, source, request, env) {
		request = request || {};
		var file = env.projectFlowCodeFile(name);
		if (request.useMirror !== false && file.isFile()) {
			var code = String(env.FileUtils.readFileToString(file, "UTF-8"));
			try {
				var validation = env.flowScriptValidateRequest(blocks, Object.assign({}, request, {
					name: name,
					code: code
				}));
				if (validation.ok && env.sha256Hex(validation.source) === env.sha256Hex(env.sourceFromDefinition(env.parseSource(source)))) {
					return {
						code: code,
						file: String(file.getAbsolutePath()),
						fromMirror: true,
						stale: false
					};
				}
			} catch (e) {
				// A broken mirror must not hide the canonical Flow YAML.
			}
			return {
				code: renderFlowScript(blocks, name, source, request, env),
				file: String(file.getAbsolutePath()),
				fromMirror: false,
				stale: true
			};
		}
		return {
			code: renderFlowScript(blocks, name, source, request, env),
			file: file.isFile() ? String(file.getAbsolutePath()) : "",
			fromMirror: false,
			stale: false
		};
	}

	return {
		flowScriptString: flowScriptString,
		flowScriptObjectKey: flowScriptObjectKey,
		flowScriptCompound: flowScriptCompound,
		sourceLiteral: sourceLiteral,
		flowScriptTopLevelMeta: flowScriptTopLevelMeta,
		flowScriptHeaderEntry: flowScriptHeaderEntry,
		renderFlowScriptTemplateValue: renderFlowScriptTemplateValue,
		layoutFlowScriptLines: layoutFlowScriptLines,
		flowScriptInlineValue: flowScriptInlineValue,
		renderFlowScriptExpression: renderFlowScriptExpression,
		flowScriptTemplateLiteralPart: flowScriptTemplateLiteralPart,
		renderFlowScriptTemplateLiteral: renderFlowScriptTemplateLiteral,
		renderFlowScriptValue: renderFlowScriptValue,
		flowScriptArgKeys: flowScriptArgKeys,
		flowScriptSlotNames: flowScriptSlotNames,
		flowScriptHasTopLevelReturn: flowScriptHasTopLevelReturn,
		renderFlowScriptNodes: renderFlowScriptNodes,
		renderFlowScript: renderFlowScript,
		normalizeFlowScriptCode: normalizeFlowScriptCode,
		stripFlowScriptMirrorHeader: stripFlowScriptMirrorHeader,
		flowScriptMirrorCode: flowScriptMirrorCode,
		writeProjectFlowCodeMirror: writeProjectFlowCodeMirror,
		writeProjectFlowCodeCanonical: writeProjectFlowCodeCanonical,
		writeFlowCodeMirrorFile: writeFlowCodeMirrorFile,
		writeFlowCodeMirrorRequest: writeFlowCodeMirrorRequest,
		flowScriptCodeFromMirror: flowScriptCodeFromMirror
	};
}())
