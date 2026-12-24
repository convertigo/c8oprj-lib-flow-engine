(function () {
	// The lines that add a field of the entity model to a page, beside another field of its entity: { file, changes, whole, rules }
	//  - "form": the input of a Flow the page fills: a variable of the page, its control, and the value sent;
	//  - "text": a text that shows the other field alone, or after its label;
	//  - "column": an entry of the columns of a table, or of the fields of a component of the entity.
	// Changes, whole and rules read as those of entity-field-additions.js; "needs" names the changes of the Flows a change
	// of the page is of no use without. A place written another way has no line and says so: nothing is guessed.
	// The page is read by entity-field-usages.js as text, never executed.
	var CONTROLS = /^(Input|Textarea|Select|Combobox|RadioGroup|Segment|Checkbox|Toggle|DatePicker|TimePicker|SearchField|Range)$/;
	var CHECKED = /^(Checkbox|Toggle)$/, TABLES = /^(DataTable|DataGrid|Table)$/, LISTS = /^(columns|fields)$/;
	// the attributes of a control that check what is typed
	var CHECKS = /^(required|min|max|minLength|maxLength|minlength|maxlength|pattern|step|accept|disabled|validate)$/;
	var LOGIC = /^(State|Derived|If|SetValue|Variable)$/;
	var SHOWN = /^(text|label|value|title|caption|description|url|source)$/;
	var SAME_ROWS = /^(filter|slice|sort|toSorted|reverse|toReversed|map)$/;

	// request: text, path, project, entity, field, like, type, label (shown), values (of an enum), relation, hidden, given;
	// flows: { <Flow>: [{ kind: "input" | "answer", path (of the answer, null when unknown), name (of the other field),
	//   to (of the new one), needs (a change, null when it is there), sure, reason }] }
	function propose(request, usages) {
		var text = String(request.text), path = String(request.path), field = request.field, like = request.like, flows = request.flows || {};
		var label = String(request.label || field).replace(/\s+/g, " ").trim(), names = Object.create(null), added = Object.create(null), scopes = [], sides = [];
		var out = { file: path, changes: [], whole: [], rules: [] };
		var root = /\/\+page\.flow\.svelte$/.test(path) ? "page" : /\/\+layout\.flow\.svelte$/.test(path) ? "layout" : "";
		if (!/\.flow\.svelte$/.test(path)) return out;
		var source = usages.open({ text: text, path: path }), entries = source.entries, entryOf = source.entryOf, literal = source.literal;
		var tags = source.nodes.filter(function (node) { return node.open === "tag"; });
		var eol = text.indexOf("\r\n") >= 0 ? "\r\n" : "\n", ids = Object.create(null), rules = Object.create(null);

		function attr(tag, name) { return tag.attrs.filter(function (item) { return item.name === name; })[0] || null; }
		// the nodes of the expression an attribute holds: {page.a}, "@page.a" and "{page.a}" are one
		function valueOf(item) { return !item ? [] : item.kids.length === 1 && item.kids[0].open === "${" && /^["']\{/.test(rawOf(item)) && /\}["']$/.test(rawOf(item)) ? item.kids[0].kids : item.kids; }
		function rawOf(item) { return text.substring(item.s, item.e); }
		function idOf(tag) { return literal(valueOf(attr(tag, "$$id"))) || ""; }
		function lineOf(at) { return text.substring(0, at).split("\n").length; }
		function short(from, to) { return text.substring(from, to).replace(/\s+/g, " ").trim().substring(0, 160); }
		function lineText(at) { var stop = text.indexOf("\n", at); return short(text.lastIndexOf("\n", at - 1) + 1, stop < 0 ? text.length : stop); }
		function rule(at) { var line = lineOf(at); if (!rules[line]) { rules[line] = true; out.rules.push({ file: path, line: line, text: lineText(at) }); } }
		function around(node, test) { for (var tag = node.el; tag; tag = tag.el) if (test(tag)) return tag; return null; }
		function holderOf(node) { for (; node; node = node.parent) if (node.open === "attr" || node.open === "tag" || node.open === "expr" || node.open === "script") return node; return null; }
		function dotted(kids, index) { return !!kids[index] && kids[index].t === "p" && /^\??\.$/.test(kids[index].v); }
		tags.forEach(function (tag) { if (idOf(tag)) ids[idOf(tag)] = true; });
		Object.keys(flows).forEach(function (flow) { flows[flow].forEach(function (known) { if (known.kind === "answer") { names[known.name] = true; if (known.to) added[known.to] = true; } }); });
		// The blocks of Svelte, {#each rows as row}: the names they give are not followed inside them, and the parts of the page
		// they make, as the two sides of {#if}: [{ from, name, tests }], the name of a part beginning by the one that holds it
		(function blocks() {
			var open = [], count = 0;
			function named(scope, nodes) { nodes.forEach(function (node) { if (node.t === "id") scope.names[node.v] = true; if (node.kids) named(scope, node.kids); }); }
			function part(at) { sides.push({ from: at, name: open.map(function (scope) { return scope.part + "/"; }).join(""), tests: open.map(function (scope) { return scope.test; }) }); }
			source.nodes.forEach(function (node) {
				if (node.open !== "expr") return;
				var sign = text.charAt(node.s + 1), word = node.kids[0] && node.kids[0].v, last = open[open.length - 1], scope;
				if (sign === "#") {
					scope = { from: node.s, to: text.length, names: Object.create(null), part: ++count, test: [word === "if" ? node.kids : []] };
					var from = node.kids.filter(function (kid) { return kid.t === "id" && (word === "each" ? kid.v === "as" : word === "await" && /^(then|catch)$/.test(kid.v)); }).pop();
					if (from || word === "snippet") named(scope, node.kids.slice(from ? from.index + 1 : 1));
					scopes.push(scope);
					open.push(scope);
				} else if (sign === "/" && last) { last.to = node.e; open.pop(); }
				else if (sign === ":" && last) { last.part = ++count; if (word === "else" && node.kids.length > 1) last.test = last.test.concat([node.kids]); if (/^(then|catch)$/.test(word)) named(last, node.kids.slice(1)); }
				else if (sign === "@" && word === "const" && node.kids[1]) { scope = last || { from: node.s, to: text.length, names: Object.create(null) }; if (!last) scopes.push(scope); named(scope, [node.kids[1]]); return; }
				else return;
				part(node.e);
			});
		}());
		function hidden(name, at) { return scopes.some(function (scope) { return scope.names[name] && at >= scope.from && at < scope.to; }); }
		function partOf(at) { var part = { name: "", tests: [] }; sides.forEach(function (one) { if (one.from <= at) part = one; }); return part; }
		function freshId(name) {
			for (var rank = 1, id = name; ids[id]; id = name + "_" + rank) rank++;
			ids[id] = true;
			return id;
		}
		// labelIn, the control of label, gives dueIn
		function idLike(former, suffix) {
			var at = former.toLowerCase().indexOf(like.toLowerCase());
			var name = at < 0 ? field + suffix : former.substring(0, at) + (at ? field.charAt(0).toUpperCase() + field.substring(1) : field) + former.substring(at + like.length);
			return /^[A-Za-z_][\w]*$/.test(name) ? name : field + suffix;
		}
		function quoted(value) { return "\"" + String(value).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/\{/g, "&#123;") + "\""; }

		// the chain a list of nodes is, whole: page.orders.items
		function chainOf(nodes) {
			if (!nodes.length) return null;
			var lead = dotted(nodes, 0) ? 1 : 0, chain = source.chainEnd(nodes, nodes.length - 1);
			return chain.parts.length && chain.start === lead ? (lead ? [""] : []).concat(chain.parts) : null;
		}
		// the chain that ends at a name
		function chainAt(node) {
			var kids = node.parent.kids, chain = source.chainEnd(kids, node.index);
			return { parts: (chain.start === 1 && dotted(kids, 0) ? [""] : []).concat(chain.parts), start: chain.start === 1 && dotted(kids, 0) ? 0 : chain.start };
		}

		// what each variable of the page is given: the answer of a call, another variable, a derived value
		var given = Object.create(null), states = Object.create(null), calls = [];
		function give(key, value) { (given[key] || (given[key] = [])).push(value); }
		function flowOf(tag) {
			var name = literal(valueOf(attr(tag, "requestable"))) || literal(valueOf(attr(tag, "sequence"))) || "", parts = name.split(".");
			return parts.length === 1 ? name : parts.length === 2 && (!parts[0] || parts[0] === request.project) ? parts[1] : "";
		}
		tags.forEach(function (tag) {
			if (tag.name === "CallSequence") {
				var target = attr(tag, "$$out"), to = target && (literal(valueOf(target)) || (chainOf(valueOf(target)) || []).join("."));
				calls.push({ tag: tag, flow: flowOf(tag) });
				if (to) give(to.replace(/^@/, ""), { flow: flowOf(tag), path: [] });
			} else if (tag.name === "State" && root) states[idOf(tag)] = tag;
			else if (tag.name === "Derived" && root) give(root + "." + idOf(tag), { nodes: valueOf(attr(tag, "value")), derived: true });
			else if (tag.name === "SetValue") {
				var set = literal(valueOf(attr(tag, "target"))), chain = set && chainOf(valueOf(attr(tag, "value")));
				if (chain && chain[0] !== "event") give(set.replace(/^@/, ""), { nodes: valueOf(attr(tag, "value")) });
				// an empty value only waits for the answer; another one is not the answer of a Flow
				else if (set && !isEmpty(valueOf(attr(tag, "value")))) give(set.replace(/^@/, ""), { flow: "", path: [] });
			}
		});

		// "", null, {} or { items: [] }: nothing that has the name of the other field
		function isEmpty(nodes) {
			return nodes.every(function (node) {
				return node.kids ? /^[\[{]$/.test(node.open) && isEmpty(node.kids) : node.t === "str" && !names[node.v] || node.t === "num" || node.t === "p" && /^[:,]$/.test(node.v) || node.t === "id" && !names[node.v];
			});
		}
		// Where the value of a chain comes from: [{ flow, path, reason }], none when the page does not say
		function trace(parts, node, depth) {
			parts = parts.filter(function (part) { return part !== "[]"; });
			if (depth > 6 || !parts.length || parts.indexOf("()") >= 0) return [];
			// @.orders_list.items is the last answer of a call
			if (parts[0] === "") return [{ flow: parts[1], path: parts.slice(2) }];
			var loop = parts[0] !== root && loopOf(parts[0], node);
			if (loop) return deeper(trace(chainOf(loop.nodes) || [], loop.tag, depth + 1), parts.slice(1));
			for (var length = parts.length; length > 0; length--) {
				var values = given[parts.slice(0, length).join(".")];
				if (values) return values.reduce(function (all, value) {
					var from = value.nodes ? value.derived ? derived(value.nodes, depth + 1) : trace(chainOf(value.nodes) || [], value.nodes[0], depth + 1) : [value];
					// a value the page does not follow is one more place it comes from
					return all.concat(deeper(from.length ? from : [{ flow: "", path: [] }], parts.slice(length)));
				}, []);
			}
			return [];
		}
		function deeper(found, rest) { return found.map(function (one) { return { flow: one.flow, path: one.path.concat(rest), reason: one.reason }; }); }
		// the rows of a derived value: (page.a.items || []).map((row) => ({ ...row, more })) keeps the fields of the rows
		function derived(nodes, depth) {
			var found = [], reason = sameRows(nodes) ? "" : "The rows are computed.";
			(function walk(list) {
				list.forEach(function (node, index) {
					// what a function given to the rows reads is no row
					if (node.kids && !(node.open === "(" && dotted(list, index - 2))) walk(node.kids);
					if (node.t !== "id" || node.v !== root || dotted(node.parent.kids, node.index - 1)) return;
					var kids = node.parent.kids, last = node.index;
					while (dotted(kids, last + 1) && kids[last + 2] && kids[last + 2].t === "id" && !(kids[last + 3] && kids[last + 3].open === "(")) last += 2;
					trace(source.chainEnd(kids, last).parts, node, depth).forEach(function (one) {
						if (!found.some(function (other) { return other.flow === one.flow && other.path.join(".") === one.path.join("."); })) found.push(one);
					});
				});
			}(nodes));
			return found.map(function (one) { return { flow: one.flow, path: one.path, reason: reason || (found.length > 1 ? "The rows come from several places." : one.reason) }; });
		}
		// whether an expression gives the rows of one chain with their fields: (page.a.items || []).filter(…).map((row) => ({ ...row, more }))
		function sameRows(list) {
			var end = list.length;
			if (end > 3 && list[end - 1].open === "[" && !list[end - 1].kids.length && /^[|?]$/.test(list[end - 2].v) && list[end - 3].v === list[end - 2].v) end -= 3;
			var at = 1;
			if (!end || list[0].open === "(" && !sameRows(list[0].kids) || list[0].open !== "(" && list[0].v !== root) return false;
			while (at < end) {
				if (!dotted(list, at) || !list[at + 1] || list[at + 1].t !== "id") return false;
				var called = at + 2 < end && list[at + 2].open === "(" ? list[at + 2] : null;
				if (called && !SAME_ROWS.test(list[at + 1].v)) return false;
				if (called && list[at + 1].v === "map" && !/^\s*\(?\s*([\w$]+)\s*(,\s*[\w$]+\s*)?\)?\s*=>\s*\(\s*\{\s*\.\.\.\1\b/.test(text.substring(called.s + 1, called.e))) return false;
				// ({ ...row, due: … }) gives its own value to the field
				var made = called && list[at + 1].v === "map" && called.kids[called.kids.length - 1].kids && called.kids[called.kids.length - 1].kids[0];
				if (made && (made.open !== "{" || made.kids.filter(function (kid) { return kid.v === "..."; }).length > 1 || entries(made).some(function (entry) { return entry.name === field || names[entry.name] || added[entry.name]; }))) return false;
				at += called ? 3 : 2;
			}
			return true;
		}
		// the rows a name goes through: the context of a ForEach, the row of a table
		function loopOf(name, node) {
			if (node && hidden(name, node.s)) return { nodes: [], tag: null };
			for (var tag = node && holderOf(node), first = true; tag; tag = tag.el, first = false) {
				if (tag.open !== "tag") { if (tag.open !== "attr") continue; }
				else if (tag.name === "ForEach" && !(first && node.parent === tag) && (literal(valueOf(attr(tag, "context"))) || "item") === name) return { nodes: valueOf(attr(tag, "source")), tag: tag.el || tag };
				else if (name === "row" && TABLES.test(tag.name) && attr(tag, "source")) return { nodes: valueOf(attr(tag, "source")), tag: tag.el || tag };
			}
			return null;
		}
		// the answer of a Flow that shows the other field, at the end of a trace: { answer, reason }, null when none does
		function answerOf(found, name) {
			var matches = [], elsewhere = false;
			found.forEach(function (one) {
				var count = matches.length;
				(flows[one.flow] || []).forEach(function (known) {
					if (known.kind !== "answer" || known.name !== one.path[one.path.length - 1] || name && known.name !== name) return;
					if (known.path && known.path.join(".") !== one.path.join(".")) return;
					matches.push({ answer: known, reason: one.reason || (known.path ? "" : "The place of this value in the answer of " + one.flow + " is not known.") });
				});
				elsewhere = elsewhere || matches.length === count;
			});
			if (!matches.length) return null;
			var other = matches.some(function (match) { return match.answer.to !== matches[0].answer.to; }) || elsewhere;
			var needs = [], reason = other ? "This value also comes from elsewhere." : "", closed = "";
			matches.forEach(function (match) {
				if (match.answer.needs && needs.indexOf(match.answer.needs) < 0) needs.push(match.answer.needs);
				if (!match.answer.to) closed = match.answer.reason || "The Flow does not answer this field.";
				reason = reason || match.reason || (match.answer.sure ? "" : "Its Flow is not sure either: " + match.answer.reason);
			});
			return { to: matches[0].answer.to, needs: needs, reason: reason, closed: closed };
		}

		function indentOf(at) { var before = text.substring(text.lastIndexOf("\n", at - 1) + 1, at); return /^\s*$/.test(before) ? before : null; }
		// a new element after another one
		function after(tag, code) {
			var stop = text.indexOf("\n", tag.end), indent = /^\s*$/.test(text.substring(tag.end, stop < 0 ? text.length : stop)) ? indentOf(tag.s) : null;
			return { line: lineOf(tag.s), like: short(tag.s, tag.e), text: code, into: tag.s, edits: [{ at: tag.end, text: indent === null ? code : eol + indent + code }] };
		}
		// a new item of a list, or a new entry of an object, after another one
		function afterItem(first, last, code, into) {
			var indent = indentOf(first.s);
			return { line: lineOf(first.s), like: short(first.s, last.e), text: code, into: into, edits: [{ at: last.e, text: "," + (indent === null ? " " : eol + indent) + code }] };
		}
		function add(place, node, reasons, lines, needs) {
			reasons = reasons.filter(Boolean);
			if (lines && request.hidden) reasons.push("Some roles do not see this field.");
			var change = { file: path, place: place, line: lineOf(node.s), name: like, like: node.open === "tag" ? short(node.s, node.e) : lineText(node.s), sure: !reasons.length && !!lines, lines: [], writes: [], needs: lines ? needs || [] : [] };
			if (!change.sure) change.reason = reasons[0];
			(lines || []).forEach(function (line) {
				change.lines.push({ line: line.line, like: line.like, text: line.text });
				change.writes.push({ into: line.into, edits: line.edits });
			});
			change.id = [path, place, node.s].concat(change.lines.map(function (line) { return line.text; })).join("|");
			if (!out.changes.some(function (other) { return other.id === change.id; })) out.changes.push(change);
		}
		// an element shown only when the other field has a value
		function conditions(tag) {
			return around(tag, function (item) { return item.name === "If" && reads(valueOf(attr(item, "test")), like).length > 0; }) ? "It is shown only when '" + like + "' has a value." : "";
		}
		function reads(nodes, name) {
			var found = [];
			(function walk(list) { list.forEach(function (node) { if (node.kids) walk(node.kids); if (node.t === "id" && node.v === name && dotted(node.parent.kids, node.index - 1)) found.push(node); }); }(nodes));
			return found;
		}

		// ---- the inputs the page fills
		var done = [], forms = Object.create(null);
		// a control and the variable of the page it keeps
		function controlsOf(state) {
			return tags.filter(function (tag) {
				if (!CONTROLS.test(tag.name)) return false;
				return tag.attrs.some(function (item) {
					var chain = /^(bind:value|bind:checked|value|checked)$/.test(item.name) && chainOf(valueOf(item));
					return chain && chain.join(".") === state;
				});
			});
		}
		// the control of the type of the field, or why there is none
		function controlCode(id, state) {
			var type = request.type, bind = " bind:value={" + state + "}", head = " $$id=\"" + id + "\" label=" + quoted(label);
			if (request.relation) return { reason: "Its choices are records of " + (request.relation.entity || "another entity") + ": add a Select and its list by hand." };
			if (type === "boolean") return { code: "<Checkbox" + head + " bind:checked={" + state + "} />", type: "boolean", empty: "false" };
			if (type === "enum") {
				var options = (request.values || []).map(function (item) { return typeof item === "object" ? item : { value: item }; }).map(function (item) { return "{ value: " + JSON.stringify(String(item.value)) + ", label: " + JSON.stringify(String(item.label || item.value)) + " }"; });
				return { code: "<Select" + head + " options={[" + options.join(", ") + "]}" + bind + " />" };
			}
			if (type === "text") return { code: "<Textarea" + head + bind + " />" };
			// a number stays the exact text the entity takes
			var input = { date: " type=\"date\"", timestamp: " type=\"datetime-local\"", int64: " inputMode=\"numeric\"", decimal: " inputMode=\"decimal\"" }[type] || "";
			return { code: "<Input" + head + input + bind + " />" };
		}
		// { state, lines, reason }: the variable and the control beside those of the other field; read once for all its calls
		function formOf(state, call) {
			if (forms[state]) return forms[state];
			var parts = state.split("."), form = forms[state] = { lines: [], to: parts.slice(0, -1).concat([field]).join("."), needs: [], reason: "", closed: "" }, controls = controlsOf(state);
			var owner = parts[0] === root && states[parts[1]], known = parts.length === 2 ? states[field] : null;
			if (!root || !owner || parts.length > 3) { form.closed = "The value sent does not come from a field of a form of this page."; return form; }
			if (!controls.length) { form.closed = "No control of this page fills '" + state + "'."; return form; }
			if (controls.length > 1) form.reason = "Several controls fill '" + state + "'.";
			var control = controls[0], object = parts.length === 3 && valueOf(attr(owner, "value"))[0], entry = object && object.open === "{" && entryOf(object, parts[2]);
			if (object && object.open === "{" && entryOf(object, field)) known = owner;
			if (known) {
				// a control was added by hand: only the value is not sent
				if (!controlsOf(form.to).length) form.closed = "Another variable of the page has this name.";
				return form;
			}
			// the name of the variable is free in the page
			var stateId = parts.length === 2 ? freshId(field) : "";
			if (stateId) form.to = root + "." + stateId;
			var made = controlCode(freshId(idLike(idOf(control), "Input")), form.to), empty = made.empty || "\"\"";
			if (!made.code) { form.closed = made.reason; return form; }
			if (parts.length === 2) form.lines.push(after(owner, "<State $$id=\"" + stateId + "\" type=\"" + (made.type || "string") + "\" value=" + (made.empty ? "{" + empty + "}" : empty) + " />"));
			else if (entry) form.lines.push(afterItem(entry.key, entry.value[entry.value.length - 1], field + ": " + empty, object.s));
			form.lines.push(after(control, made.code));
			done.push(owner);
			tags.forEach(function (tag) {
				if (controls.indexOf(tag) >= 0) {
					if (tag.attrs.some(function (item) { return CHECKS.test(item.name); })) rule(tag.s);
					done.push(tag);
					return;
				}
				if (tag.name !== "SetValue" || (literal(valueOf(attr(tag, "target"))) || "").replace(/^@/, "") !== state) return;
				var value = attr(tag, "value"), chain = chainOf(valueOf(value)), found = chain && answerOf(trace(chain, value, 0)), code = "";
				if (chain && chain[0] === "event" && around(tag, function (item) { return controls.indexOf(item) >= 0; })) { done.push(tag); return; }
				// the variable is emptied, or filled with the record to change
				if (value && literal(valueOf(value)) === "" || value && /^\{\s*false\s*\}$/.test(rawOf(value))) code = made.empty ? "{" + empty + "}" : empty;
				else if (found && found.to && !found.closed) {
					code = quoted("@" + chain.slice(0, -1).concat([found.to]).join("."));
					form.needs = form.needs.concat(found.needs);
					form.reason = form.reason || found.reason;
				}
				if (!code) { rule(tag.s); done.push(tag); return; }
				form.lines.push(after(tag, "<SetValue $$id=\"" + freshId(idLike(idOf(tag), "Set")) + "\" target=\"" + form.to + "\" value=" + code + " />"));
				done.push(tag);
			});
			form.reason = form.reason || conditions(control);
			return form;
		}
		calls.forEach(function (call) {
			var inputs = (flows[call.flow] || []).filter(function (known) { return known.kind === "input"; });
			var sent = tags.filter(function (tag) { return tag.name === "Variable" && around(tag, function (item) { return item.name === "CallSequence"; }) === call.tag; });
			function named(name) { return sent.filter(function (tag) { return literal(valueOf(attr(tag, "name"))) === name; })[0]; }
			inputs.forEach(function (input) {
				var variable = named(input.name), item = variable && attr(variable, "value");
				if (!variable) return;
				done.push(variable);
				if (request.given || input.to && named(input.to)) return;
				var chains = reads(valueOf(item), input.name).concat(reads(valueOf(item), like)).map(function (node) { return chainAt(node).parts.join("."); }), whole = chainOf(valueOf(item));
				if (whole && !chains.length) chains = [whole.join(".")];
				var state = chains.filter(function (chain, index) { return chains.indexOf(chain) === index; });
				var form = state.length === 1 ? formOf(state[0], call) : { closed: "The value sent does not come from a field of a form of this page." };
				var closed = !input.to ? input.reason || "The Flow does not take this field." : form.closed;
				if (closed) { add("form", variable, [closed], null); return; }
				add("form", variable, [form.reason, input.sure ? "" : "Its Flow is not sure either: " + input.reason],
					form.lines.concat([after(variable, "<Variable name=\"" + input.to + "\" value=" + quoted("@" + form.to) + " />")]), (input.needs ? [input.needs] : []).concat(form.needs));
			});
		});
		Object.keys(forms).forEach(function (state) {
			// a button that waits for the other value, a text that repeats it: told
			source.nodes.forEach(function (node) {
				if (node.t !== "id" || node.v !== state.split(".").pop() || !dotted(node.parent.kids, node.index - 1) || chainAt(node).parts.join(".") !== state) return;
				var holder = holderOf(node);
				if (holder && holder.open === "attr" && done.indexOf(holder.el) >= 0) return;
				rule(node.s);
			});
		});

		// ---- the values the page shows
		function shownBeside(tag, chain, to) {
			// the new field is read beside already
			return source.nodes.some(function (node) {
				if (node.t !== "id" || node.v !== to || !dotted(node.parent.kids, node.index - 1)) return false;
				var holder = holderOf(node);
				if (!holder || holder.open !== "attr" || !SHOWN.test(holder.name) || LOGIC.test(holder.el.name) ) return false;
				// or only when it has a value
				var shown = chain.slice(0, -1).concat([to]).join(".");
				function waits(test) { return reads(test, to).some(function (read) { return chainAt(read).parts.join(".") === shown; }); }
				var here = partOf(tag.s), there = partOf(holder.el.s), above = holder.el.el;
				if (there.name.indexOf(here.name) !== 0 || !there.tests.slice(here.tests.length).every(function (tests) { return tests.every(waits); })) return false;
				while (above && above !== tag.el && (/^(Then|Else)$/.test(above.name) || above.name === "If" && waits(valueOf(attr(above, "test"))))) above = above.el;
				return above === tag.el && chainAt(node).parts.join(".") === shown;
			});
		}
		// "Label: " + value, or the value alone, as the attribute has it: [before, after] with the new label, else null.
		// A field without a value leaves its label alone
		function sentence(raw, from, to) {
			var before = raw.substring(0, from), end = raw.substring(to), words = /^(\{\s*(["'])|\{\s*(`)|(["']))([^"'`{}$\\]*)(\2\s*\+\s*|\$\{\s*|\{\s*)$/.exec(before);
			if (/^(\{\s*|["']@|["']\{\s*)$/.test(before) && /^(\s*\}|\s*\}["']|["'])$/.test(end)) return [before, end];
			if (!words || !/^(\s*\}|\s*\}["']|\s*\}`\s*\})$/.test(end)) return null;
			var named = /^(.*?)(\s*[:=–—-]?\s*)$/.exec(words[5]), shown = /[^\s:=–—-]/.test(named[1]) ? label.replace(/["'`{}\\]/g, "") + named[2] : words[5];
			return /\+/.test(words[6]) ? [before.substring(0, words[1].length) + shown + words[6] + "(", " ?? \"\")" + end] : [before.substring(0, words[1].length) + shown + words[6], (/^\{/.test(raw) ? " ?? \"\"" : " ?? ''") + end];
		}
		var asked = false;
		calls.forEach(function (call) { asked = asked || (flows[call.flow] || []).some(function (known) { return known.kind === "answer"; }); });
		var shown = [];
		source.nodes.forEach(function (node) {
			// order["label"]
			if (node.t === "str" && names[node.v] && node.parent.open === "[" && node.parent.kids.length === 1 && node.parent.index > 0) {
				var inside = holderOf(node), beside = node.parent.parent.kids, read = source.chainEnd(beside, node.parent.index - (beside[node.parent.index - 1].v === "?." ? 2 : 1)).parts;
				if (read.length && answerOf(trace(read.concat([node.v]), node, 0), node.v)) add("text", inside && inside.el || node, ["This value is read in a way the Studio does not write: add it by hand."], null);
				return;
			}
			if (node.t !== "id" || !names[node.v] || !node.parent || !dotted(node.parent.kids, node.index - 1)) return;
			var chain = chainAt(node), holder = holderOf(node), tag = holder && (holder.open === "attr" ? holder.el : holder.el || holder), found = trace(chain.parts, node, 0), match = answerOf(found, node.v);
			if (holder && holder.open === "attr" && done.indexOf(tag) >= 0) return;
			if (!match) {
				// the record of a loop or of a component this page does not say
				if (!asked || node.v !== like || found.some(function (one) { return one.flow; }) || chain.parts[0] === root || /^(event|route|app|)$/.test(chain.parts[0])) return;
				if (LOGIC.test(tag.name)) rule(node.s);
				else add("text", holder && holder.open === "attr" ? tag : node, ["Where this value comes from is not followed."], null);
				return;
			}
			if (holder.open !== "attr") { add("text", node, ["This part of the page is written in Svelte: add it by hand."], null); return; }
			if (LOGIC.test(tag.name) || !SHOWN.test(holder.name)) { rule(node.s); return; }
			if (match.to && shownBeside(tag, chain.parts, match.to)) return;
			var raw = rawOf(holder), start = node.parent.kids[chain.start].s - holder.s, parts = sentence(raw, start, node.e - holder.s);
			if (!parts) { add("text", tag, ["This text puts several values together: add it by hand."], null); return; }
			if (tag.name !== "Text" || holder.name !== "text" || tag.end !== tag.e) { add("text", tag, ["The Studio adds a Text or a column, not a " + tag.name + "."], null); return; }
			if (match.closed) { add("text", tag, [match.closed], null); return; }
			// two texts of the same record side by side take the new one once
			var once = [tag.el && tag.el.s, partOf(tag.s).name, chain.parts.slice(0, -1).join("."), match.to].join("|");
			if (shown.indexOf(once) >= 0) return;
			shown.push(once);
			// the look of the text is kept, not a format made for the other value
			var code = "<Text $$id=\"" + freshId(idLike(idOf(tag), "Text")) + "\"" + tag.attrs.filter(function (item) { return /^(variant|class|style|tone|align|locale)$/.test(item.name) && /^["']/.test(rawOf(item)); })
				.map(function (item) { return " " + item.name + "=" + rawOf(item); }).join("");
			code += " text=" + parts[0] + raw.substring(start, node.s - holder.s) + match.to + parts[1] + ({ date: " format=\"date\"", timestamp: " format=\"datetime\"" }[request.type] || "") + " />";
			add("text", tag, [match.reason, conditions(tag)], [after(tag, code)], match.needs);
		});

		// ---- the columns of a table, the fields of a component of the entity
		var ENTITY = /^Entity(Table|Form|View)$/;
		// the entity of another project can have the same name, without the new field: null when its project is computed
		function ownedBy(name, project) {
			var target = project ? literal(project) : "";
			return !target ? name === request.entity && target === null ? null : name : target === request.project ? name : "";
		}
		function ownerOf(node, tag) {
			for (var at = node.parent; at && at.open !== "attr"; at = at.parent) if (at.open === "{" && entryOf(at, "entity")) return ownedBy(literal(entryOf(at, "entity").value), entryOf(at, "targetProject") && entryOf(at, "targetProject").value);
			var own = attr(tag, "entity"), project = attr(tag, "targetProject");
			return own ? ownedBy(literal(valueOf(own)), project && valueOf(project)) : undefined;
		}
		// the list of columns or fields that holds an item
		function listOf(item) {
			var list = item.parent, above = list && list.open === "[" && list.parent;
			if (!above) return null;
			var name = above.open === "attr" ? above.name : above.open === "{" ? (entries(above).filter(function (entry) { return entry.value.indexOf(list) >= 0; })[0] || {}).name : "";
			return LISTS.test(name) ? list : null;
		}
		// an item of its list by itself, and not a side of a condition
		function alone(item) {
			var kids = item.parent.kids, before = kids[item.index - 1], next = kids[item.index + 1];
			return (!before || before.t === "p" && before.v === ",") && (!next || next.t === "p" && next.v === ",");
		}
		// the format of the dates beside, else the one of the type; a component of the entity knows the type by itself
		function formatOf(list, tag) {
			var pattern = "";
			if (tag.name === "Table") return "";
			if (/^(date|timestamp)$/.test(request.type)) {
				list.kids.forEach(function (item) { var format = item.open === "{" && entryOf(item, "format"), shown = format && literal(format.value); if (!pattern && /d/.test(shown) && /M/.test(shown) && (request.type === "timestamp") === /H/.test(shown)) pattern = shown; });
				return pattern || (ENTITY.test(tag.name) ? "" : request.type === "date" ? "date" : "datetime");
			}
			if (ENTITY.test(tag.name)) return "";
			return { int64: "number", decimal: "number", boolean: "boolean" }[request.type] || "";
		}
		// what a column shows: its path, else its key
		function shownBy(object) { return ["path", "field", "key", "name"].map(function (name) { return entryOf(object, name); }).filter(Boolean)[0] || null; }
		function nameOf(item) { return item.t === "str" ? item.v : item.open === "{" && shownBy(item) ? literal(shownBy(item).value) : null; }
		var filled = [];
		source.nodes.forEach(function (node) {
			if (node.t !== "str") return;
			var holder = holderOf(node), tag = holder && holder.open === "attr" && holder.el;
			if (!tag) return;
			var object = node.parent.open === "{" && shownBy(node.parent) && shownBy(node.parent).value[0] === node ? node.parent : null;
			// "label" + "Short" is another name
			if (object && shownBy(object).value.length > 1) return;
			var owner = ownerOf(node, tag), list = listOf(object || node), match = null, name = field;
			if (owner === undefined) {
				if (!TABLES.test(tag.name) || holder.name !== "columns") return;
				var found = trace((chainOf(valueOf(attr(tag, "source"))) || []), tag, 0), way = node.v.split(".");
				if (node.v.indexOf("{") >= 0) {
					// template: "{label} — {amount}"
					var inside = Object.keys(names).filter(function (one) { return node.v.indexOf("{" + one + "}") >= 0 && answerOf(deeper(found, [one]), one); });
					if (inside.length) add("column", node, ["This column puts several values together: add it by hand."], null);
					return;
				}
				match = object && answerOf(deeper(found, way), way[way.length - 1]);
				if (!match) return;
				if (match.closed) { add("column", node, [match.closed], null); return; }
				name = way.slice(0, -1).concat([match.to]).join(".");
			} else {
				if (owner === null && node.v === like && list) add("column", object || node, ["The project of this entity is computed: add it by hand."], null);
				if (owner !== request.entity || node.v !== like) return;
				if (!list) { if (ENTITY.test(tag.name)) rule(node.s); return; }
				if (request.given && tag.name === "EntityForm") return;
				match = { needs: [], reason: "" };
			}
			if (!list || list.kids.some(function (item) { return nameOf(item) === name; }) || filled.some(function (one) { return one.list === list && one.name === name; })) return;
			filled.push({ list: list, name: name });
			if (!alone(object || node)) { add("column", object || node, ["This list is computed: add it by hand."], null); return; }
			if (list.kids.some(function (item) { var key = item.open === "{" && entryOf(item, "key"); return key && literal(key.value) === name; })) { add("column", object || node, ["Another column has this key."], null); return; }
			var code = JSON.stringify(name), format = formatOf(list, tag);
			if (object) {
				code = "{ " + entries(object).filter(function (entry) { return /^(path|key|field|name|label|header)$/.test(entry.name); }).map(function (entry) {
					return entry.name + ": " + JSON.stringify(/^(label|header)$/.test(entry.name) ? label : name);
				}).concat(format ? ["format: " + JSON.stringify(format)] : []).join(", ") + " }";
			}
			add("column", object || node, [match.reason, conditions(tag)], [afterItem(object || node, object || node, code, (object || node).s)], match.needs);
		});
		tags.forEach(function (tag) {
			// the columns of a table prepared elsewhere
			var columns = TABLES.test(tag.name) && attr(tag, "columns"), value = columns && valueOf(columns);
			if (!columns || value.length === 1 && value[0].open === "[") return;
			var rows = trace((chainOf(valueOf(attr(tag, "source"))) || []), tag, 0);
			if (Object.keys(names).some(function (name) { return answerOf(deeper(rows, [name]), name); })) add("column", tag, ["The columns of this table are prepared elsewhere: add this one by hand."], null);
		});
		tags.forEach(function (tag) {
			if (!ENTITY.test(tag.name) || literal(valueOf(attr(tag, "entity"))) !== request.entity || attr(tag, "columns") || attr(tag, "fields") || attr(tag, "sections")) return;
			out.whole.push({ file: path, line: lineOf(tag.s), text: short(tag.s, tag.e) });
		});
		out.changes.sort(function (a, b) { return a.line - b.line; });
		return out;
	}

	return { propose: propose };
}());
