(function () {
	// The source edit of a tree mutation on a FlowScript v3 text. What the mutation changed is written where the reader
	// read it (__flowScriptAt of FlowScriptV3Reader: the statement, its comment, the names in scope and, by property,
	// the expression), in the names of the author; every other character of the text stays as it is.
	// - "local": the text of the changed property, comment, name or destination, or the statement removed, added or moved;
	//   a const or a let renamed is its declaration and its reads renamed (renameDeclared), and the answer gives the
	//   definition of that text;
	// - "statement": the change has no place of its own in the text, the statement that holds it is written again (and a
	//   return { … } as result fields and a return, when a result field is now written elsewhere);
	// - null: neither gives back the mutated definition, the caller writes the whole source again.
	// The text is kept only when reading it gives the mutated definition (env.reads). JavaScript has no label on a
	// declaration, which the reader accepts: no label is written in front of one.
	var IDENTIFIER = /^[A-Za-z_$][\w$]*$/;
	var FORMS = ["__flowScriptForm", "__flowScriptDeclare", "__flowScriptAs"];

	function blockOf(node) { return String(node && node.block || ""); }
	function slots(node) {
		return Object.keys(node || {}).filter(function (key) { return key !== "props" && key.indexOf("__flow") !== 0 && Array.isArray(node[key]); });
	}
	function union(a, b) {
		var keys = Object.keys(a || {});
		Object.keys(b || {}).forEach(function (key) { if (keys.indexOf(key) < 0) keys.push(key); });
		return keys;
	}
	function sameValue(a, b) { return JSON.stringify(a) === JSON.stringify(b); }

	// B nodes paired with A nodes. A mutation keeps the name of the nodes it does not replace: the longest run of nodes of
	// the same block and name, then the nodes changed in place (as many, of the same blocks, between two of those).
	// -1: the node is gone; changed: the pair is not the same node any more.
	function align(B, A, comparable) {
		function identity(node) { return blockOf(node) === "comment" || !node.id ? comparable(node) : blockOf(node) + "\n" + node.id; }
		var n = B.length, m = A.length, i, j, keysB = B.map(identity), keysA = A.map(identity), table = [];
		for (i = n; i >= 0; i--) {
			table[i] = [];
			for (j = m; j >= 0; j--) table[i][j] = i === n || j === m ? 0 : keysB[i] === keysA[j] ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1]);
		}
		var match = B.map(function () { return -1; });
		function gap(fromB, toB, fromA, toA) {
			if (toB - fromB !== toA - fromA) { renamed(fromB, toB, fromA, toA); return; }
			for (var k = 0; k < toB - fromB; k++) if (blockOf(B[fromB + k]) !== blockOf(A[fromA + k])) return;
			for (k = 0; k < toB - fromB; k++) match[fromB + k] = fromA + k;
		}
		// the last step of a chain that left it: the one before has its name
		function renamed(fromB, toB, fromA, toA) {
			for (var b = fromB, a = fromA; b < toB; b++) for (var to = a; to < toA; to++) {
				if (B[b].id && B[b].id === A[to].id && blockOf(B[b]) !== blockOf(A[to]) && b > 0 && /^__chain\d+$/.test(String(B[b - 1].id)) && blockOf(B[b - 1]) === blockOf(A[to])) {
					match[b] = to; a = to + 1; break;
				}
			}
		}
		var lastB = 0, lastA = 0;
		i = 0; j = 0;
		while (i < n && j < m) {
			if (keysB[i] === keysA[j]) { gap(lastB, i, lastA, j); match[i] = j; i++; j++; lastB = i; lastA = j; }
			else if (table[i + 1][j] >= table[i][j + 1]) i++;
			else j++;
		}
		gap(lastB, n, lastA, m);
		return { match: match, changed: match.map(function (to, from) { return to >= 0 && comparable(B[from]) !== comparable(A[to]); }) };
	}

	// The places a text reads a name, from its declaration to the end of the block that holds it: each identifier of the
	// code that is the name, not a member (.name), a key or a label (name:), a string or a comment. A key written alone
	// ({ name }) is a read under its key (alone). null when the block does not end where the brackets say.
	function readsOf(code, from, name) {
		var found = [], frames = [{ kind: "block", ternary: 0 }], i = from, last = -1, WORD = /[A-Za-z_$][\w$]*/g, NUMBER = /[\w.]+/g;
		function wordBefore() { var match = last >= 0 && /[A-Za-z_$][\w$]*$/.exec(code.substring(Math.max(0, last - 20), last + 1)); return match ? match[0] : ""; }
		function after(at) { while (at < code.length && /\s/.test(code.charAt(at))) at++; return code.charAt(at); }
		while (i < code.length) {
			var c = code.charAt(i), frame = frames[frames.length - 1];
			if (frame.kind === "template") {
				if (c === "\\") i += 2;
				else if (c === "`") { frames.pop(); last = i++; }
				else if (c === "$" && code.charAt(i + 1) === "{") { frames.push({ kind: "expression", ternary: 0 }); last = i + 1; i += 2; }
				else i++;
				continue;
			}
			if (/\s/.test(c)) { i++; continue; }
			if (c === "/" && code.charAt(i + 1) === "/") { i = code.indexOf("\n", i) < 0 ? code.length : code.indexOf("\n", i); continue; }
			if (c === "/" && code.charAt(i + 1) === "*") { if (code.indexOf("*/", i + 2) < 0) return null; i = code.indexOf("*/", i + 2) + 2; continue; }
			if (c === '"' || c === "'") {
				for (i++; i < code.length && code.charAt(i) !== c; i++) if (code.charAt(i) === "\\") i++;
				if (i >= code.length) return null;
				last = i++;
				continue;
			}
			if (c === "`") { frames.push({ kind: "template" }); i++; continue; }
			if (/[A-Za-z_$]/.test(c)) {
				WORD.lastIndex = i;
				var word = WORD.exec(code)[0], end = i + word.length;
				if (word === name) {
					var prior = last < 0 ? "" : code.charAt(last), next = after(end);
					var member = prior === "." && code.substring(last - 2, last + 1) !== "...";
					var precedingWord = wordBefore();
					if (!member && precedingWord === "class") return false;
					var keyed = next === ":" && frame.ternary === 0 && precedingWord !== "case";
					var alone = frame.kind === "object" && (prior === "{" || prior === ",") && (next === "," || next === "}");
					if (alone || !member && !keyed) found.push({ start: i, end: end, alone: alone });
				}
				last = end - 1; i = end;
				continue;
			}
			if (/[0-9]/.test(c)) { NUMBER.lastIndex = i; i += NUMBER.exec(code)[0].length; last = i - 1; continue; }
			if (c === "{") {
				var before = last < 0 ? "" : code.charAt(last);
				var block = !before || /[;{})]/.test(before) || before === ">" && code.charAt(last - 1) === "=" || /^(?:else|try|finally|do)$/.test(wordBefore());
				frames.push({ kind: block ? "block" : "object", ternary: 0 });
			} else if (c === "(" || c === "[") frames.push({ kind: c, ternary: 0 });
			else if (c === "}" || c === ")" || c === "]") {
				if (frames.length === 1) return c === "}" ? found : null;
				var open = frames.pop().kind;
				if (c === ")" ? open !== "(" : c === "]" ? open !== "[" : open === "(" || open === "[") return null;
			} else if (c === "?" && (code.charAt(i + 1) === "?" || code.charAt(i + 1) === "." && !/[0-9]/.test(code.charAt(i + 2)))) {
				// ?? and ?. are no condition
				last = i + 1; i += 2;
				continue;
			} else if (c === "?") frame.ternary++;
			else if (c === ":" && frame.ternary > 0) frame.ternary--;
			last = i++;
		}
		return null;
	}

	// The name of a const or a let is the name of its step: the step renamed in the tree renames its local in the text, at
	// its declaration and where the text reads it, when these places are found at once (the old name bound nowhere else,
	// the new one written nowhere in the text). The definition is then the one of that text: the local and what reads it
	// have the new name. False requests a whole rendering when the name also belongs to a different binding.
	function renameDeclared(code, positioned, before, after, env) {
		var renames = [];
		function rest(node) {
			var out = {};
			Object.keys(node).forEach(function (key) { if (key !== "id" && slots(node).indexOf(key) < 0) out[key] = node[key]; });
			return out;
		}
		function same(P, B, A) {
			if (!Array.isArray(P) || !Array.isArray(B) || !Array.isArray(A) || P.length !== B.length || B.length !== A.length) return false;
			return B.every(function (b, i) {
				if (blockOf(P[i]) !== blockOf(b) || !sameValue(rest(b), rest(A[i])) || slots(b).join() !== slots(A[i]).join()) return false;
				if (b.id !== A[i].id) renames.push({ p: P[i], b: b, a: A[i] });
				return slots(b).every(function (slot) { return same(P[i][slot], b[slot], A[i][slot]); });
			});
		}
		function withoutNodes(definition) { return Object.assign({}, definition, { nodes: null, helpers: (definition.helpers || []).map(function (helper) { return Object.assign({}, helper, { nodes: null }); }) }); }
		var helpersP = positioned.helpers || [], helpersB = before.helpers || [], helpersA = after.helpers || [];
		if (!sameValue(withoutNodes(before), withoutNodes(after)) || helpersP.length !== helpersB.length || !same(positioned.nodes, before.nodes || [], after.nodes || [])
			|| !helpersB.every(function (helper, h) { return same(helpersP[h].nodes, helper.nodes || [], helpersA[h].nodes || []); }) || renames.length !== 1) return null;
		var renamed = renames[0], p = renamed.p, sites = (p.__flowScriptAt || {}).props || {};
		var site = sites.$$out && sites.$$out.declares ? sites.$$out : sites.path && sites.path.declares ? sites.path : null;
		if (!site || p.__flowScriptDeclare !== "const" && p.__flowScriptDeclare !== "let") return null;
		var name = code.substring(site.at[0], site.at[1]), local = "local." + name, to = String(renamed.a.id);
		var target = renamed.b.out !== undefined ? renamed.b.out : (renamed.b.props || {}).path;
		function written(word) { return new RegExp("(?:^|[^\\w$])" + word.replace(/\$/g, "\\$") + "(?![\\w$])").test(code); }
		if (target !== local || renamed.b.id !== renamed.b.__flowImplicitId || renamed.b.__flowNameExplicit || !IDENTIFIER.test(name) || !env.declarable(to) || written(to)) return null;
		if ((positioned.__flowScriptOtherBindings || []).indexOf(name) >= 0) return false;
		// no other step has the new name, and the old one is no other binding: an arrow parameter, a loop variable, another declaration
		var free = true;
		function visit(nodes, each) { (nodes || []).forEach(function (node) { each(node); slots(node).forEach(function (slot) { visit(node[slot], each); }); }); }
		[after].concat(helpersA).forEach(function (holder) { visit(holder.nodes, function (node) { if (node !== renamed.a && node.id === to) free = false; }); });
		visit(positioned.nodes, function (node) {
			var at = node.__flowScriptAt || {};
			if (node !== p && node.__flowScriptDeclare && Object.keys(at.props || {}).some(function (key) {
				return at.props[key].declares && code.substring(at.props[key].at[0], at.props[key].at[1]) === name;
			})) free = false;
			[at.names].concat(Object.keys(at.props || {}).map(function (key) { return at.props[key].names; })).forEach(function (names) {
				if (names && Object.prototype.hasOwnProperty.call(names, name) && names[name] !== local) free = false;
			});
		});
		if (!free) return null;
		var places = readsOf(code, site.at[0], name);
		if (places === false) return false;
		if (!places || !places.length || places[0].start !== site.at[0]) return null;
		var text = code;
		for (var i = places.length - 1; i >= 0; i--) text = text.substring(0, places[i].start) + (places[i].alone ? name + ": " : "") + to + text.substring(places[i].end);
		// the definition of the text: the local and what reads it under the new name, the step named by its declaration
		var reference = new RegExp("(^|[^\\w$.])local\\." + name.replace(/\$/g, "\\$") + "(?![\\w$])", "g");
		function value(item) {
			if (typeof item === "string") return item.replace(reference, function (all, prefix) { return prefix + "local." + to; });
			if (Array.isArray(item)) return item.map(value);
			if (!item || typeof item !== "object") return item;
			var out = {};
			Object.keys(item).forEach(function (key) { out[key] = value(item[key]); });
			return out;
		}
		function nodes(list) {
			return (list || []).map(function (node) {
				var out = {}, inner = slots(node);
				Object.keys(node).forEach(function (key) {
					out[key] = inner.indexOf(key) >= 0 ? nodes(node[key]) : key === "id" || key === "comment" || key.indexOf("__flow") === 0 ? node[key] : value(node[key]);
				});
				if (node === renamed.a) { out.id = to; out.__flowImplicitId = to; }
				return out;
			});
		}
		var definition = Object.assign({}, after, { nodes: nodes(after.nodes) });
		if (Array.isArray(after.helpers)) definition.helpers = after.helpers.map(function (helper) { return Object.assign({}, helper, { nodes: nodes(helper.nodes) }); });
		return env.reads(text, definition) ? { code: text, kind: "local", definition: definition } : null;
	}

	// The calls .name(…) a statement holds, up to the body of an if or a loop, each with its comments: those before it, but
	// not the one that ends the line above nor those a blank line parts from it, and the one that ends its own line.
	function callsOf(code, from, to) {
		var found = [], open = [], dot = null, last = from - 1;
		var lineEnd = /^(?:[ \t]*\/\*(?:(?!\*\/)[\s\S])*\*\/)*[ \t]*(?:\/\/[^\r\n]*|(?=\r?\n))/;
		for (var i = from; i < to; i++) {
			var c = code.charAt(i), two = code.substring(i, i + 2), prior = last < from ? "" : code.charAt(last);
			if (/\s/.test(c)) continue;
			if (two === "//" || two === "/*") {
				i = two === "//" ? code.indexOf("\n", i) : code.indexOf("*/", i + 2) + 1;
				if (i < 1) return found;
				continue;
			}
			if (c === "\"" || c === "'" || c === "`" || c === "/" && (!prior || /[(,=:[!&|?{};>]/.test(prior))) {
				for (i++; i < to && code.charAt(i) !== c; i++) if (code.charAt(i) === "\\") i++;
			} else if (c === ".") dot = { at: i, after: last + 1 };
			else if (/[([{]/.test(c)) {
				if (c === "{" && !open.length && prior === ")") return found;
				open.push(c === "(" && dot && IDENTIFIER.test(code.substring(dot.at + 1, last + 1)) ? dot : null);
			} else if (/[)\]}]/.test(c)) {
				var call = open.pop();
				if (call) {
					var above = lineEnd.exec(code.substring(call.after, call.at));
					var beside = lineEnd.exec(code.substring(i + 1, to));
					var apart = /^[\s\S]*\S[ \t]*\r?\n(?=[ \t]*\r?\n)/.exec(code.substring(call.after, call.at)
						.replace(/\/\*[\s\S]*?\*\/|\/\/[^\r\n]*/g, function (comment) { return new Array(comment.length + 1).join("x"); }));
					found.push({ start: call.after + Math.max(above ? above[0].length : 0, apart ? apart[0].length : 0), close: i + 1, end: i + 1 + (beside ? beside[0].length : 0) });
				}
			}
			last = i;
		}
		return found;
	}

	// A loop keeps its item in a local for the steps that read it inside a list, input.items.filter(row => row.id === item.id):
	// the definition without those no step reads any more, null when there is none.
	function withoutUnreadItems(definition) {
		var copy = JSON.parse(JSON.stringify(definition)), text = JSON.stringify(definition), found = false;
		(function visit(nodes) {
			(nodes || []).forEach(function (node) {
				var first = blockOf(node) === "forEach" && (node.nodes || [])[0], path = first && blockOf(first) === "set" && first.props.value === "${current}" ? String(first.props.path) : "";
				if (/^local\.[\w$]+$/.test(path) && text.split(new RegExp(path.replace(/[.$]/g, "\\$&") + "(?![\\w$])")).length === 2) { node.nodes.shift(); found = true; }
				slots(node).forEach(function (slot) { visit(node[slot]); });
			});
		})(copy.nodes);
		return found ? copy : null;
	}

	// Steps removed from a chain leave the text of the others, with the comments between them: the calls are cut out of the
	// statement, for a step whose text is known the one it ends with. Null when no cut gives the definition back.
	function cutCalls(code, positioned, before, after, env) {
		var cut = null, lighter, regrouped, known = [];
		function without(calls) {
			var text = code, chosen = calls.slice().sort(function (x, y) { return x.start - y.start; });
			if (chosen.some(function (call, i) { return i && call.start < chosen[i - 1].end; })) return;
			chosen.reverse().forEach(function (call) { text = text.substring(0, call.start) + text.substring(call.end); });
			if (env.reads(text)) cut = { code: text, kind: "local" };
			else if ((lighter = lighter === undefined ? withoutUnreadItems(after) : lighter) && env.reads(text, lighter)) cut = { code: text, kind: "local", definition: lighter };
			else if (regrouped = env.regrouped(text)) cut = { code: text, kind: "local", definition: regrouped };
		}
		// the call a step that left ends with, undefined when its text is not known
		function callOf(P) {
			var span = (P.__flowScriptAt || {}).span, chain = P.__flowScriptChain, start = span && chain ? code.indexOf(chain, span[0]) : -1;
			return start < 0 ? undefined : callsOf(code, span[0], span[1]).filter(function (call) { return call.close === start + chain.length; })[0];
		}
		function gather(P, B) {
			if (!Array.isArray(P) || !Array.isArray(B) || P.length !== B.length) return;
			B.forEach(function (node, i) {
				if (env.gone.indexOf(node) >= 0) known.push(callOf(P[i]));
				slots(node).forEach(function (slot) { gather(P[i][slot], node[slot]); });
			});
		}
		function visit(P, B, A) {
			if (cut || !Array.isArray(P) || !Array.isArray(B) || !Array.isArray(A) || P.length !== B.length) return;
			var gone = B.length - A.length, at = 0;
			while (at < A.length && at < B.length && env.comparable(B[at]) === env.comparable(A[at])) at++;
			// (what a step worked on may have taken its place)
			if (gone > 0 && gone < 4 || !gone && at < A.length && /^list\./.test(blockOf(B[at])) && blockOf(A[at]) === "set") {
				var span = P[at] && (P[at].__flowScriptAt || {}).span, calls = span ? callsOf(code, span[0], span[1]) : [];
				if (calls.length <= 12) (function choose(from, chosen) {
					if (chosen.length === (gone || 1)) {
						if (known.every(function (one) { return !one || chosen.some(function (call) { return call.close === one.close; }); })) without(chosen);
						return;
					}
					for (var i = from; i < calls.length && !cut; i++) choose(i + 1, chosen.concat(calls[i]));
				})(0, []);
			} else if (!gone) B.forEach(function (node, i) {
				slots(node).forEach(function (slot) { visit(P[i][slot], node[slot], A[i][slot]); });
			});
		}
		var helpers = positioned.helpers || [];
		gather(positioned.nodes, before.nodes);
		(before.helpers || []).forEach(function (helper, h) { gather((helpers[h] || {}).nodes, helper.nodes); });
		if (known.length && known.every(Boolean)) without(known);
		visit(positioned.nodes, before.nodes || [], after.nodes || []);
		(before.helpers || []).forEach(function (helper, h) { visit(((positioned.helpers || [])[h] || {}).nodes, helper.nodes || [], ((after.helpers || [])[h] || {}).nodes); });
		return cut;
	}

	function edit(code, positioned, before, after, env) {
		if (positioned.__flowScriptLabelledDeclaration) return null;
		var eol = code.indexOf("\r\n") >= 0 ? "\r\n" : "\n";
		var imports = positioned.__flowScriptImports || {}, callees = {};
		Object.keys(imports).forEach(function (alias) { if (!/\.\*$/.test(alias)) callees[imports[alias]] = alias; });
		var renderer = null;
		function pieces() { return renderer || (renderer = env.pieces(after, { callees: callees })); }

		function lineStart(at) { return code.lastIndexOf("\n", at - 1) + 1; }
		function indentAt(at) { return /^[ \t]*/.exec(code.substring(lineStart(at), at))[0]; }
		function laidOut(text, indent) {
			return String(text).split("\n").map(function (line, index) { return index && line ? indent + line : line; }).join(eol);
		}
		function visible(names) {
			var out = Object.create(null);
			Object.keys(names || {}).forEach(function (name) { out[name] = true; });
			return out;
		}
		function statementsText(nodes, names, loop, indent) {
			return laidOut(pieces().statements(nodes, Object.assign({}, names || {}), visible(names), loop).join("\n"), indent);
		}
		// the forms of the author (const, +=, the name of an arrow parameter), which the tree does not hold
		function withForms(node, from) {
			var out = Object.assign({}, node);
			// "Is active" checked again and a comment emptied leave nothing in the text
			if (out.disabled === false) delete out.disabled;
			if (out.comment === "" && blockOf(out) !== "comment") delete out.comment;
			// a call that takes or loses a slot is written in the form the renderer chooses (flow.if({ … }) with a first child is an if)
			var kept = from && blockOf(from) === blockOf(node) && (from.__flowScriptForm !== "call" || slots(from).join() === slots(node).join());
			if (kept) FORMS.forEach(function (key) { if (from[key] !== undefined) out[key] = from[key]; });
			slots(node).forEach(function (slot) {
				var theirs = from && from[slot];
				var aligned = Array.isArray(theirs) && theirs.length === node[slot].length && theirs.every(function (child, i) { return blockOf(child) === blockOf(node[slot][i]); });
				out[slot] = node[slot].map(function (child, i) { return withForms(child, aligned ? theirs[i] : null); });
			});
			return out;
		}

		// mode "local": each change at its place; "statement": the statements that hold a change written again; "fields":
		// the same, with every return { … } written as its result fields and a return
		function attempt(mode) {
			var ops = [], inserts = [], removed = [], rewrote = false;
			function returnsObject(group) { return group.to > group.from && group.span && /^return\b/.test(code.substring(group.span[0], group.span[1])); }

			function siteText(node, key, site, value, at) {
				var names = Object.assign({ "flow.default": "default" }, site.names || at.names || {});
				if (site.literal) return typeof value === "string" || typeof value === "boolean" ? JSON.stringify(value) : null;
				if (site.wrap) {
					var open = site.wrap[0], close = site.wrap[1];
					if (typeof value !== "string" || value.length < open.length + close.length || value.indexOf(open) !== 0 || value.substring(value.length - close.length) !== close) return null;
					return pieces().expression(value.substring(open.length, value.length - close.length), names);
				}
				if (site.target) {
					if (typeof value !== "string") return null;
					var field = /^result\.([A-Za-z_$][\w$]*)$/.exec(value), local = /^local\.([A-Za-z_$][\w$]*)$/.exec(value);
					// the key of a returned object is the name of the result field; a declaration declares the new name
					if (site.key) return field ? (site.key === "alone" ? field[1] + ": " + code.substring(site.at[0], site.at[1]) : field[1]) : null;
					if (site.declares) return local ? local[1] : null;
					return pieces().expression(value, names);
				}
				var indent = indentAt(site.at[0]), column = site.at[0] - lineStart(site.at[0]);
				// an object or a list its author wrote on several lines stays on several lines
				if (/^[{[][ \t]*\r?\n/.test(code.substring(site.at[0], site.at[1]))) column = Infinity;
				var text = site.names
					? pieces().valueWith(node, key, value, names, indent, column)
					: pieces().value(node, key, value, { locals: names }, indent, column);
				return (site.key ? site.key + ": " : "") + String(text).split("\n").join(eol);
			}

			function write(node, key, site, value, at) {
				if (mode !== "local" || !site || value === undefined) return false;
				var text = siteText(node, key, site, value, at);
				if (text === null) return false;
				ops.push({ start: site.at[0], end: site.at[1], text: text });
				return true;
			}

			function commentLines(node) {
				var lines = [];
				if (node.comment !== undefined && node.comment !== null && (String(node.comment) !== "" || blockOf(node) === "comment")) {
					String(node.comment).split("\n").forEach(function (line) { lines.push("//" + (line ? " " + line : "")); });
				}
				if (node.disabled === true) lines.push("// @disabled");
				return lines;
			}

			// The comment lines above a statement hold its comment and its @disabled directive.
			function writeComment(at, node, first) {
				if (mode !== "local" || !first || !at.span || node.disabled !== undefined && typeof node.disabled !== "boolean") return false;
				var start = at.span[0], indent = indentAt(start), lines = commentLines(node);
				if (blockOf(node) === "comment") {
					if (!lines.length) return false;
					ops.push({ start: at.span[0], end: at.span[1], text: lines.join(eol + indent) });
				} else if (at.comment) {
					if (lines.length) ops.push({ start: at.comment[0], end: at.comment[1], text: lines.join(eol + indent) });
					else ops.push({ start: at.comment[0], end: start, text: "" });
				} else if (lines.length) ops.push({ start: start, end: start, text: lines.join(eol + indent) + eol + indent });
				return true;
			}

			// The name of a node is the label of its statement. JavaScript has no label on a declaration: there the name is
			// an attribute of the call, with the statement written again (or the name of the const or let, renameDeclared).
			function writeName(at, node, first) {
				var explicit = node.id !== undefined && node.id !== node.__flowImplicitId;
				if (mode !== "local" || !first || !at.span || at.declaration) return false;
				if (at.label) {
					if (explicit) {
						if (!IDENTIFIER.test(String(node.id))) return false;
						ops.push({ start: at.label[0], end: at.label[1], text: String(node.id) });
						return true;
					}
					var colon = /^\s*:[ \t]*/.exec(code.substring(at.label[1]));
					if (!colon) return false;
					ops.push({ start: at.label[0], end: at.label[1] + colon[0].length, text: "" });
					return true;
				}
				if (!explicit || !IDENTIFIER.test(String(node.id))) return false;
				ops.push({ start: at.span[0], end: at.span[0], text: String(node.id) + ": " });
				return true;
			}

			function nodeEdits(p, b, a, first) {
				var at = p.__flowScriptAt || {}, sites = at.props || {}, ok = true, comment = false;
				union(b, a).forEach(function (key) {
					if (!ok || key.indexOf("__flow") === 0) return;
					if (key === "props") {
						var were = b.props || {}, are = a.props || {};
						union(were, are).forEach(function (name) {
							if (ok && !sameValue(were[name], are[name])) ok = write(a, name, sites[name], are[name], at);
						});
						return;
					}
					if (Array.isArray(b[key]) || Array.isArray(a[key])) {
						ok = Array.isArray(b[key]) && Array.isArray(a[key]) && diffList(p[key], b[key], a[key]);
						return;
					}
					if (sameValue(b[key], a[key])) return;
					var attribute = sites["$$" + key];
					if (attribute && (attribute.literal || key === "out")) ok = write(a, "$$" + key, attribute, a[key], at);
					else if (key === "comment" || key === "disabled") comment = true;
					else if (key === "id") ok = writeName(at, a, first);
					else ok = false;
				});
				if (ok && comment) ok = writeComment(at, a, first);
				return ok;
			}

			// The lines of a statement, with its comment: whole lines when it stands alone on them.
			function extent(start, end) {
				var from = lineStart(start), alone = /^[ \t]*$/.test(code.substring(from, start));
				var tail = /^[ \t]*;?[ \t]*(?:\r\n|\n|\r|$)/.exec(code.substring(end)), semi = /^[ \t]*;/.exec(code.substring(end));
				var textEnd = end + (semi ? semi[0].length : 0);
				if (alone && tail) return { start: from, end: end + tail[0].length, text: code.substring(start, textEnd) };
				// after another statement on its line: the spaces before it go with it
				return { start: start - /[ \t]*$/.exec(code.substring(from, start))[0].length, end: textEnd, text: code.substring(start, textEnd) };
			}

			function diffList(P, B, A) {
				if (!Array.isArray(P) || P.length !== B.length || P.some(function (p, i) { return blockOf(p) !== blockOf(B[i]); })) return false;
				var paired = align(B, A, env.comparable), match = paired.match, changed = paired.changed;
				var groups = [], used = {}, ok = true, lastKept = null;
				P.forEach(function (p, i) {
					var at = p.__flowScriptAt || {}, span = at.span, last = groups[groups.length - 1];
					if (span && last && last.span && last.span[0] === span[0] && last.span[1] === span[1]) last.to = i;
					else groups.push({ from: i, to: i, span: span || null, at: at, start: span ? (at.comment ? at.comment[0] : span[0]) : 0 });
				});
				var groupOf = {};
				groups.forEach(function (group) {
					if (!ok) return;
					var indices = [], matched = [];
					for (var i = group.from; i <= group.to; i++) { indices.push(i); groupOf[i] = group; if (match[i] >= 0) matched.push(i); }
					if (!matched.length) {
						if (!group.span) { ok = false; return; }
						var gone = extent(group.start, group.span[1]);
						removed.push({ key: env.comparable(B.slice(group.from, group.to + 1)), text: gone.text, indent: indentAt(group.start) });
						ops.push({ start: gone.start, end: gone.end, text: "" });
						return;
					}
					lastKept = group;
					var fromA = match[matched[0]], toA = match[matched[matched.length - 1]];
					var whole = matched.length === indices.length && toA - fromA + 1 === indices.length, fields = mode === "fields" && returnsObject(group);
					for (var j = fromA; j <= toA; j++) used[j] = true;
					// (every statement is visited for its return { … } in the mode "fields")
					if (whole && mode !== "fields" && !indices.some(function (index) { return changed[index]; })) return;
					if (whole && !fields) {
						var mark = [ops.length, inserts.length, removed.length];
						if (indices.every(function (index) { return !changed[index] && mode !== "fields" || nodeEdits(P[index], B[index], A[match[index]], index === group.from); })) return;
						ops.length = mark[0]; inserts.length = mark[1]; removed.length = mark[2];
					}
					// a node without a statement of its own (an else if): the statement that holds it is written again
					if (!group.span) { ok = false; return; }
					// the statement written again, from the nodes it now gives
					var forms = {}, nodes = [];
					matched.forEach(function (index) {
						var step = A[match[index]];
						// the step before took its place: its own form, declared as the statement was
						forms[match[index]] = blockOf(P[index]) === blockOf(step) ? P[index]
							: Object.assign({}, P[index - 1], { __flowScriptDeclare: P[index].__flowScriptDeclare });
					});
					for (j = fromA; j <= toA; j++) nodes.push(withForms(A[j], forms[j]));
					// return { … } stays an object while each of its fields is a plain result field
					var last = nodes[nodes.length - 1];
					if (!fields && nodes.length > 1 && blockOf(last) === "return" && last.comment === undefined && returnsObject(group)) nodes[0].__flowReturnCount = nodes.length;
					ops.push({ start: group.start, end: group.span[1], text: statementsText(nodes, group.at.names, group.at.loop === true, indentAt(group.start)) });
					rewrote = true;
				});
				if (!ok) return false;
				// the nodes that are new in this list: before the statement that follows them, or after the last one kept
				var next = {};
				match.forEach(function (j, i) { if (j >= 0) next[j] = i; });
				for (var j = 0; j < A.length; j++) {
					if (used[j] || next[j] !== undefined) continue;
					var run = [];
					while (j < A.length && !used[j] && next[j] === undefined) run.push(A[j++]);
					var follower = j < A.length && next[j] !== undefined ? groupOf[next[j]] : null;
					if (follower && follower.span) {
						inserts.push({ at: follower.start, before: true, indent: indentAt(follower.start), nodes: run, names: follower.at.names, loop: follower.at.loop === true });
					} else if (!follower && lastKept && lastKept.span) {
						// after a statement, its declarations are in scope
						var names = Object.assign({}, lastKept.at.names || {});
						for (var k = lastKept.from; k <= lastKept.to; k++) {
							var declared = P[k].__flowScriptDeclare ? /^local\.([A-Za-z_$][\w$]*)$/.exec(String(P[k].out || (P[k].props || {}).path || "")) : null;
							if (declared) names[declared[1]] = declared[0];
						}
						var tail = extent(lastKept.start, lastKept.span[1]);
						inserts.push({ at: lastKept.start + tail.text.length, before: false, indent: indentAt(lastKept.start), nodes: run, names: names, loop: lastKept.at.loop === true });
					} else return false;
					j--;
				}
				return true;
			}

			if (!diffList(positioned.nodes, before.nodes || [], after.nodes || [])) return null;
			var helpersP = positioned.helpers || [], helpersB = before.helpers || [], helpersA = after.helpers || [];
			if (helpersP.length !== helpersB.length || helpersB.length !== helpersA.length) return null;
			for (var h = 0; h < helpersB.length; h++) {
				if (!sameValue(Object.assign({}, helpersB[h], { nodes: null }), Object.assign({}, helpersA[h], { nodes: null }))) return null;
				if (!diffList(helpersP[h].nodes, helpersB[h].nodes || [], helpersA[h].nodes || [])) return null;
			}
			// a statement that moved keeps its text; a new one is written from its nodes
			inserts.forEach(function (insert) {
				var key = env.comparable(insert.nodes), text = null;
				if (mode === "local") removed.forEach(function (gone) {
					if (text === null && gone.key === key && !gone.taken) {
						gone.taken = true;
						text = gone.text.split(eol).map(function (line, index) {
							return index && line.indexOf(gone.indent) === 0 ? insert.indent + line.substring(gone.indent.length) : line;
						}).join(eol);
					}
				});
				if (text === null) text = statementsText(insert.nodes.map(function (node) { return withForms(node, null); }), insert.names, insert.loop, insert.indent);
				// a comment right above a statement would be the comment of that statement
				if (insert.before && blockOf(insert.nodes[insert.nodes.length - 1]) === "comment") text += eol;
				ops.push({ start: insert.at, end: insert.at, text: insert.before ? text + eol + insert.indent : eol + insert.indent + text });
			});
			if (!ops.length) return null;
			// from the end of the text; at one place, what replaces a text is written before what is inserted in front of it
			ops.sort(function (x, y) { return y.start - x.start || (y.end - y.start) - (x.end - x.start); });
			var text = code, limit = code.length + 1;
			for (var i = 0; i < ops.length; i++) {
				var op = ops[i];
				if (op.end > limit || op.end < op.start || i && op.start === ops[i - 1].start && op.end === op.start && ops[i - 1].end === ops[i - 1].start) return null;
				text = text.substring(0, op.start) + op.text + text.substring(op.end);
				limit = op.start;
			}
			return { code: text, kind: rewrote ? "statement" : "local" };
		}

		// a mutation the text already says changes nothing in it
		if (env.reads(code)) return { code: code, kind: "local" };
		var named = renameDeclared(code, positioned, before, after, env);
		if (named === false) return null;
		if (named) return named;
		var shorter = cutCalls(code, positioned, before, after, env);
		if (shorter) return shorter;
		var first = attempt("local");
		if (first && env.reads(first.code)) return first;
		var second = first && first.kind === "statement" ? null : attempt("statement");
		if (second && env.reads(second.code)) return { code: second.code, kind: "statement" };
		var third = attempt("fields");
		if (third && env.reads(third.code)) return { code: third.code, kind: "statement" };
		return null;
	}

	return { edit: edit };
}())
