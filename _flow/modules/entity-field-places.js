(function () {
	// The places a field of the entity model goes through in a Flow, there or missing:
	//  - "save": the values given to entity.save;
	//  - "input": the input of the Flow this value comes from;
	//  - "response": an object of the answer that shows values of a record, or the record given as a whole;
	//  - "other": any other usage of the field (a filter, a condition, a text), only told when it is there.
	// A place is sure when the source says the entity, the value and where it goes. Otherwise "reason" says what nothing
	// proves: a caller shows it and never writes there by itself.
	// The source is read by entity-field-usages.js as text, never executed.
	var RECORD = /^(values|labels|key)$/, ROWS = /^(rows|items|row|record|\[\])$/, READERS = /^(list|read|save)$/;
	var CONVERSIONS = /^(Number|String|Boolean|parseInt|parseFloat|trim|toString|toUpperCase|toLowerCase|null|undefined)$/;
	var RANK = { "": 0, maybe: 1, yes: 2 };

	function analyze(request, usages) {
		var text = String(request.text), path = String(request.path), entity = request.entity, field = request.field;
		var flow = (/([^\/]+)\.flow\.js$/.exec(path) || [])[1], places = [], shown = [];
		if (!flow && !/\.block\.js$/.test(path) || !/\bentity\b/.test(text)) return places;
		var source = usages.open({ text: text, path: path });
		var entries = source.entries, entryOf = source.entryOf, chainOf = source.chainOf, textOf = source.textOf, literal = source.literal, assigned = source.assigned;
		var chains = [], bound = Object.create(null), following = Object.create(null), functions = Object.create(null);

		function sign(kids, index, value) { return !!kids[index] && kids[index].t === "p" && kids[index].v === value; }
		function dot(kids, index) { return sign(kids, index, ".") || sign(kids, index, "?."); }
		function isKey(node) {
			return node.parent.open === "{" && !isBody(node.parent) && entries(node.parent).some(function (entry) { return entry.key === node && !entry.short; });
		}
		// { … } that holds statements, not an object
		function isBody(group) {
			var before = group.parent && group.parent.kids[group.index - 1];
			return !!before && (before.open === "(" || sign(group.parent.kids, group.index - 1, "=>") || before.t === "id" && /^(else|try|finally|do)$/.test(before.v));
		}

		// each chain of the source, whole: local.row.values.label; values["label"] is read as values.label
		source.nodes.forEach(function (node) {
			if (node.v === "function" && node.t === "id" && node.parent) {
				var named = node.parent.kids[node.index + 1];
				if (named && named.t === "id") functions[named.v] = true;
			}
			if (!node.parent || node.t !== "id" && node.open !== "(" && node.open !== "[") return;
			var kids = node.parent.kids, next = kids[node.index + 1], before = kids[node.index - 1];
			if (node.t !== "id" && !(before && (before.t === "id" || before.t === "group" || before.v === "?."))) return;
			if (next && (dot(kids, node.index + 1) || next.open === "(" || next.open === "[")) return;
			var end = source.chainEnd(kids, node.index), parts = end.parts;
			if (!parts.length || node.t === "id" && isKey(node)) return;
			var groups = kids.slice(end.start, node.index + 1).filter(function (kid) { return kid.t === "group"; }), at = 0;
			parts = parts.map(function (part) {
				if (part !== "[]" && part !== "()") return part;
				var group = groups[at++];
				return part === "[]" && literal(group.kids) || part;
			});
			chains.push({ parts: parts, node: node, kids: kids, start: end.start, end: node.index });
		});
		// const { label, amount: total } = row.values
		source.nodes.forEach(function (node) {
			if (node.open !== "{" || !node.parent || !sign(node.parent.kids, node.index + 1, "=")) return;
			var given = chains.filter(function (chain) { return chain.kids === node.parent.kids && chain.start === node.index + 2; })[0];
			if (given) entries(node).forEach(function (entry) {
				var name = entry.value.length === 1 && entry.value[0].t === "id" && entry.value[0].v;
				// a name given twice says nothing
				if (name) bound[name] = name in bound || assigned[name] ? null : given.parts.concat([entry.name]);
			});
		});
		// whether a name is the parameter of a function or of a loop around a node, and not the variable of the same name
		function parameter(name, node) {
			function named(list) { return list.some(function (kid) { return kid.t === "id" && kid.v === name || kid.kids && named(kid.kids); }); }
			for (; node && node.parent; node = node.parent) {
				var kids = node.parent.kids, before = kids[node.index - 1];
				if (node.open === "{" && isBody(node) && !node.parent.parent && kids[node.index - 2] && kids[node.index - 2].v === flow) return false;
				if (node.open === "{" && isBody(node) && before.open === "(" && !(kids[node.index - 2] && /^(if|while|switch)$/.test(kids[node.index - 2].v)) && named(before.kids)) return true;
				for (var at = node.index - 1; at > 0; at--) {
					if (sign(kids, at, "=>") && (kids[at - 1].v === name || kids[at - 1].open === "(" && named(kids[at - 1].kids))) return true;
				}
			}
			return false;
		}

		// local.v.label with local.v = local.row.values is local.row.values.label
		// what a variable is given, undefined for a parameter
		function givenTo(parts, node) { var values = assigned[textOf(parts)]; return values && !parameter(parts[0], node) ? values : undefined; }
		function resolved(parts, node) {
			if (parameter(parts[0], node)) return parts;
			for (var turn = 0, sometimes = false; turn < 5; turn++) {
				var next = bound[parts[0]] && bound[parts[0]].concat(parts.slice(1));
				for (var length = parts.length; !next && length > 0; length--) {
					var values = assigned[textOf(parts.slice(0, length))], chain = values && values.length === 1 && chainOf(values[0]);
					if (chain && chain.indexOf("()") < 0 && textOf(chain) !== textOf(parts.slice(0, length))) {
						next = chain.concat(parts.slice(length));
						sometimes = sometimes || !!node && !always(values[0][0], node);
					}
				}
				if (!next) break;
				parts = next;
			}
			return sometimes ? Object.assign(parts.slice(), { sometimes: true }) : parts;
		}
		// the entity of the records a chain holds: null when nothing says it, "" when it holds no record
		function entityOf(parts, from) {
			parts = parts.slice();
			while (parts.length > 1 && ROWS.test(parts[parts.length - 1]) && !assigned[textOf(parts)]) parts.pop();
			var values = assigned[textOf(parts)] || [];
			for (var i = 0; i < values.length; i++) {
				var called = chainOf(values[i]);
				if (called && called[0] === "entity" && called[2] === "()" && !READERS.test(called[1])) return "";
			}
			if (assigned[parts[0]] && parameter(parts[0], from)) return null;
			return source.entityOfChain(parts, from, 0);
		}
		// a read of a field of a record: { field, kind, entity }
		function readOf(chain) {
			var parts = resolved(chain.parts, chain.node);
			for (var at = 1; at < parts.length - 1; at++) {
				if (!RECORD.test(parts[at]) || parts[at + 1] === "()" || parts[at + 1] === "[]") continue;
				return { field: parts[at + 1], kind: parts[at], entity: entityOf(parts.slice(0, at), chain.node), sometimes: parts.sometimes || !parts.slice(at + 2).every(function (part) { return part === "()" || CONVERSIONS.test(part); }) };
			}
			return null;
		}
		// the entity of the whole records a chain gives, undefined when it gives none
		function recordOf(chain) {
			var parts = resolved(chain.parts, chain.node), last;
			if (parts[0] === "entity" && parts[2] === "()") {
				if (!READERS.test(parts[1]) || !parts.slice(3).every(function (part) { return ROWS.test(part) || part === "values"; })) return undefined;
				var call = chain.kids.slice(chain.start, chain.end + 1).filter(function (kid) { return kid.open === "("; })[0], given = call && call.kids[0];
				var named = given && given.open === "{" && entryOf(given, "entity");
				return named ? literal(named.value) : undefined;
			}
			while (parts.length > 2 && parts[parts.length - 1] === "()" && /^(filter|slice|sort|reverse)$/.test(parts[parts.length - 2])) parts = parts.slice(0, -2);
			if (parts.indexOf("()") >= 0) return undefined;
			last = parts[parts.length - 1];
			return entityOf(last === "values" ? parts.slice(0, -1) : parts, chain.node) || undefined;
		}

		// the chains of an expression, those of the objects and functions it holds left out
		function chainsIn(value) {
			return chains.filter(function (chain) {
				var node = chain.node, between = [];
				while (node && node.open !== "{" && value.indexOf(node) < 0) {
					between.push(node);
					node = node.parent;
				}
				// what a function reads, as the one of rows.filter, is not what it is given to
				return !!node && node.open !== "{" && !between.some(function (inside) {
					return !!inside.parent && inside.parent.kids.some(function (kid) { return kid.t === "p" && kid.v === "=>" && kid.index < inside.index; });
				});
			});
		}
		// what an expression reads of the records: { reads, plain }, plain when it gives one field as it is, converted or not
		function readsIn(value, depth) {
			var out = { reads: [], plain: true };
			chainsIn(value).forEach(function (chain) {
				var read = readOf(chain), given = givenTo(chain.parts, chain.node);
				if (read) {
					out.reads.push(read);
					if (read.sometimes) out.plain = false;
				}
				else if (given && given.length === 1 && depth < 4 && !(given[0].length === 1 && given[0][0].open === "{")) {
					var under = readsIn(given[0], depth + 1);
					out.reads = out.reads.concat(under.reads);
					out.plain = out.plain && under.plain && under.reads.length > 0 && always(given[0][0], chain.node);
				} else if (!chain.parts.every(function (part) { return part === "()" || CONVERSIONS.test(part); })) out.plain = false;
			});
			(function walk(nodes) {
				// "a ? b : c" and "a && b" give b or c: a field only tested is not given
				var tested = -1;
				nodes.forEach(function (node, index) {
					if (sign(nodes, index, "?") && !sign(nodes, index - 1, "?") && !sign(nodes, index + 1, "?") || sign(nodes, index, "&")) tested = index;
				});
				if (tested >= 0 && chainsIn(nodes.slice(0, tested)).some(readOf) && !chainsIn(nodes.slice(tested + 1)).some(readOf)) out.plain = false;
				nodes.forEach(function (node, index) {
					if (node.t === "p" && /^([*\/%<>!-]|[=!<>]=+)$/.test(node.v)) out.plain = false;
					if (sign(nodes, index, "+") && ![nodes[index - 1], nodes[index + 1]].some(function (beside) { return beside && beside.t === "str" && beside.v === ""; })) out.plain = false;
					if (node.t === "group" && node.open !== "{") walk(node.kids);
				});
			}(value));
			if (out.reads.some(function (read) { return read.field !== out.reads[0].field; })) out.plain = false;
			return out;
		}

		function best(found) { return found.reduce(function (a, b) { return RANK[b] > RANK[a] ? b : a; }, ""); }
		function bodyAround(node) { for (node = node.parent; node; node = node.parent) if (!node.parent || node.open === "{" && isBody(node)) return node; return null; }

		// whether what a "return" gives in a body is the answer of the Flow: "yes", "maybe" for a function of its own, ""
		function returned(body, depth) {
			if (!body || !body.parent) return "";
			var kids = body.parent.kids, at = body.index - 1, before = kids[at];
			if (sign(kids, at, "=>")) return fromFunction(before, depth);
			if (before.open !== "(") return returned(bodyAround(body), depth);
			var name = kids[at - 1], word = name && name.t === "id" ? name.v : "";
			if (/^(if|while|for|switch|catch)$/.test(word) || word.indexOf("$$") === 0) return returned(bodyAround(body), depth);
			if (word !== "function") return !body.parent.parent && word === flow ? "yes" : "maybe";
			var entry = body.parent.open === "{" && entries(body.parent).filter(function (item) { return item.value.indexOf(body) >= 0; })[0];
			return entry && entry.name.indexOf("$$") === 0 ? returned(bodyAround(body.parent), depth) : "maybe";
		}
		// what an arrow function gives: an item of the list that rows.map makes
		function fromFunction(arrow, depth) {
			var call = arrow.parent;
			if (call.open === "(") {
				var method = source.chainEnd(call.parent.kids, call.index - 1).parts;
				if (method.length > 1) return /^(map|flatMap)$/.test(method[method.length - 1]) ? goes(call, depth + 1) : "";
			}
			return "maybe";
		}
		// what an expression gives of one of its nodes: "yes", "maybe" when it may give another value instead, "" when it only tests it
		function chosen(expression, node) {
			var parts = [{ nodes: [], sign: "" }], state = "yes";
			expression.forEach(function (one, index) {
				var twice = sign(expression, index, "?") && (sign(expression, index - 1, "?") || sign(expression, index + 1, "?"));
				if (one.t === "p" && /^([?:|&]|\|\||&&|\?\?)$/.test(one.v)) {
					parts[parts.length - 1].sign = twice || one.v === "||" || one.v === "??" ? "|" : one.v.charAt(0);
					parts.push({ nodes: [], sign: "" });
				} else parts[parts.length - 1].nodes.push(one);
			});
			parts = parts.filter(function (part) { return part.nodes.length; });
			for (var at = parts.length - 1, asked = false; at >= 0; at--) {
				var part = parts[at];
				// "a || b && c" gives a, "a || b && c ? d : e" only tests it
				if (part.sign !== "|" && part.sign !== "&") asked = part.sign === "?";
				part.tested = asked || part.sign === "&";
				if (part.nodes.indexOf(node) >= 0) {
					// a comparison or a negation gives a boolean
					if (part.tested || part.nodes.some(function (one) { return one.t === "p" && /^([<>!]|[=!<>]=+)$/.test(one.v); })) return "";
					// "a && b" gives a when it is empty
					if (at > 0 && parts[at - 1].sign === "&") state = "maybe";
				} else if (!part.tested && !part.nodes.every(function (one) { return one.t === "str" || one.t === "num" || /^(null|undefined|true|false)$/.test(one.v) || one.t === "group" && !one.kids.length; })) state = "maybe";
			}
			return state;
		}
		// whether the value written at a node reaches the answer of the Flow: "yes", "maybe" when nothing proves it, "" when it does not
		function goes(node, depth) {
			var parent = node.parent, state = "yes";
			if (parent && parent.open === "{" && !isBody(parent)) {
				var entry = entries(parent).filter(function (item) { return item.value.indexOf(node) >= 0; })[0];
				if (entry) state = chosen(entry.value, node);
				// const answer = { rows }, then answer.rows = …
				var given = entry && sign(parent.parent.kids, parent.index - 1, "=") && textOf(source.chainEnd(parent.parent.kids, parent.index - 2).parts);
				if (state && given && (members[given] || []).some(function (one) { return one.name === entry.name; })) state = "maybe";
			} else if (parent) {
				var kids = parent.kids, from = node.index, to = node.index;
				while (from > 0 && !(kids[from - 1].t === "p" && /^([,;=]|=>)$/.test(kids[from - 1].v)) && kids[from - 1].v !== "return" && !source.endsStatement(kids, from, -1)) from--;
				while (kids[to + 1] && !(kids[to + 1].t === "p" && /^[,;]$/.test(kids[to + 1].v)) && !source.endsStatement(kids, to + 1, from)) to++;
				state = chosen(kids.slice(from, to + 1), node);
			}
			var out = state && reaches(node, depth);
			return out && state === "maybe" ? state : out;
		}
		function reaches(node, depth) {
			var parent = node.parent;
			if (!parent) return "";
			if (depth > 24) return "maybe";
			var kids = parent.kids, before = kids[node.index - 1];
			if (parent.open === "{" && !isBody(parent)) {
				var entry = entries(parent).filter(function (item) { return item.value.indexOf(node) >= 0; })[0], call = parent.parent;
				if (!entry && !(before && sign(kids, source.chainEnd(kids, node.index).start - 1, "..."))) return "";
				var called = call.open === "(" && call.index > 0 && call.kids[0] === parent ? source.chainEnd(call.parent.kids, call.index - 1).parts : [];
				if (!called.length) return goes(parent, depth + 1);
				if (called[0] === "list") return entry && (entry.name === "select" || entry.name === "items" && !entryOf(parent, "select")) ? goes(call, depth + 1) : "";
				var target = textOf(called) === "json.push" && entry && entry.name === "value" && entryOf(parent, "path");
				return target ? followed(literal(target.value) || textOf(chainOf(target.value) || []), depth) : "";
			}
			// the start of the statement or of the argument the node is in
			var start = node.index;
			while (start > 0 && !(kids[start - 1].t === "p" && /^[,;]$/.test(kids[start - 1].v)) && !(kids[start - 1].t === "id" && kids[start - 1].v === "return")
				&& !source.endsStatement(kids, start, -1)) start--;
			for (var at = node.index - 1; at >= start; at--) {
				if (sign(kids, at, "=>")) return fromFunction(kids[at], depth);
				if (sign(kids, at, "=")) return followed(textOf(source.chainEnd(kids, at - 1).parts), depth);
			}
			if (start > 0 && kids[start - 1].t === "id" && kids[start - 1].v === "return") {
				return returned(parent.open === "{" ? parent : bodyAround(node), depth);
			}
			if (parent.open === "(") {
				var holder = parent.parent.kids, opener = holder[parent.index - 1];
				if (sign(holder, parent.index - 1, "?.")) return "";
				if (!opener || opener.t === "p" || opener.v === "return") return goes(parent, depth + 1);
				var method = source.chainEnd(holder, parent.index - 1).parts, name = method[method.length - 1];
				if (/^(push|unshift)$/.test(name) && method.length > 1) return followed(textOf(method.slice(0, -1)), depth);
				if (CONVERSIONS.test(name)) return goes(parent, depth + 1);
				return method.length === 1 && functions[name] ? "maybe" : "";
			}
			// [value] is a list, list[value] reads one
			if (parent.open === "[") return parent.index > 0 && (parent.parent.kids[parent.index - 1].t !== "p" || sign(parent.parent.kids, parent.index - 1, "?.")) && parent.parent.kids[parent.index - 1].v !== "return" ? "" : goes(parent, depth + 1);
			return "";
		}
		// whether an expression reads the field somewhere, in a list or in an object of its own
		function mayHold(value, depth) {
			var first = value[0], last = value[value.length - 1];
			return !!first && chains.some(function (chain) {
				if (chain.node.s < first.s || chain.node.s >= last.e) return false;
				var read = readOf(chain), given = depth < 4 && givenTo(chain.parts, chain.node);
				return read ? read.field === field && (!read.entity || read.entity === entity) : recordOf(chain) === entity || !!given && given.some(function (one) { return mayHold(one, depth + 1); });
			});
		}
		// where the value given to a variable goes
		function followed(name, depth) {
			if (!name) return "maybe";
			if (following[name]) return "";
			var again = !!assigned[name] && assigned[name].length > 1;
			if (/^result(\.|$)/.test(name)) return flow && !again ? "yes" : "maybe";
			following[name] = true;
			var out = best(chains.map(function (chain) {
				var key = textOf(chain.parts).replace(/\[\]$/, "");
				if (key !== name && (name.indexOf(key + ".") !== 0 || key === "local") || sign(chain.kids, chain.end + 1, "=")) return "";
				return goes(chain.node, depth + 1);
			}));
			delete following[name];
			// a variable given twice may hold something else when it is read
			return out && again ? "maybe" : out;
		}

		// the steps under "// @disabled" or with $$disabled: true, which do not run
		var disabled = source.nodes.filter(function (node) {
			var mark = node.open === "{" && node.parent && node.parent.open === "(" && !isBody(node) && entryOf(node, "$$disabled");
			return mark && mark.value.length === 1 && mark.value[0].v === "true";
		});
		text.replace(/\/\/[ \t]*@disabled[^\n]*\n/g, function (mark, at) {
			var first = source.nodes.filter(function (node) { return node.parent && node.s >= at + mark.length; })
				.reduce(function (a, b) { return !a || b.s < a.s ? b : a; }, null);
			if (!first) return mark;
			for (var kids = first.parent.kids, last = first.index; kids[last + 1] && !source.endsStatement(kids, last + 1, first.index);) last++;
			disabled.push({ s: first.s, e: kids[last].e });
			return mark;
		});
		var DISABLED = "This step is disabled.";
		function stopped(node) { return disabled.some(function (one) { return node.s >= one.s && node.s < one.e; }); }
		function tell(node, place, state, reasons, more) {
			var start = text.lastIndexOf("\n", node.s) + 1, stop = text.indexOf("\n", node.s);
			var out = Object.assign({ place: place, state: state, sure: true, file: path, line: text.substring(0, start).split("\n").length,
				text: text.substring(start, stop < 0 ? text.length : stop).trim().substring(0, 160) }, more || {});
			reasons = reasons.filter(Boolean);
			if (stopped(node)) reasons.unshift(DISABLED);
			if (!flow) reasons.push("A block: the Flows that call it are not followed.");
			if (reasons.length) { out.sure = false; out.reason = reasons[0]; }
			if (state === "present") shown.push(out.line);
			places.push(out);
			// the lines to add beside a place are written from its node (entity-field-additions.js)
			if (request.told) request.told(out, node, source);
		}
		var NO_ENTITY = "Nothing says which entity this is.", NO_ANSWER = "Nothing says whether the answer of the Flow holds it.", SOMETIMES = "This value is only given in some cases.", AGAIN = "This field is given more than once.";
		// what gives a whole record gives each field of the model
		var ALL = request.entities[entity].indexOf(field) >= 0 ? "present" : "missing";
		// whether what is written at a node runs each time another one does
		function always(node, other) {
			var head = condition(node), body = bodyAround(node);
			if (head && head !== condition(other)) return false;
			for (; other; other = other.parent) if (other === body) return true;
			return false;
		}
		// the "if" or the loop without a block a node is the statement of
		function condition(node) {
			while (node.parent && node.parent.parent && !(node.parent.open === "{" && isBody(node.parent))) node = node.parent;
			var kids = node.parent ? node.parent.kids : [];
			for (var at = node.index; at > 0 && !sign(kids, at - 1, ";") && !source.endsStatement(kids, at, -1); at--) {
				if (kids[at - 1].t === "id" && /^(if|else|for|while)$/.test(kids[at - 1].v)) return kids[at - 1];
			}
			return null;
		}

		// the fields given one by one: result.label = …, out.label = …
		var members = Object.create(null);
		chains.forEach(function (chain) {
			var holder = textOf(chain.parts.slice(0, -1)), value = [];
			if (!holder || holder === "local" || !sign(chain.kids, chain.end + 1, "=") || chain.parts.indexOf("()") >= 0 || RECORD.test(chain.parts[chain.parts.length - 2])) return;
			for (var at = chain.end + 2; at < chain.kids.length && !source.endsStatement(chain.kids, at, chain.end + 2); at++) value.push(chain.kids[at]);
			(members[holder] || (members[holder] = [])).push({ key: chain.node, name: chain.parts[chain.parts.length - 1], value: value });
		});

		// the answers: the objects that show values of a record, and the records given whole
		var objects = source.nodes.filter(function (node) { return node.open === "{" && node.parent && !isBody(node) && !(node.parent.open === "(" && /^entity\./.test(textOf(source.chainEnd(node.parent.parent.kids, node.parent.index - 1).parts))); });
		// an object of the answer: its fields, those given later to its variable included
		function answer(object, name) {
			var read = (object ? entries(object) : []).concat(members[name] || []).map(function (entry) {
				var found = readsIn(entry.value, 0);
				found.entry = entry;
				return found;
			});
			read.forEach(function (found) {
				found.sometimes = read.some(function (other) { return !always(found.entry.key, other.entry.key); });
				found.again = read.some(function (other) { return other !== found && other.entry.name === found.entry.name; });
			});
			var spread = object && chains.filter(function (chain) { return chain.node.parent === object && sign(object.kids, chain.start - 1, "...") && recordOf(chain) === entity; })[0];
			function of(owner, values) {
				return read.filter(function (found) {
					return found.reads.some(function (one) { return one.entity === owner && (values ? one.kind !== "key" : true) && (owner || request.entities[entity].indexOf(one.field) >= 0); });
				});
			}
			var known = of(entity, false).length > 0, owner = known ? entity : null, kin = of(owner, true), alone = known && !kin.length;
			if (alone) kin = of(owner, false);
			// { ...row.values, label: "x" } gives another label than the one of the record
			var over = spread && read.filter(function (found) { return found.entry.name === field && found.entry.key.s > spread.node.s; });
			if (over && over.length) kin = over;
			if (!kin.length) return;
			var way = object ? goes(object, 0) : followed(name, 0);
			if (!way) return;
			var reasons = [known || spread ? "" : NO_ENTITY, way === "yes" ? "" : NO_ANSWER, alone ? "Only the identity of the record is read here." : ""];
			var there = of(owner, false).filter(function (found) { return found.reads.some(function (one) { return one.field === field && one.entity === owner; }); });
			if (!there.length) there = read.filter(function (found) { return found.entry.name === field; }).map(function (found) { return Object.assign({}, found, { plain: false }); });
			else there = there.concat(read.filter(function (found) { return there.indexOf(found) < 0 && there.some(function (one) { return one.entry.name === found.entry.name; }); }));
			there.forEach(function (found) {
				tell(found.entry.key, "response", "present", reasons.concat(found.plain ? "" : "Its value is computed, or does not come from the record.", found.again ? AGAIN : "", found.sometimes ? SOMETIMES : ""), { name: found.entry.name });
			});
			if (spread) return;
			// the fields given where this one is not: { … } without it, or the other branch of an if
			var without = kin.filter(function (found) { return !there.some(function (one) { return always(one.entry.key, found.entry.key) || always(found.entry.key, one.entry.key); }); });
			if (without.length) tell(without[without.length - 1].entry.key, "response", "missing", reasons.concat(there.length ? SOMETIMES : "", read.some(function (found) { return there.indexOf(found) < 0 && mayHold(found.entry.value, 0); }) ? "Another value of this answer may hold it." : ""));
		}
		var literals = Object.create(null);
		objects.forEach(function (object) {
			var kids = object.parent.kids, name = sign(kids, object.index - 1, "=") ? textOf(source.chainEnd(kids, object.index - 2).parts) : "";
			if (name) literals[name] = true;
			answer(object, name);
		});
		Object.keys(members).forEach(function (name) { if (!literals[name]) answer(null, name); });
		chains.forEach(function (chain) {
			if (sign(chain.kids, chain.end + 1, "=") || recordOf(chain) !== entity) return;
			// what is kept in a variable is told where the variable is given
			if (sign(chain.kids, chain.start - 1, "=")) {
				var kept = source.chainEnd(chain.kids, chain.start - 2).parts;
				if (!kept.length || kept[0] !== "result" && entityOf(kept, chain.node) === entity) return;
			}
			var holder = chain.node.parent, over = holder.open === "{" && !isBody(holder) && sign(chain.kids, chain.start - 1, "...") && entryOf(holder, field);
			var way = over && over.key.s > chain.node.s ? "" : goes(chain.node, 0);
			if (way) tell(chain.node, "response", ALL, [way === "yes" ? "" : NO_ANSWER], { whole: true });
		});

		// the inputs a value comes from
		function inputsOf(value, depth) {
			var names = [];
			chainsIn(value).forEach(function (chain) {
				var parts = resolved(chain.parts, chain.node), given = givenTo(chain.parts, chain.node), part = false;
				// local.values.label with local.values = input.values || {}
				for (var length = chain.parts.length - 1; !given && length > 0 && parts[0] !== "input"; length--) given = part = givenTo(chain.parts.slice(0, length), chain.node);
				if (parts[0] === "input" && parts.length > 1) names.push({ name: parts[1], node: chain.node, sometimes: parts.sometimes || parameter("input", chain.node) });
				else if (given && depth < 4) given.forEach(function (one) {
					names = names.concat(inputsOf(one, depth + 1).map(function (found) { return Object.assign({}, found, { sometimes: found.sometimes || given.length > 1 || !!part || !always(one[0], chain.node) }); }));
				});
			});
			return names.filter(function (one, index) { return names.map(function (other) { return other.name; }).indexOf(one.name) === index; });
		}
		var header = assigned._flow && assigned._flow[0] && assigned._flow[0][0], declared = header && header.open === "{" && entryOf(header, "inputs");
		var inputs = declared && declared.value[0] && declared.value[0].open === "{" ? declared.value[0] : null;
		function tellInput(value, reasons) {
			var from = value ? inputsOf(value, 0) : [];
			from.forEach(function (one) {
				var entry = inputs && entryOf(inputs, one.name);
				tell(entry ? entry.key : one.node, "input", "present", reasons.concat(from.length > 1 ? "The saved value comes from several inputs." : "", one.sometimes ? SOMETIMES : "",
					entry ? "" : "The Flow does not declare this input."), { name: one.name });
			});
			if (value || !header) return;
			var unused = inputs && entryOf(inputs, field);
			if (unused) tell(unused.key, "input", "present", ["This input is declared, and the record is saved without it."], { name: field });
			else tell(declared ? declared.key : header, "input", "missing", reasons);
		}

		// the records saved
		source.nodes.forEach(function (call) {
			if (call.open !== "(" || !call.parent || call.index < 3 || textOf(source.chainEnd(call.parent.kids, call.index - 1).parts) !== "entity.save") return;
			var given = call.kids[0], named = given && given.open === "{" && entryOf(given, "entity"), values = named && entryOf(given, "values");
			if (!values) return;
			var target = literal(named.value), key = entryOf(given, "key");
			if (target !== entity && target !== null) return;
			var update = key && !(key.value.length === 1 && key.value[0].open === "{" && !entries(key.value[0]).length);
			var reasons = [stopped(given) ? DISABLED : "", target === null ? NO_ENTITY : ""], object = values.value.length === 1 && values.value[0].open === "{" ? values.value[0] : null;
			var chain = !object && chainOf(values.value), variable = chain && textOf(chain), stored = variable && givenTo(chain, values.value[0]);
			if (stored && stored.length === 1 && stored[0].length === 1 && stored[0][0].open === "{") object = stored[0][0];
			var spread = object ? chains.filter(function (one) { return one.node.parent === object && sign(object.kids, one.start - 1, "..."); })[0] : null;
			var all = spread ? spread.parts : chain, entry = object && entryOf(object, field), later = variable && (members[variable] || []).filter(function (one) { return one.name === field && one.key.s < call.s; }) || [];
			if (entry || later.length) {
				// the last value given before the call, and those before it when it is not always given
				var given = (entry ? [entry] : []).concat(later), again = "";
				if (entry && spread && spread.node.s > entry.key.s) again = AGAIN;
				for (var at = given.length - 1; at >= 0; at--) {
					var certain = at === 0 && entry || always(given[at].key, call), why = reasons.concat(certain ? "" : SOMETIMES, again);
					tell(given[at].key, "save", "present", why, { name: field });
					tellInput(given[at].value, why);
					if (certain) break;
					again = AGAIN;
				}
			} else if (all && resolved(all, object || values.key)[0] === "input") {
				tell(values.key, "save", ALL, reasons, { whole: true });
			} else if (!object || spread) {
				tell(values.key, "save", "unknown", reasons.concat("Nothing says which fields these values hold."));
			} else {
				reasons.push(update ? "This call changes a record: it may keep the other fields on purpose." : "");
				var fields = entries(object);
				tell(fields.length ? fields[fields.length - 1].key : values.key, "save", "missing", reasons);
				// constants, as those of demonstration data, ask no input
				if (fields.some(function (one) { return inputsOf(one.value, 0).length > 0; })) tellInput(null, reasons);
			}
		});

		// what else names the field
		usages.analyze(request).forEach(function (usage) {
			if (usage.kind === "other" || shown.indexOf(usage.line) >= 0) return;
			var out = { place: "other", state: "present", sure: usage.kind === "change", file: path, line: usage.line, text: usage.text };
			if (!out.sure) out.reason = NO_ENTITY;
			shown.push(usage.line);
			places.push(out);
			if (request.told) request.told(out, null, source);
		});
		// two calls that save the same input tell it once, surely when one of them is sure
		return places.filter(function (place, index) {
			return !places.some(function (other, at) {
				return other.place === place.place && other.line === place.line && other.name === place.name && other.state === place.state
					&& (other.sure === place.sure ? at < index : other.sure);
			});
		}).sort(function (a, b) { return a.line - b.line; });
	}

	// The line of a field in the text of the model, or the one of the closest parent it has
	function modelLine(text, entity, field) {
		var lines = text.split("\n"), names = ["entities", entity, "fields", field], level = 0, indent = -1, top = -1, found = { line: 1, exact: false };
		for (var i = 0; i < lines.length && level < names.length; i++) {
			var key = /^(\s*)["']?([\w$.-]+)["']?\s*:/.exec(lines[i]);
			if (!key) continue;
			if (top < 0) top = key[1].length;
			if (level === 0 && key[1].length !== top) continue;
			if (level > 0 && key[1].length <= indent) break;
			if (key[2] !== names[level] || level > 0 && found.child !== undefined && key[1].length !== found.child) {
				if (level > 0 && found.child === undefined) found.child = key[1].length;
				continue;
			}
			indent = key[1].length; level++;
			found = { line: i + 1, exact: level === names.length };
		}
		return { line: found.line, exact: found.exact, text: (lines[found.line - 1] || "").trim().substring(0, 160) };
	}

	return { analyze: analyze, modelLine: modelLine };
}())
