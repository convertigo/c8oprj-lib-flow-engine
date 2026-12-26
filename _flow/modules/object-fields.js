// The fields of an object as its author writes them: { limit: 200, orderBy: "id", search: input.text } gives each name with
// the text of its value. The property editor shows and writes them one by one; a text it could not write back as it reads
// (a comment, a spread, a computed name, a name with spaces around it) is not split. JSON whose texts hold ${expression}, the stored form, is read too.
(function (templates) {
	var NAME = /^[A-Za-z_$][\w$]*$/, WIDTH = 60;

	function compiles(text) {
		try { return !!new Function("return (" + text + "\n);"); } catch (error) { return false; }
	}

	// The index after the text, the template or the bracketed part that starts at index; -1 when it has no end
	function skip(text, index) {
		var open = text.charAt(index);
		if (open === "\"" || open === "'" || open === "`") {
			for (var i = index + 1; i < text.length; i++) {
				var c = text.charAt(i);
				if (c === "\\") i++;
				else if (c === open) return i + 1;
				else if (open === "`" && c === "$" && text.charAt(i + 1) === "{") {
					i = skip(text, i + 1) - 1;
					if (i < 0) return -1;
				}
			}
			return -1;
		}
		var close = { "{": "}", "[": "]", "(": ")" }[open];
		for (var j = index + 1; j < text.length;) {
			var d = text.charAt(j);
			if (d === close) return j + 1;
			if (/["'`{[(]/.test(d)) j = skip(text, j);
			else j++;
			if (j < 0) return -1;
		}
		return -1;
	}

	// The parts of a text between the commas of its first level; null for a comment, or a part without an end
	function parts(text) {
		var out = [], start = 0;
		for (var i = 0; i < text.length;) {
			var c = text.charAt(i);
			if (c === "/" && /[/*]/.test(text.charAt(i + 1))) return null;
			if (/["'`{[(]/.test(c)) {
				var end = skip(text, i);
				if (end < 0 || commented(text.slice(i, end))) return null;
				i = end;
				continue;
			}
			if (c === ",") { out.push(text.slice(start, i)); start = i + 1; }
			i++;
		}
		if (text.slice(start).trim()) out.push(text.slice(start));
		return out;
	}

	function commented(text) {
		if (/^["'`]/.test(text)) return false;
		return parts(text.slice(1, -1)) === null;
	}

	// A value on several lines loses the indentation of the object, which write gives back
	function shifted(text, from, to) {
		return text.replace(new RegExp("\\n" + from + "(?=[^`]*$)", "g"), "\n" + to);
	}

	function property(text) {
		text = shifted(text.trim(), "  ", "");
		var quoted = /^["']/.test(text) ? skip(text, 0) : 0;
		if (quoted) {
			var rest = /^\s*:\s*([\s\S]+)$/.exec(text.slice(quoted));
			var name;
			try { name = new Function("return " + text.slice(0, quoted))(); } catch (error) { return null; }
			return rest && { name: name, text: rest[1] };
		}
		var match = /^([A-Za-z_$][\w$]*|\d+)\s*(?::\s*([\s\S]+))?$/.exec(text);
		return match && { name: match[1], text: match[2] || match[1] };
	}

	// JSON that JavaScript writes back as it read it: not two keys of a name, 1.0 or a number of twenty digits
	function exact(text, value) {
		return JSON.stringify(value) === text.replace(/"(?:\\.|[^"\\])*"|\s+/g, function (token) { return token.charAt(0) === "\"" ? token : ""; });
	}

	function named(name) { return !!name && name === name.trim(); }

	function read(text) {
		text = String(text == null ? "" : text).trim();
		if (!text) return [];
		var stored;
		try { stored = JSON.parse(text); } catch (error) {}
		if (stored !== undefined) {
			// (a text that holds ${ itself is escaped in the stored form only)
			return !/\\\$\{/.test(text) && stored && typeof stored === "object" && !Array.isArray(stored) && exact(text, stored) && Object.keys(stored).every(named)
				? Object.keys(stored).map(function (name) { return { name: name, text: source(stored[name]) }; }) : null;
		}
		if (text.charAt(0) !== "{" || skip(text, 0) !== text.length) return null;
		var fields = (parts(text.slice(1, -1)) || [null]).map(function (part) { return part && property(part); });
		var names = {};
		return fields.every(function (field) {
			if (!field || !named(field.name) || names["$" + field.name] || !compiles(field.text)) return false;
			return names["$" + field.name] = true;
		}) ? fields : null;
	}

	// The text of a stored value: a text that is one ${expression} is this expression
	function source(value) {
		if (typeof value === "string") {
			var expression = templates.exactExpression(value);
			if (expression !== null) return expression;
			return templates.hasExpression(value) ? "`" + value.replace(/\\(?!\$\{)/g, "\\\\").replace(/`/g, "\\`") + "`"
				: JSON.stringify(value);
		}
		if (Array.isArray(value)) return "[" + value.map(source).join(", ") + "]";
		return value && typeof value === "object" ? write(Object.keys(value).map(function (name) {
			return { name: name, text: source(value[name]) };
		})) : JSON.stringify(value);
	}

	function write(fields) {
		var texts = fields.map(function (field) {
			var name = NAME.test(field.name) ? field.name : JSON.stringify(field.name);
			return name === field.text ? name : name + ": " + field.text;
		});
		var line = texts.length ? "{ " + texts.join(", ") + " }" : "{}";
		return line.length <= WIDTH && line.indexOf("\n") < 0 ? line
			: "{\n" + texts.map(function (text) { return "  " + shifted(text, "", "  "); }).join(",\n") + "\n}";
	}

	return { read: read, write: write, compiles: compiles };
})
