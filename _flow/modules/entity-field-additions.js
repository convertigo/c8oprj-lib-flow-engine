(function () {
	// The lines that add a field of the entity model to a Flow, beside another field of its entity: { file, changes, whole, rules, carried }
	//  - changes: one for each value saved, with the input it comes from, and for each object of the answer that has the other
	//    field and not this one: { id, file, place, name, sure, reason, lines: [{ line, like, text }], edits };
	//    no line when none can be written: the reason says why;
	//  - whole: the places where the record goes as a whole, which need nothing;
	//  - rules: what the Flow checks or does with the other field, told and never copied.
	//  - carried: the inputs that give the other field and the places of the answer that show it, for the pages that use
	//    them: { kind: "input" | "answer", path (its names in the answer, null when nothing says them), name, to (the name
	//    of the new field there, "" without one), needs (the change that adds it, null when it is there), sure, reason }.
	// The places come from entity-field-places.js. The source is read as text, never executed.
	var RECORD = /^(values|labels|key)$/;

	// request: text, path, project, entity, entities, field, like, type (of the field in the model), hidden (from some
	// roles), given (by the server: never sent by a caller)
	function propose(request, places, usages) {
		var text = String(request.text), path = String(request.path), field = request.field, like = request.like;
		var out = { file: path, changes: [], whole: [], rules: [], carried: [] }, source = null, found = [], there = Object.create(null);
		if (text.indexOf(like) < 0 && !/\bentity\b/.test(text)) return out;
		function read(name, told) {
			places.analyze({ text: text, path: path, project: request.project, entity: request.entity, entities: request.entities, field: name, told: told }, usages);
		}
		read(like, function (place, node, opened) { source = opened; found.push({ place: place, node: node }); });
		if (!found.some(function (one) { return one.place.state === "present"; })) return out;
		// where the field is already; a value of another kind that has its name is told below
		var saved = "";
		read(field, function (place, node) {
			// the input told after a value saved is the one it comes from
			if (place.place === "input" && place.state === "present" && saved) there[saved] = place.name;
			saved = "";
			var holder = node && place.state === "present" && !place.whole && holderOf(node);
			if (holder && (place.sure || place.place !== "response" || recordReads(valueOf(holder), field).length)) {
				saved = place.place === "save" ? "save " + holder.key : "";
				there[place.place + " " + holder.key] = saved ? "" : place.name || field;
			}
		});

		// what holds a place: an object, or a variable given its fields one by one
		function holderOf(node) {
			if (node.parent && node.parent.open === "{" && source.entries(node.parent).some(function (entry) { return entry.key === node; })) {
				return { key: "{" + node.parent.s, object: node.parent, entry: source.entries(node.parent).filter(function (entry) { return entry.key === node; })[0] };
			}
			var kids = node.parent.kids, chain = source.chainEnd(kids, node.index);
			return { key: source.textOf(chain.parts.slice(0, -1)), kids: kids, node: node, start: chain.start };
		}
		var eol = text.indexOf("\r\n") >= 0 ? "\r\n" : "\n";
		function lineOf(at) { return text.substring(0, at).split("\n").length; }
		function lineText(at) {
			var start = text.lastIndexOf("\n", at - 1) + 1, stop = text.indexOf("\n", at);
			return text.substring(start, stop < 0 ? text.length : stop);
		}
		// the rest of a line when it holds nothing more than a sign and a comment, else null
		function restOf(at, sign) {
			var stop = text.indexOf("\n", at), rest = text.substring(at, stop < 0 ? text.length : stop).replace(/\r$/, "");
			var parts = new RegExp("^\\s*(" + sign + "?)\\s*(//.*|/\\*[^*]*\\*/\\s*)?$").exec(rest);
			return parts ? { sign: !!parts[1], comment: !!parts[2], end: at + rest.length } : null;
		}
		function indentOf(at) {
			var before = text.substring(text.lastIndexOf("\n", at - 1) + 1, at);
			return /^\s*$/.test(before) ? before : null;
		}
		// { label: … } takes the new entry after the one it is like
		function besideEntry(entry, code) {
			var last = entry.value[entry.value.length - 1] || entry.key, indent = indentOf(entry.key.s), rest = indent === null ? null : restOf(last.e, ",");
			var name = entry.key.t === "str" ? text.charAt(entry.key.s) + field + text.charAt(entry.key.s) : field, edits;
			code = name + ": " + code;
			if (!rest) edits = [{ at: last.e, text: ", " + code }];
			else if (rest.sign) edits = [{ at: rest.end, text: eol + indent + code + "," }];
			else if (rest.comment) edits = [{ at: last.e, text: "," }, { at: rest.end, text: eol + indent + code }];
			else edits = [{ at: last.e, text: "," + eol + indent + code }];
			return { line: lineOf(entry.key.s), like: text.substring(entry.key.s, last.e).replace(/\s+/g, " ").substring(0, 160), text: code, into: entry.key.parent.s, edits: edits };
		}
		// result.label = … takes the new statement after it
		function besideStatement(holder, code) {
			var kids = holder.kids, before = kids[holder.start - 1], end = holder.node.index + 2;
			// the only statement of an "if" stays alone
			if (holder.node.t !== "id" || before && !source.endsStatement(kids, holder.start, -1) && !(before.t === "p" && before.v === ";")) return null;
			if (before && (before.t === "id" || before.open === "(" && kids[before.index - 1] && /^(if|for|while)$/.test(kids[before.index - 1].v))) return null;
			while (kids[end + 1] && !source.endsStatement(kids, end + 1, holder.node.index + 2)) end++;
			var first = kids[holder.start].s, last = kids[end].e, indent = indentOf(first), rest = indent === null ? null : restOf(last, ";");
			code = text.substring(first, holder.node.s) + field + " = " + code;
			return { line: lineOf(first), like: text.substring(first, last).replace(/\s+/g, " ").substring(0, 160), text: code, into: first,
				edits: [rest ? { at: rest.end, text: eol + indent + code + (rest.sign ? ";" : "") } : { at: last, text: "; " + code }] };
		}
		function beside(holder, code) { return holder.object ? besideEntry(holder.entry, code) : besideStatement(holder, code); }
		function valueOf(holder) {
			if (holder.entry) return holder.entry.value;
			var given = source.assigned[holder.key + "." + holder.node.v] || [];
			return given.filter(function (value) { return value[0] && value[0].parent === holder.node.parent && value[0].index === holder.node.index + 2; })[0] || [];
		}
		function walk(nodes, visit) { nodes.forEach(function (node) { visit(node); if (node.kids) walk(node.kids, visit); }); }
		// the reads of the other field in an expression, as they are for this one: local.row.values.deliveryDate
		function recordReads(value, name) {
			var reads = [];
			walk(value, function (node) {
				if (node.t !== "id" || node.v !== (name || like) || !node.parent) return;
				var kids = node.parent.kids, chain = source.chainEnd(kids, node.index), kind = kids[node.index - 2];
				if (chain.parts.length < 3 || !kind || !RECORD.test(kind.v)) return;
				var read = text.substring(kids[chain.start].s, kind.s) + "values" + text.substring(kind.e, node.s) + field;
				if (reads.indexOf(read) < 0) reads.push(read);
			});
			return reads;
		}
		function given(value) { var chain = value.length && source.chainOf(value); return chain ? source.assigned[source.textOf(chain)] || [] : []; }
		// the value is read inside an object the caller sends: input.values.label, v.label. { from, to } for this field
		function insideRead(value) {
			var reads = [];
			walk(value, function (node) {
				if (node.t !== "id" || node.v !== like || !node.parent) return;
				var kids = node.parent.kids, chain = source.chainEnd(kids, node.index);
				if (chain.parts.length < 2 || source.textOf(chain.parts.slice(0, -1)) === "input" || source.assigned[source.textOf(chain.parts)]) return;
				var to = text.substring(kids[chain.start].s, node.s) + field;
				if (!reads.some(function (read) { return read.to === to; })) reads.push({ from: source.textOf(chain.parts), to: to });
			});
			return reads.length === 1 ? reads[0] : null;
		}
		function typeName(asked) {
			if (asked === "any" || !request.type) return "any";
			// the entities take and give exact numbers as texts; an input of type number does not say that a field was emptied
			return request.type === "boolean" ? "boolean" : "string";
		}
		// an input or an output the header of the Flow declares, with its type and none of the rules of the other one
		var declarations = Object.create(null);
		function declared(entry) {
			// two values saved from two inputs show, and write, one line for the new input
			var known = declarations[entry.key.parent.s];
			if (known) return known;
			var short = entry.value.length === 1 && entry.value[0].t === "str", type = short ? entry.value[0] : entry.value[0] && entry.value[0].open === "{" && source.entryOf(entry.value[0], "type");
			var name = typeName(short ? type.v : type ? source.literal(type.value) : "any");
			return declarations[entry.key.parent.s] = besideEntry(entry, short ? JSON.stringify(name) : "{ type: " + JSON.stringify(name) + " }");
		}

		var rules = Object.create(null);
		function rule(line, told) { if (!rules[line]) { rules[line] = true; out.rules.push({ file: path, line: line, text: told.trim().substring(0, 160) }); } }
		function ruleAt(at) { rule(lineOf(at), lineText(at)); }
		// what the Flow does with the input of the other field, the saved value left out
		function rulesOf(name, entry, value) {
			var names = [name], variable = value.length && source.chainOf(value);
			if (variable && source.assigned[source.textOf(variable)]) names.push(source.textOf(variable));
			if (entry && entry.value[0] && entry.value[0].open === "{" && source.entries(entry.value[0]).some(function (item) { return !/^(type|description|label)$/.test(item.name); })) ruleAt(entry.key.s);
			source.nodes.forEach(function (node) {
				if (node.t !== "id" || !node.parent || node.parent.open === "{" && value.indexOf(node) >= 0) return;
				if (names.indexOf(source.textOf(source.chainEnd(node.parent.kids, node.index).parts)) < 0) return;
				for (var at = node; at; at = at.parent) if (value.indexOf(at) >= 0) return;
				ruleAt(node.s);
			});
		}

		function add(place, holder, reasons, lines) {
			reasons = reasons.filter(Boolean);
			if (lines && !lines.length) lines = null;
			if (!lines && !reasons.length) reasons.push("This line is not one the Studio can write.");
			var change = { holder: place.place + " " + holder.key, file: path, place: place.place, line: place.line, name: place.name || like, like: place.text, sure: place.sure && !reasons.length, lines: [], writes: [] };
			if (!change.sure) change.reason = place.reason || reasons[0];
			(lines || []).forEach(function (line) {
				change.lines.push({ line: line.line, like: line.like, text: line.text });
				change.writes.push({ into: line.into, edits: line.edits });
			});
			change.id = [path, place.place, holder.entry ? holder.entry.key.s : holder.node.s].concat(change.lines.map(function (line) { return line.text; })).join("|");
			// an object that shows the other field twice takes this one once, where it is sure
			var same = out.changes.filter(function (other) { return other.holder === change.holder; })[0];
			if (!same) out.changes.push(change);
			else if (!same.sure && change.sure || !same.lines.length && change.lines.length) out.changes[out.changes.indexOf(same)] = change;
			else change = same;
			return change;
		}
		var carried = [];
		// exact: the value is the other field itself, and not one computed from it, as a fee, told only when it is alone in its object
		function carry(kind, names, name, to, change, exact) {
			function beside(one) { return kind === "answer" && names && one.path && one.path.slice(0, -1).join(".") === names.slice(0, -1).join("."); }
			if (!exact && carried.some(beside)) return;
			if (exact) carried = carried.filter(function (one) { return one.exact || !beside(one); });
			carried.push({ kind: kind, path: names, name: name, to: to, change: change, exact: exact });
		}

		found.forEach(function (one, index) {
			var place = one.place;
			if (place.state !== "present") return;
			if (place.whole) {
				out.whole.push({ file: path, line: place.line, text: place.text });
				var record = one.node && one.node.parent && one.node.t === "id" && source.chainEnd(one.node.parent.kids, one.node.index), shown = record && whereGoes(one.node.parent.kids, record.start, 0);
				carry("answer", shown ? shown.concat(record.parts[record.parts.length - 1] === "values" ? [like] : ["values", like]) : null, like, field, null);
				return;
			}
			if (place.place === "other") { rule(place.line, place.text); return; }
			if (place.place === "input") return;
			var holder = holderOf(one.node), value = valueOf(holder), reasons = [], lines = [], line;
			var key = place.place + " " + holder.key, names = place.place === "response" ? namesTo(holder) : null, name = place.name || like;
			if (names) names = names.concat([name]);
			var exact = place.sure || name === like;
			if (key in there) {
				if (place.place === "response") carry("answer", names, name, there[key], null, exact);
				else if (found[index + 1] && found[index + 1].place.place === "input") carry("input", null, found[index + 1].place.name, there[key], there[key] ? null : { lines: [], reason: "The input of '" + field + "' is not known." });
				return;
			}
			// { ...row.values, label: "x" } gives this field too
			if (holder.object && found.some(function (other) { return other.place.whole && other.node.parent === holder.object; })) return;
			var taken = holder.object ? source.entryOf(holder.object, field) : source.assigned[holder.key + "." + field];
			if (taken && !(place.place === "save")) { carry("answer", names, name, "", add(place, holder, ["Another value has this name here."], null), exact); return; }
			if (place.place === "response") {
				var reads = recordReads(value), through = [];
				if (!reads.length) given(value).forEach(function (item) { through = through.concat(recordReads(item)); });
				if (through.length) reasons.push("The value goes through a variable: check that the record is known here.");
				reads = reads.concat(through);
				if (reads.length > 1) reasons.push("The value is read in several places.");
				if (request.hidden) reasons.push("Some roles do not see this field.");
				line = reads.length ? beside(holder, reads[0]) : null;
				if (line) lines.push(line);
				var outputs = line && header("outputs"), output = outputs && outputOf(outputs, holder, place.name || like);
				if (output && !source.entryOf(output.key.parent, field)) lines.push(declared(output));
				else if (outputs && !output) reasons.push("The Flow declares its outputs: add this one there by hand.");
				carry("answer", names, name, field, add(place, holder, reasons, line ? lines : null), exact);
				return;
			}
			// the inputs told after a value saved are the ones it comes from
			var inputs = [];
			for (var next = index + 1; found[next] && found[next].place.place === "input"; next++) inputs.push(found[next]);
			inputs.forEach(function (input) { if (!input.place.sure) reasons.push(input.place.reason); });
			var inside = insideRead(value) || given(value).length === 1 && insideRead(given(value)[0]) || null, entry = null;
			if (inputs.length === 1) {
				entry = inputs[0].node.parent.open === "{" && source.entries(inputs[0].node.parent).filter(function (item) { return item.key === inputs[0].node; })[0] || null;
				rulesOf(inside ? inside.from : "input." + inputs[0].place.name, inside ? null : entry, value);
			}
			// a value the server gives is refused when a caller sends it
			if (request.given) return;
			if (inside) line = beside(holder, inside.to);
			else if (inputs.length === 1 && entry) {
				line = beside(holder, "input." + field);
				if (source.entryOf(entry.key.parent, field) || source.nodes.some(readsInput)) reasons.push("The Flow already uses an input of this name.");
				if (line && !source.entryOf(entry.key.parent, field)) lines.push(declared(entry));
			} else {
				line = null;
				reasons.push(inputs.length ? "The saved value comes from several inputs."
					: value.some(function (node) { return node.t !== "str" && node.t !== "num" && !/^(null|true|false|undefined)$/.test(node.v); }) ? "The saved value does not come from an input." : "A fixed value is saved here.");
			}
			if (line) lines.push(line);
			if (line && shared(holder)) reasons.push("These values are used elsewhere too.");
			var change = add(place, holder, reasons, line ? lines : null);
			if (inputs.length === 1 && !inside) carry("input", null, inputs[0].place.name, field, change);
		});
		out.carried = carried.map(function (one) {
			// the change kept for this object, when it had several
			var change = one.change && out.changes.filter(function (other) { return other.holder && other.holder === one.change.holder; })[0] || one.change, written = !change || change.lines.length > 0;
			return { kind: one.kind, path: one.path, name: one.name, to: written ? one.to : "", needs: change && written ? change.id : null, sure: !change || change.sure, reason: change && change.reason || "" };
		});
		// The names that lead to a value in the answer of the Flow, [] when it is the answer itself; null when the source
		// does not say it once. kids, first: the value among the nodes that hold it
		function whereGoes(kids, first, depth) {
			var holder = kids[first].parent, before = kids[first - 1], call = null, up;
			if (depth > 8) return null;
			if (before && before.t === "p" && before.v === "=") {
				return whereUsed(source.chainEnd(kids, first - 2).parts, depth);
			}
			if (holder.open === "{") {
				var entry = source.entries(holder).filter(function (item) { return item.value[0] === kids[first]; })[0];
				if (entry) {
					call = holder.parent && holder.parent.open === "(" && source.chainEnd(holder.parent.parent.kids, holder.parent.index);
					if (call && source.textOf(call.parts) === "list.map()") return entry.name === "select" ? whereGoes(holder.parent.parent.kids, call.start, depth + 1) : null;
					up = whereGoes(holder.parent.kids, holder.index, depth + 1);
					return up && up.concat([entry.name]);
				}
			}
			if (before && before.t === "id" && before.v === "return") {
				// of the Flow, or of a function given to rows.map
				if (ofFlow(holder)) return [];
				up = functionOf(holder);
				return up && up.parent.open === "(" ? mapped(up.parent, depth) : null;
			}
			// rows.map((row) => ({ … }))
			if (holder.open === "(" && kids.length === 1 && holder.parent.open === "(" && holder.parent.kids[holder.index - 1] && holder.parent.kids[holder.index - 1].v === "=>") return mapped(holder.parent, depth);
			return null;
		}
		// input.due or input["due"]
		function readsInput(node) {
			if (node.v !== field || !node.parent) return false;
			if (node.t === "id") return source.textOf(source.chainEnd(node.parent.kids, node.index).parts) === "input." + field;
			var before = node.t === "str" && node.parent.open === "[" && node.parent.kids.length === 1 && node.parent.parent && node.parent.parent.kids.slice(0, node.parent.index);
			if (before && before.length && before[before.length - 1].v === "?.") before.pop();
			return !!before && before.length > 0 && source.textOf(source.chainEnd(before, before.length - 1).parts) === "input";
		}
		function functionOf(body) { while (body && !isFunction(body)) body = body.parent; return body; }
		function ofFlow(node) { var body = functionOf(node); return !!body && body.parent === source.root; }
		function isFunction(body) {
			var kids = body.open === "{" && body.parent && body.parent.kids, before = kids && kids[body.index - 1], word = kids && kids[body.index - 2];
			return !!before && (before.open === "(" && !(word && /^(if|for|while|switch|catch|with)$/.test(word.v)) || before.t === "p" && before.v === "=>");
		}
		// what the Flow does with a variable: result.order is in the answer, local.items goes where it is read
		function whereUsed(names, depth) {
			// a Flow that also returns a value, or a part of its result, does not say which one it answers
			if (names[0] === "result") return source.nodes.some(function (node) {
				var next = node.v === "return" && node.t === "id" && node.parent && node.parent.kids[node.index + 1], more = next && node.parent.kids[node.index + 2];
				return !!next && (next.v !== "result" || !!more && (more.open === "[" || more.t === "p" && more.v !== ";")) && ofFlow(node.parent);
			}) ? null : names.slice(1);
			var ways = Object.create(null);
			source.nodes.forEach(function (node) {
				if (node.t !== "id" || node.v !== names[names.length - 1] || !node.parent) return;
				var next = node.parent.kids[node.index + 1], use = source.chainEnd(node.parent.kids, node.index);
				if (source.textOf(use.parts) !== source.textOf(names) || next && next.t === "p" && /^(\.|\?\.|=|:)$/.test(next.v)) return;
				var way = whereGoes(node.parent.kids, use.start, depth + 1);
				if (way) ways[way.join(".")] = way;
			});
			return Object.keys(ways).length === 1 ? ways[Object.keys(ways)[0]] : null;
		}
		function mapped(group, depth) {
			var chain = group.parent && source.chainEnd(group.parent.kids, group.index);
			return chain && chain.parts[chain.parts.length - 2] === "map" ? whereGoes(group.parent.kids, chain.start, depth + 1) : null;
		}
		function namesTo(holder) {
			return holder.object ? whereGoes(holder.object.parent.kids, holder.object.index, 0) : whereUsed(holder.key.split("."), 0);
		}
		// the entry of the declared outputs an entry of the answer has, by the names that lead to it; null when they do not say
		function outputOf(outputs, holder, name) {
			var names = holder.object ? [] : holder.key.split("."), object = holder.object, at = outputs;
			if (object) {
				for (var parent = object.parent; parent.open === "{" && !(object.index > 0 && (parent.kids[object.index - 1].v === "return" || parent.kids[object.index - 1].v === "=")); object = parent, parent = object.parent) {
					var around = source.entries(parent).filter(function (entry) { return entry.value.length === 1 && entry.value[0] === object; })[0];
					if (!around) return null;
					names.unshift(around.name);
				}
				var before = parent.kids[object.index - 1];
				if (before && before.v === "=") names = source.chainEnd(parent.kids, object.index - 2).parts.concat(names);
				else if (before && before.v === "return") names.unshift("result");
				else return null;
			}
			if (names.shift() !== "result") return null;
			names.every(function (key) {
				var entry = at && source.entryOf(at, key), value = entry && entry.value[0], properties = value && value.open === "{" && source.entryOf(value, "properties");
				at = properties && properties.value[0] && properties.value[0].open === "{" ? properties.value[0] : null;
				return at;
			});
			return at && source.entryOf(at, name);
		}
		// the values of a variable that something else than one save reads, by itself or in the object that holds it
		function shared(holder) {
			var kids = holder.object && holder.object.parent.kids, name = holder.object ? sign(kids, holder.object.index - 1) && source.textOf(source.chainEnd(kids, holder.object.index - 2).parts) : holder.key;
			return !!name && source.nodes.filter(function (node) {
				var beside = node.t === "id" && node.parent && node.parent.kids, next = beside && beside[node.index + 1];
				if (!beside || next && next.t === "p" && /^(\.|\?\.|=|:)$/.test(next.v)) return false;
				var read = source.textOf(source.chainEnd(beside, node.index).parts);
				return read === name || !!read && read !== "local" && name.indexOf(read + ".") === 0;
			}).length > 1;
		}
		function sign(kids, index) { return !!kids[index] && kids[index].t === "p" && kids[index].v === "="; }
		function header(name) {
			var given = source.assigned._flow && source.assigned._flow[0] && source.assigned._flow[0][0], entry = given && given.open === "{" && source.entryOf(given, name);
			return entry && entry.value[0] && entry.value[0].open === "{" ? entry.value[0] : null;
		}
		out.changes.sort(function (a, b) { return a.line - b.line; });
		return out;
	}

	// The source with the lines of the changes written
	function write(text, changes) {
		var edits = [], known = Object.create(null);
		changes.forEach(function (change) {
			// an object takes the field once, as the inputs of a Flow for two values saved
			change.writes.forEach(function (write) { if (!known[write.into]) { known[write.into] = true; edits = edits.concat(write.edits); } });
		});
		edits.map(function (edit, index) { return { at: edit.at, text: edit.text, index: index }; })
			.sort(function (a, b) { return b.at - a.at || b.index - a.index; })
			.forEach(function (edit) { text = text.substring(0, edit.at) + edit.text + text.substring(edit.at); });
		return text;
	}

	return { propose: propose, write: write };
}());
