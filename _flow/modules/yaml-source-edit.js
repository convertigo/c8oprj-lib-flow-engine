// Minimal edits of a YAML source (engine.yaml): a configuration mutation changes the lines of what it changes and keeps
// the other lines as they are (comments, blank lines, quoting, block scalars, flow collections, order), where a
// rewrite of the whole definition by Jackson moved every line and broke the line-numbered patches of an agent.
//
// The old text is read as nested block mappings (key: value lines, the value inline, a block scalar, a flow collection,
// a block sequence, or a deeper mapping), only as far as the edit needs: a key removed loses its lines, a key whose value
// changed is rendered again (by Jackson, at its indentation) unless both values are mappings written as blocks, which
// are then edited key by key, and a new key is added after the last key of its mapping. The text edited is parsed again
// and must give the new definition exactly (keys in order); otherwise, or for a text this reader does not follow (tabs,
// CR, documents, keys it does not read), the caller writes the whole definition as before (minimalEdit returns null).
//
// A JSON text (a data model is often one) is edited in the same way by the places of its values (jsonEdit).
//
// minimalEdit(oldSource, newDefinition, env) -> new text or null
//   env: parseYamlSource(text, fallback), toYamlSource(value), normalizeTree(value)
(function () {
	var KEY = /^([A-Za-z0-9_$][A-Za-z0-9_$.\-\/]*|"(?:[^"\\]|\\.)*"|'(?:[^']|'')*'):(?=\s|$)(.*)$/;

	function Unsupported() {}

	function unsupported() {
		throw new Unsupported();
	}

	function indentOf(line) {
		var match = /^ */.exec(line);
		return match[0].length;
	}

	function blankOrComment(line) {
		return /^\s*(?:#.*)?$/.test(line);
	}

	function emptyValue(rest) {
		var text = String(rest || "").trim();
		return text === "" || text.charAt(0) === "#";
	}

	function unquote(key) {
		if (key.charAt(0) === "\"") {
			return JSON.parse(key);
		}
		if (key.charAt(0) === "'") {
			return key.substring(1, key.length - 1).replace(/''/g, "'");
		}
		return key;
	}

	function isMapping(value) {
		return !!value && typeof value === "object" && Object.prototype.toString.call(value) === "[object Object]";
	}

	function same(left, right) {
		return JSON.stringify(left) === JSON.stringify(right);
	}

	// The block mapping of the lines [from, to) at an indentation: its keys, each with the lines of its value.
	function scanMapping(lines, from, to, indent) {
		var entries = [];
		var keys = {};
		var i = from;
		while (i < to) {
			var line = lines[i];
			if (blankOrComment(line)) {
				i++;
				continue;
			}
			if (indentOf(line) !== indent) {
				unsupported();
			}
			var match = KEY.exec(line.substring(indent));
			if (!match) {
				unsupported();
			}
			var key = unquote(match[1]);
			if (Object.prototype.hasOwnProperty.call(keys, key)) {
				unsupported();
			}
			keys[key] = true;
			var rest = match[2];
			var empty = emptyValue(rest);
			if (!empty && /^\s*[&*!]/.test(rest)) {
				// anchors, aliases and tags: another node may depend on this one
				unsupported();
			}
			var last = i;
			for (var j = i + 1; j < to; j++) {
				var next = lines[j];
				if (next.trim() === "") {
					continue;
				}
				var nextIndent = indentOf(next);
				if (nextIndent > indent || empty && nextIndent === indent && /^-(?:\s|$)/.test(next.substring(indent))) {
					last = j;
					continue;
				}
				if (blankOrComment(next)) {
					continue;
				}
				break;
			}
			var entry = { key: key, start: i, end: last + 1, indent: indent, child: null };
			if (empty && last > i) {
				var first = i + 1;
				while (first < entry.end && blankOrComment(lines[first])) {
					first++;
				}
				var childIndent = first < entry.end ? indentOf(lines[first]) : -1;
				if (childIndent > indent && !/^-(?:\s|$)/.test(lines[first].substring(childIndent))) {
					entry.child = scanMapping(lines, i + 1, entry.end, childIndent);
				}
			}
			entries.push(entry);
			i = entry.end;
		}
		return { indent: indent, entries: entries };
	}

	function render(key, value, indent, env) {
		var pair = {};
		pair[key] = value;
		var text = String(env.toYamlSource(pair)).replace(/\n+$/, "");
		var prefix = new Array(indent + 1).join(" ");
		return text.split("\n").map(function (line) {
			return line === "" ? line : prefix + line;
		});
	}

	// The one key that takes another name where it stands, or null.
	function renamedKey(oldKeys, newKeys) {
		var changed = oldKeys.length !== newKeys.length ? [] : oldKeys.filter(function (key, index) { return newKeys[index] !== key; });
		if (changed.length !== 1) {
			return null;
		}
		var to = newKeys[oldKeys.indexOf(changed[0])];
		return oldKeys.indexOf(to) < 0 && newKeys.indexOf(changed[0]) < 0 ? { from: changed[0], to: to } : null;
	}

	// The edits turning the mapping of the old value into the new one.
	function editMapping(mapping, oldValue, newValue, edits, env, lines) {
		var textKeys = mapping.entries.map(function (entry) { return entry.key; });
		var oldKeys = Object.keys(oldValue);
		if (oldKeys.length !== textKeys.length || oldKeys.some(function (key, index) { return textKeys[index] !== key; })) {
			unsupported();
		}
		if (!mapping.entries.length) {
			unsupported();
		}
		var renamed = renamedKey(oldKeys, Object.keys(newValue));
		mapping.entries.forEach(function (entry) {
			var key = entry.key;
			if (renamed && key === renamed.from) {
				var value = oldValue[key], next = newValue[renamed.to];
				if (!same(value, next) && !(entry.child && isMapping(value) && isMapping(next) && Object.keys(next).length > 0)) {
					edits.push({ start: entry.start, end: entry.end, lines: render(renamed.to, next, entry.indent, env) });
					return;
				}
				var line = lines[entry.start], written = KEY.exec(line.substring(entry.indent))[1];
				edits.push({ start: entry.start, end: entry.start + 1, lines: [line.substring(0, entry.indent)
					+ (KEY.test(renamed.to + ":") ? renamed.to : JSON.stringify(renamed.to)) + line.substring(entry.indent + written.length)] });
				if (!same(value, next)) {
					editMapping(entry.child, value, next, edits, env, lines);
				}
				return;
			}
			if (!Object.prototype.hasOwnProperty.call(newValue, key) || newValue[key] === undefined) {
				edits.push({ start: entry.start, end: entry.end, lines: [] });
			} else if (same(oldValue[key], newValue[key])) {
				return;
			} else if (entry.child && isMapping(oldValue[key]) && isMapping(newValue[key]) && Object.keys(newValue[key]).length > 0) {
				editMapping(entry.child, oldValue[key], newValue[key], edits, env, lines);
			} else {
				edits.push({ start: entry.start, end: entry.end, lines: render(key, newValue[key], entry.indent, env) });
			}
		});
		var added = [];
		Object.keys(newValue).forEach(function (key) {
			if (!Object.prototype.hasOwnProperty.call(oldValue, key) && newValue[key] !== undefined && !(renamed && key === renamed.to)) {
				added = added.concat(render(key, newValue[key], mapping.indent, env));
			}
		});
		if (added.length) {
			var end = mapping.entries[mapping.entries.length - 1].end;
			edits.push({ start: end, end: end, lines: added });
		}
	}

	// The places of a JSON text: each value with its start and end, the entries of an object with their keys, the items of
	// a list. The text is a valid JSON (JSON.parse read it).
	function scanJson(text) {
		var at = 0;
		function space() { while (/\s/.test(text.charAt(at))) at++; }
		function string() {
			var start = at++;
			while (text.charAt(at) !== "\"") at += text.charAt(at) === "\\" ? 2 : 1;
			at++;
			return JSON.parse(text.substring(start, at));
		}
		function value() {
			space();
			var node = { start: at }, first = text.charAt(at);
			if (first === "{" || first === "[") {
				node.entries = [];
				at++;
				space();
				while (!/[\]}]/.test(text.charAt(at))) {
					var entry = { start: at };
					if (first === "{") {
						entry.key = string();
						entry.keyEnd = at;
						space();
						at++;
					}
					entry.value = value();
					node.entries.push(entry);
					space();
					if (text.charAt(at) === ",") { at++; space(); }
				}
				at++;
			} else if (first === "\"") string();
			else while (/[^\s,\]}]/.test(text.charAt(at))) at++;
			node.end = at;
			return node;
		}
		return value();
	}

	// The text of a value of a JSON source as the new value gives it: what did not change keeps its text.
	function jsonText(text, node, oldValue, newValue) {
		if (same(oldValue, newValue)) {
			return text.substring(node.start, node.end);
		}
		var list = Array.isArray(oldValue) && Array.isArray(newValue);
		if (!list && !(isMapping(oldValue) && isMapping(newValue)) || !node.entries.length || !Object.keys(newValue).length) {
			return JSON.stringify(newValue);
		}
		var oldKeys = Object.keys(oldValue), renamed = list ? null : renamedKey(oldKeys, Object.keys(newValue));
		var first = node.entries[0], last = node.entries[node.entries.length - 1];
		var before = /(?:^|\n)([ \t]*)$/.exec(text.substring(0, first.start)), oneLine = text.substring(last.value.start, last.value.end).indexOf("\n") < 0;
		var separator = before ? ",\n" + before[1] : ", ";
		// items removed from a list: those after them keep their text
		var skipped = 0, same0 = 0;
		if (list && newValue.length < oldValue.length) {
			skipped = oldValue.length - newValue.length;
			while (same0 < newValue.length && same(oldValue[same0], newValue[same0])) same0++;
		}
		var out = "", previous = -1;
		Object.keys(newValue).forEach(function (key, position) {
			var from = renamed && key === renamed.to ? renamed.from : key;
			var index = list ? (position < same0 ? position : position + skipped) : oldKeys.indexOf(from), entry = node.entries[index];
			if (position) {
				out += entry && index === previous + 1 && previous >= 0 ? text.substring(node.entries[previous].value.end, entry.start) : separator;
			}
			if (!entry) {
				out += (list ? "" : JSON.stringify(key) + ": ") + (oneLine || !before ? JSON.stringify(newValue[key])
					: JSON.stringify(newValue[key], null, 2).split("\n").join("\n" + before[1]));
			} else {
				out += (list ? "" : (from === key ? text.substring(entry.start, entry.keyEnd) : JSON.stringify(key)) + text.substring(entry.keyEnd, entry.value.start))
					+ jsonText(text, entry.value, oldValue[list ? index : from], newValue[key]);
			}
			previous = entry ? index : -1;
		});
		return text.substring(node.start, first.start) + out + text.substring(last.value.end, node.end);
	}

	function jsonEdit(text, target) {
		try {
			var root = scanJson(text), edited = text.substring(0, root.start) + jsonText(text, root, JSON.parse(text), target) + text.substring(root.end);
			return JSON.stringify(JSON.parse(edited)) === JSON.stringify(target) ? edited : null;
		} catch (_notJson) {
			return null;
		}
	}

	function minimalEdit(oldSource, newDefinition, env) {
		var text = String(oldSource === undefined || oldSource === null ? "" : oldSource);
		if (/^\s*\{/.test(text)) {
			return jsonEdit(text, env.normalizeTree(newDefinition));
		}
		if (!text.trim() || /[\r\t]/.test(text) || /^(?:---|\.\.\.|%)/m.test(text)) {
			return null;
		}
		try {
			var oldDefinition = env.normalizeTree(env.parseYamlSource(text, "{}"));
			var target = env.normalizeTree(newDefinition);
			if (!isMapping(oldDefinition) || !isMapping(target)) {
				return null;
			}
			if (same(oldDefinition, target)) {
				return text;
			}
			var finalNewline = text.charAt(text.length - 1) === "\n";
			var lines = text.split("\n");
			if (finalNewline) {
				lines.pop();
			}
			var root = scanMapping(lines, 0, lines.length, 0);
			var edits = [];
			editMapping(root, oldDefinition, target, edits, env, lines);
			edits.sort(function (left, right) { return right.start - left.start || right.end - left.end; });
			edits.forEach(function (edit) {
				Array.prototype.splice.apply(lines, [edit.start, edit.end - edit.start].concat(edit.lines));
			});
			var edited = lines.join("\n") + (finalNewline || !lines.length ? "\n" : "");
			// the edited text must say exactly what the new definition says, keys in order
			return same(env.normalizeTree(env.parseYamlSource(edited, "{}")), target) ? edited : null;
		} catch (e) {
			if (e instanceof Unsupported) {
				return null;
			}
			// a text the parser refuses, or a value the renderer cannot write: the caller rewrites it all
			return null;
		}
	}

	// A diagnostic must never quote surrounding configuration. Offer only unique
	// scalar substrings, and prove by reparsing that exactly the named values changed.
	// Ambiguous, escaped or aliased spellings fall back to the path-only diagnostic.
	function scalarValueEdits(source, replacements, env) {
		var text = String(source), edits = [], target;
		try {
			target = env.normalizeTree(env.parseYamlSource(text, "{}"));
			replacements.forEach(function (replacement) {
				var parts = replacement.path.split("."), property = parts.pop(), owner = target;
				if (parts.concat(property).some(function (part) { return ["__proto__", "prototype", "constructor"].indexOf(part) >= 0; })) unsupported();
				parts.forEach(function (part) {
					if (!owner || !Object.prototype.hasOwnProperty.call(owner, part)) unsupported();
					owner = owner[part];
				});
				if (!owner || !Object.prototype.hasOwnProperty.call(owner, property) || owner[property] !== replacement.previous) unsupported();
				var before = replacement.previous, after = replacement.value, at = text.indexOf(before);
				if (typeof before !== "string" || !before || typeof after !== "string" || at < 0 || at !== text.lastIndexOf(before)) unsupported();
				owner[property] = after;
				edits.push({start:at,end:at + before.length,oldText:before,newText:after});
			});
			var changed = text, boundary = text.length;
			edits.sort(function (a, b) { return b.start - a.start; }).forEach(function (edit) {
				if (edit.end > boundary || text.substring(edit.start, edit.end) !== edit.oldText) unsupported();
				changed = changed.substring(0, edit.start) + edit.newText + changed.substring(edit.end);
				boundary = edit.start;
			});
			if (!same(env.normalizeTree(env.parseYamlSource(changed, "{}")), target)) return [];
			return edits.map(function (edit) {
				return {line:text.substring(0,edit.start).split("\n").length,oldText:edit.oldText,newText:edit.newText};
			});
		} catch (_notExact) { return []; }
	}

	return {
		minimalEdit: minimalEdit,
		scalarValueEdits: scalarValueEdits
	};
}())
