(function () {
	// The usages of a field of the entity model in one source of a project (a Flow, a page, a block, demonstration data).
	// Each occurrence of its name is sorted by the place it stands in:
	//  - "change": a place of this entity that holds a field (columns={[{path: "dueDate"}]} of a component of the entity,
	//    filter or values of entity.list and entity.save, current.values.dueDate): it can be written again with another name;
	//  - "unsure": it may be the field and nothing proves it: neither renamed nor ignored in silence;
	//  - "other": a key or a text with the same name that belongs to something else, as a result or an input: told, not changed.
	// A variable of the same name, or a label of a component, is no usage at all.
	// The source is read as text (tokens and brackets), never executed.
	var REGEX_BEFORE = /^(?:[(,=:\[!&|?{};+\-*%<>~^]|=>|return|typeof|case|in|of|new|delete|void|throw)$/;
	// the properties whose value names a field, those whose keys are fields, those whose content is data
	var FIELD_KEYS = keySet("path field fields name via sum avg sums groupBy orderBy titleField subtitleFields badgeField amountField searchField searchFields sourceField filters columns counts sections secondary sort labelField");
	var KEYED = keySet("filter where defaults values key recordKey enumLabels visibleWhen scope and or");
	var DATA = keySet("defaults values key recordKey enumLabels");
	var CONDITIONS = keySet("filter where visibleWhen scope and or");
	// what these hold is never a field
	var TEXTS = keySet("entity label title caption hint placeholder description format tone tones icon currency locale labels value op message text active direction display layout page viewPage editPage exportFlow filename dateFormat mode from to timeZone as id slot cellSlot order operation search notFound targetProject flows ownershipFilter compare routeId");

	function keySet(names) {
		var out = Object.create(null);
		names.split(" ").forEach(function (name) { out[name] = true; });
		return out;
	}

	function group(open, start, parent) { return { t: "group", open: open, s: start, e: start, kids: [], parent: parent || null }; }
	function push(parent, node) { node.parent = parent; node.index = parent.kids.length; parent.kids.push(node); return node; }

	// JavaScript from pos until the bracket that closes the parent; strings, templates, comments and regular expressions are skipped as wholes
	function readScript(text, pos, end, parent, close) {
		while (pos < end) {
			var c = text.charAt(pos), two = text.substring(pos, pos + 2), last = parent.kids[parent.kids.length - 1];
			if (/\s/.test(c)) { pos++; continue; }
			if (two === "//") { var line = text.indexOf("\n", pos); pos = line < 0 || line > end ? end : line; continue; }
			if (two === "/*") { var stop = text.indexOf("*/", pos + 2); pos = stop < 0 ? end : stop + 2; continue; }
			if (c === close) { parent.e = pos + 1; return pos + 1; }
			if (c === "\"" || c === "'") {
				var q = pos + 1;
				while (q < end && text.charAt(q) !== c && text.charAt(q) !== "\n") q += text.charAt(q) !== "\\" ? 1 : text.substring(q + 1, q + 3) === "\r\n" ? 3 : 2;
				push(parent, { t: "str", s: pos, e: q + 1, v: text.substring(pos + 1, q) });
				pos = q + 1;
				continue;
			}
			if (c === "`") {
				var template = push(parent, group("`", pos)), from = pos + 1;
				pos++;
				while (pos < end && text.charAt(pos) !== "`") {
					if (text.charAt(pos) === "\\") pos += 2;
					else if (text.substring(pos, pos + 2) === "${") {
						if (pos > from) push(template, { t: "text", s: from, e: pos, v: text.substring(from, pos) });
						pos = readScript(text, pos + 2, end, push(template, group("${", pos)), "}");
						from = pos;
					} else pos++;
				}
				if (pos > from) push(template, { t: "text", s: from, e: pos, v: text.substring(from, pos) });
				template.e = ++pos;
				continue;
			}
			if (c === "/" && (!last || last.open === "(" && last.index > 0 && /^(if|while|for|with)$/.test(parent.kids[last.index - 1].v) && !(last.index > 1 && /^\??\.$/.test(parent.kids[last.index - 2].v)) || last.t === "p" && REGEX_BEFORE.test(last.v) || last.t === "id" && REGEX_BEFORE.test(last.v))) {
				var r = pos + 1, inClass = false;
				while (r < end && text.charAt(r) !== "\n" && (inClass || text.charAt(r) !== "/")) {
					if (text.charAt(r) === "\\") r++;
					else if (text.charAt(r) === "[") inClass = true;
					else if (text.charAt(r) === "]") inClass = false;
					r++;
				}
				push(parent, { t: "regex", s: pos, e: r + 1, v: text.substring(pos, r + 1) });
				pos = r + 1;
				continue;
			}
			if (c === "(" || c === "[" || c === "{") {
				pos = readScript(text, pos + 1, end, push(parent, group(c, pos)), c === "(" ? ")" : c === "[" ? "]" : "}");
				continue;
			}
			var word = /^[A-Za-z_$À-￿][\w$À-￿]*/.exec(text.substring(pos, Math.min(end, pos + 200)));
			if (word) { push(parent, { t: "id", s: pos, e: pos + word[0].length, v: word[0] }); pos += word[0].length; continue; }
			var number = /^\d[\w.]*/.exec(text.substring(pos, Math.min(end, pos + 60)));
			if (number) { push(parent, { t: "num", s: pos, e: pos + number[0].length, v: number[0] }); pos += number[0].length; continue; }
			var sign = two === "=>" || two === "?." ? two : text.substring(pos, pos + 3) === "..." ? "..." : c;
			// == and === are not an assignment
			if (/^[=!<>]=/.test(two)) sign = /^[=!<>]==/.test(text.substring(pos, pos + 3)) ? text.substring(pos, pos + 3) : two;
			push(parent, { t: "p", s: pos, e: pos + sign.length, v: sign });
			pos += sign.length;
		}
		parent.e = end;
		return end;
	}

	// A Svelte source: its scripts, the elements with their attributes and the end of their closing tag, and the expressions between braces. A tag knows the element that holds it.
	function readMarkup(text, root) {
		var pos = 0, end = text.length, stack = [];
		function top() { return stack[stack.length - 1] || null; }
		function expression(parent, start) {
			var node = push(parent, group("expr", start));
			node.el = top();
			// {#if …}, {:else}, {@render …} and {/if}: the sign of a block is no JavaScript
			return readScript(text, start + (/[#:@\/]/.test(text.charAt(start + 1)) ? 2 : 1), end, node, "}");
		}
		while (pos < end) {
			var c = text.charAt(pos);
			if (text.substring(pos, pos + 4) === "<!--") { var stop = text.indexOf("-->", pos); pos = stop < 0 ? end : stop + 3; continue; }
			if (c === "{") { pos = expression(root, pos); continue; }
			var closing = c === "<" && /^<\/([\w.:-]*)\s*>/.exec(text.substring(pos, Math.min(end, pos + 200)));
			if (closing) {
				for (var i = stack.length - 1; i >= 0; i--) if (stack[i].name === closing[1]) { stack[i].end = pos + closing[0].length; stack.length = i; break; }
				pos += closing[0].length;
				continue;
			}
			var opening = c === "<" && /^<([A-Za-z][\w.:-]*)/.exec(text.substring(pos, Math.min(end, pos + 200)));
			if (!opening) {
				var next = pos + 1;
				while (next < end && text.charAt(next) !== "<" && text.charAt(next) !== "{") next++;
				push(root, { t: "text", s: pos, e: next, v: text.substring(pos, next) });
				pos = next;
				continue;
			}
			var tag = push(root, group("tag", pos));
			tag.name = opening[1]; tag.attrs = []; tag.el = top();
			pos += opening[0].length;
			var selfClosed = false;
			while (pos < end) {
				c = text.charAt(pos);
				if (/\s/.test(c)) { pos++; continue; }
				if (c === ">") { pos++; break; }
				if (c === "/") { selfClosed = text.charAt(pos + 1) === ">"; pos++; continue; }
				if (c === "{") { pos = readScript(text, pos + 1, end, attribute(tag, "", pos), "}"); continue; }
				var name = /^[^\s=>\/{]+/.exec(text.substring(pos, Math.min(end, pos + 200)));
				if (!name) { pos++; continue; }
				pos += name[0].length;
				if (text.charAt(pos) !== "=") continue;
				var value = attribute(tag, name[0], ++pos), quote = text.charAt(pos);
				if (quote === "{") { pos = readScript(text, pos + 1, end, value, "}"); continue; }
				if (quote !== "\"" && quote !== "'") { pos += (/^[^\s>]*/.exec(text.substring(pos, Math.min(end, pos + 200)))[0]).length; value.e = pos; continue; }
				var close = text.indexOf(quote, pos + 1);
				if (close < 0) close = end;
				// class="{page.on ? "a" : "b"}": the quotes of an expression do not end the attribute
				if (text.charAt(pos + 1) !== "@") for (var ahead = pos + 1; ahead <= close && ahead < end; ahead++) if (text.charAt(ahead) === "{") {
					ahead = readScript(text, ahead + 1, end, group("${", ahead), "}") - 1;
					if (ahead >= close) close = text.indexOf(quote, ahead + 1) < 0 ? end : text.indexOf(quote, ahead + 1);
				}
				// "@row.values.label" and "{row.values.label}" are expressions, any other text is a value
				if (text.charAt(pos + 1) === "@") readScript(text, pos + 2, close, value);
				else if (text.substring(pos, close).indexOf("{") >= 0) {
					for (var at = pos + 1; at < close;) {
						if (text.charAt(at) === "{") at = readScript(text, at + 1, close, push(value, group("${", at)), "}");
						else at++;
					}
				} else push(value, { t: "str", s: pos, e: close + 1, v: text.substring(pos + 1, close) });
				pos = value.e = close + 1;
			}
			tag.e = tag.end = pos;
			if (/^(script|style)$/i.test(tag.name) && !selfClosed) {
				var stopTag = text.toLowerCase().indexOf("</" + tag.name.toLowerCase(), pos);
				if (stopTag < 0) stopTag = end;
				if (/^script$/i.test(tag.name)) readScript(text, pos, stopTag, push(root, group("script", pos)));
				pos = text.indexOf(">", stopTag) < 0 ? end : text.indexOf(">", stopTag) + 1;
				continue;
			}
			if (!selfClosed && !/^(area|base|br|col|embed|hr|img|input|link|meta|source|track|wbr)$/.test(tag.name)) stack.push(tag);
		}
	}
	function attribute(tag, name, start) {
		var value = push(tag, group("attr", start));
		value.name = name; value.el = tag;
		tag.attrs.push(value);
		return value;
	}

	// The entries of an object literal: { key: value, "key": value, short }
	function entries(object) {
		if (object.entries) return object.entries;
		var out = [], kids = object.kids, from = 0;
		for (var i = 0; i <= kids.length; i++) {
			if (i < kids.length && !(kids[i].t === "p" && (kids[i].v === "," || kids[i].v === ";"))) continue;
			var part = kids.slice(from, i), key = part[0];
			from = i + 1;
			if (!key || key.t !== "id" && key.t !== "str") continue;
			if (part.length > 1 && part[1].t === "p" && part[1].v === ":") out.push({ key: key, name: key.v, value: part.slice(2) });
			else if (key.t === "id" && (part.length === 1 || part[1].t === "p" && part[1].v === "=")) out.push({ key: key, name: key.v, value: part.slice(0, 1), short: true });
		}
		return object.entries = out;
	}
	function entryOf(object, name) { return entries(object).filter(function (entry) { return entry.name === name; })[0] || null; }

	// The chain written before a token of a list: local.page.rows[0] for its last member
	function chainEnd(kids, index) {
		var parts = [], i = index;
		while (i >= 0) {
			var node = kids[i];
			if (node.t === "group" && (node.open === "[" || node.open === "(") && i > 0 && (kids[i - 1].t === "id" || kids[i - 1].t === "group" || kids[i - 1].v === "?.")) {
				parts.unshift(node.open === "(" ? "()" : "[]");
				i--;
				if (i > 0 && kids[i].t === "p" && kids[i].v === "?.") i--;
				continue;
			}
			if (node.t !== "id") break;
			parts.unshift(node.v);
			if (i > 1 && kids[i - 1].t === "p" && /^\??\.$/.test(kids[i - 1].v)) { i -= 2; continue; }
			i--;
			break;
		}
		return { parts: parts, start: i + 1 };
	}
	function chainOf(nodes) {
		if (!nodes.length) return null;
		var chain = chainEnd(nodes, nodes.length - 1);
		return chain.start === 0 && chain.parts.length ? chain.parts : null;
	}
	function textOf(parts) { return parts.join(".").replace(/\.(\[\]|\(\))/g, "$1"); }
	function literal(nodes) { return nodes && nodes.length === 1 && nodes[0].t === "str" ? nodes[0].v : null; }

	function contains(list, node) { return list.some(function (item) { return item === node; }); }
	function elementOf(node) { for (; node; node = node.parent) if (node.el) return node.open === "tag" ? node : node.el; return null; }
	// undefined: the element has no such attribute; null: it is computed
	function attributeText(tag, name) {
		var value = tag.attrs.filter(function (item) { return item.name === name; })[0];
		return value ? literal(value.kids) : undefined;
	}

	// A source as nodes, with what its variables are given and the entity of the record a chain holds. request: text, path
	function open(request) {
		var text = String(request.text), path = String(request.path);
		var root = group("root", 0), nodes = [];
		if (/\.svelte$/.test(path)) readMarkup(text, root);
		else if (/\.(js|ts|json)$/.test(path)) readScript(text, 0, text.length, root);
		else root = null;
		if (root) (function walk(node) { nodes.push(node); (node.kids || []).forEach(walk); }(root));

		// chain -> what it is given in this source: the nodes of each assignment
		var assigned = Object.create(null), chainEntities = Object.create(null);
		nodes.forEach(function (node) {
			if (node.t !== "p" || node.v !== "=" || !node.parent) return;
			var kids = node.parent.kids, target = chainEnd(kids, node.index - 1);
			if (!target.parts.length) return;
			var value = [];
			for (var i = node.index + 1; i < kids.length && !endsStatement(kids, i, node.index + 1); i++) value.push(kids[i]);
			var key = textOf(target.parts);
			(assigned[key] || (assigned[key] = [])).push(value);
		});
		function endsStatement(kids, i, first) {
			var kid = kids[i], before = kids[i - 1];
			if (kid.t === "p" && /^[;,]$/.test(kid.v)) return true;
			// without a semicolon, a word after a word or a bracket on another line begins a statement
			return i > first && (kid.t === "id") && before.t !== "p" && text.substring(before.e, kid.s).indexOf("\n") >= 0;
		}

		// The entity of the record a chain holds, from the call or the list it comes from; null when nothing says it
		function entityOfNodes(value, from, depth) {
			var chain = chainOf(value);
			if (!chain) return null;
			var first = value[0], call = value[value.length - 1];
			if (first.v === "entity" && call.t === "group" && call.open === "(") {
				var object = call.kids[0], named = object && object.open === "{" && entryOf(object, "entity");
				return named ? literal(named.value) : null;
			}
			return entityOfChain(chain, from, depth + 1);
		}
		function entityOfChain(parts, from, depth) {
			if (depth > 8 || !parts.length) return null;
			parts = parts.slice();
			while (parts.length > 1 && /^(\[\]|rows|items|row|record)$/.test(parts[parts.length - 1])) {
				var whole = assigned[textOf(parts)];
				if (whole) break;
				parts.pop();
			}
			var key = textOf(parts), values = assigned[key];
			if (values) {
				if (chainEntities[key] !== undefined) return chainEntities[key];
				chainEntities[key] = null;
				var names = values.filter(function (value) { return !(value.length === 1 && value[0].t === "id" && /^(null|undefined)$/.test(value[0].v)); })
					.map(function (value) { return entityOfNodes(value, value[0] || from, depth); });
				return chainEntities[key] = names.length && names.every(function (name) { return name && name === names[0]; }) ? names[0] : null;
			}
			return parts.length === 1 ? entityOfVariable(parts[0], from, depth) : null;
		}
		// two loops can name their record alike: a use belongs to the one whose block, or whose statement, holds it
		function inLoop(node, head) {
			var kids = head.parent.kids, first = head.index + 1, last = first;
			if (!node || !kids[first]) return false;
			// "if … else …" without a block is one statement
			function goesOn(at) { return kids[at] && kids[at].t === "id" && /^(else|catch|finally)$/.test(kids[at].v); }
			if (kids[first].open !== "{") while (kids[last + 1] && (!endsStatement(kids, last + 1, first) || goesOn(last + 1) || goesOn(last + 2))) last++;
			return node.s >= head.s && node.s < kids[last].e;
		}
		// the record of a loop: current of forEach and list.map, the parameter of rows.map(row => …), {#each rows as row}, row under an entity component
		function entityOfVariable(name, from, depth) {
			for (var node = from; node && node.parent; node = node.parent) {
				var holder = node.parent;
				if (holder.open === "{" && name === "current" && holder.index === 0 && holder.parent && holder.parent.open === "(") {
					var items = entryOf(holder, "items");
					if (items && !contains(items.value, node)) return entityOfNodes(items.value, holder, depth);
				}
				if (holder.open === "(" && holder.kids.some(function (kid) { return kid.t === "p" && kid.v === "=>"; })) {
					var arrow = holder.kids.filter(function (kid) { return kid.t === "p" && kid.v === "=>"; })[0], before = holder.kids[arrow.index - 1];
					var parameter = before && (before.t === "id" ? before : before.open === "(" && before.kids[0]);
					var method = holder.index > 1 && chainEnd(holder.parent.kids, holder.index - 1).parts;
					if (parameter && parameter.v === name && method && method.length > 1) return entityOfChain(method.slice(0, -1), holder, depth + 1);
				}
			}
			for (var i = 0, around = null; i < nodes.length; i++) {
				var each = nodes[i], kids = each.kids || [];
				if (each.open === "expr" && kids.length > 3 && kids[0].v === "each") {
					var as = kids.filter(function (kid) { return kid.t === "id" && kid.v === "as"; })[0];
					if (as && kids[as.index + 1] && kids[as.index + 1].v === name) return entityOfNodes(kids.slice(1, as.index), each, depth);
				}
				var loop = each.t === "id" && each.v === "of" && each.parent.open === "(" && each.parent.kids[each.index - 1];
				if (loop && loop.v === name && inLoop(from, each.parent)) around = each;
			}
			if (around) return entityOfNodes(around.parent.kids.slice(around.index + 1), around.parent, depth);
			if (name === "row") {
				for (var element = elementOf(from); element; element = element.el) {
					var own = attributeText(element, "entity");
					if (own !== undefined) return own;
				}
			}
			return null;
		}
		return { root: root, nodes: nodes, assigned: assigned, endsStatement: endsStatement, entityOfChain: entityOfChain,
			entries: entries, entryOf: entryOf, chainEnd: chainEnd, chainOf: chainOf, textOf: textOf, literal: literal };
	}

	function usageAt(text, path, node, kind) {
		var start = text.lastIndexOf("\n", node.s) + 1, stop = text.indexOf("\n", node.s), line = text.substring(start, stop < 0 ? text.length : stop);
		// a long line is shown around the name
		var at = node.s - start, shown = line.length > 160 ? (at > 60 ? "…" : "") + line.substring(Math.max(0, at - 60), at + 100).trim() + "…" : line.trim();
		return { file: path, line: text.substring(0, start).split("\n").length, text: shown, kind: kind };
	}
	// a configuration in YAML says nothing of the entity of a name: told line by line
	function yamlUsages(text, path, word) {
		var found = [];
		text.split("\n").forEach(function (line, index) {
			var code = line.replace(/(^|\s)#.*$/, "");
			if (word.test(code)) found.push({ file: path, line: index + 1, text: code.trim().substring(0, 160), kind: "other" });
		});
		return found;
	}

	// The places of a source that name an entity, of the same kinds: "change" for the entity of a call, of a component or of
	// a request, "unsure" for the same text elsewhere, "other" inside a longer text. request: text, path, project, entity, data
	function entity(request) {
		var text = String(request.text), path = String(request.path), name = request.entity, found = [];
		var word = new RegExp("(^|[^A-Za-z0-9_$])" + name.replace(/\$/g, "\\$") + "(?![A-Za-z0-9_$])");
		if (!word.test(text)) return found;
		var source = open(request);
		if (!source.root) return yamlUsages(text, path, word);
		function kindOf(node) {
			if (node.v !== name) return word.test(node.v) ? "other" : "";
			var parent = node.parent, kids = parent.kids, key = parent.open === "{" && entries(parent).filter(function (entry) { return entry.key === node; })[0];
			if (request.data) return key && parent.parent && parent.parent.open === "{" && entryOf(parent.parent, "entities") ? "change" : "other";
			// a rule by entity: { TrackedItem: … }
			if (key) return key.short ? "" : "unsure";
			if (node.t === "id") return "";
			var named = parent.open === "attr" ? parent.name : (entries(parent).filter(function (entry) { return literal(entry.value) !== null && entry.value[0] === node; })[0] || {}).name;
			if (parent.open === "attr" || parent.open === "{" && named) {
				if (named !== "entity") return "unsure";
				var project = parent.open === "attr" ? parent.el.attrs.filter(function (item) { return item.name === "targetProject"; })[0] : entryOf(parent, "targetProject");
				var target = project && literal(project.value || project.kids);
				return !project || target === "" || target && target === request.project ? "change" : target === null ? "unsure" : "other";
			}
			// input.request.entity === "TrackedItem"
			var before = kids[node.index - 1], chain = before && /^[=!]==?$/.test(before.v) ? chainEnd(kids, node.index - 2).parts : [];
			return chain[chain.length - 1] === "entity" ? "change" : "unsure";
		}
		source.nodes.forEach(function (node) {
			if (!(node.t === "id" && node.v === name || node.t === "str" || node.t === "text" && node.parent.open === "`")) return;
			var kind = kindOf(node);
			if (kind) found.push(usageAt(text, path, node, kind));
		});
		return found;
	}

	// request: text, path, project (its name), field, entity, name (the new name), entities: { <entity>: [its fields] }, data: it holds the demonstration data
	function analyze(request) {
		var text = String(request.text), path = String(request.path), field = request.field, entity = request.entity;
		var word = new RegExp("(^|[^A-Za-z0-9_$])" + field.replace(/\$/g, "\\$") + "(?![A-Za-z0-9_$])");
		var found = [];
		if (!word.test(text.replace(/(^|[^\w$])(?:field|cell)_/g, "$1"))) return found;
		var owners = Object.keys(request.entities).filter(function (name) { return request.entities[name].indexOf(field) >= 0; });
		var source = open(request), root = source.root, nodes = source.nodes, assigned = source.assigned, endsStatement = source.endsStatement, entityOfChain = source.entityOfChain;
		var aliases = Object.create(null);

		// what an object holds is data, not the description of an entity: values={{ entity: "…" }}
		function isData(object) {
			var parent = object.parent;
			if (!parent || parent.open !== "{" && parent.open !== "attr") return false;
			var entry = parent.open === "attr" ? parent : entries(parent).filter(function (item) { return contains(item.value, object); })[0];
			return !!(entry && KEYED[entry.name]);
		}

		// entity: null when it is computed, "" for the one of another project
		function owner(keys, role, name, project) {
			var target = project && literal(project.value || project.kids);
			return { keys: keys, role: role, named: true, entity: !project || target === "" || target && target === request.project ? name : target === null ? null : "" };
		}

		// The object or the element that names the entity a place belongs to, with the keys that lead to the place
		function place(node) {
			var keys = [], role = "value";
			for (var at = node; at.parent; at = at.parent) {
				var parent = at.parent;
				if (parent.open === "{") {
					var entry = entries(parent).filter(function (item) { return item.key === at || contains(item.value, at); })[0];
					if (!entry) return { keys: keys, role: role, top: parent, at: at };
					if (entry.key === at) role = "key";
					else keys.unshift(entry.name);
					var named = entryOf(parent, "entity");
					// sourceField names a field of the entity around the related one
					if (named && !isData(parent) && !(keys.length === 1 && keys[0] === "sourceField")) return owner(keys, role, literal(named.value), entryOf(parent, "targetProject"));
				} else if (parent.open === "attr") {
					keys.unshift(parent.name);
					var own = attributeText(parent.el, "entity");
					if (own === undefined) return { keys: keys, role: role, top: parent, at: at };
					return owner(keys, role, own, parent.el.attrs.filter(function (item) { return item.name === "targetProject"; })[0]);
				} else if (parent.open !== "[") return { keys: keys, role: role, top: parent, at: at };
			}
			return { keys: keys, role: role, top: at, at: at };
		}

		// "field", "maybe" or "" for a place of an entity
		function holds(keys, role, exact) {
			var last = keys[keys.length - 1], inData = -1;
			keys.forEach(function (key, index) { if (inData < 0 && (DATA[key] || CONDITIONS[key])) inData = index; });
			if (role === "key") {
				if (!last || !KEYED[last]) return "";
				if (CONDITIONS[last] && /^(field|op|value)$/.test(field)) return "maybe";
				return inData >= 0 && DATA[keys[inData]] && inData < keys.length - 1 ? "" : "field";
			}
			if (inData >= 0) return CONDITIONS[keys[inData]] && last === "field" ? exact ? "field" : "maybe" : "";
			// orderBy of a grouped entity also takes count, key and value
			if (last === "orderBy" && /^(count|key|value)$/.test(field)) return "maybe";
			if (FIELD_KEYS[last]) return exact ? "field" : "maybe";
			return !last || TEXTS[last] || !exact ? "" : "maybe";
		}

		// the variables given as columns, filter or values to a component or a call of an entity
		nodes.forEach(function (node) {
			function given(name, value, owner, prefix) {
				if (!FIELD_KEYS[name] && !KEYED[name] && name !== "options") return;
				var chain = value.length && chainOf(value);
				if (chain && chain.indexOf("()") < 0) (aliases[textOf(chain)] || (aliases[textOf(chain)] = [])).push({ entity: owner, keys: prefix.concat([name]) });
			}
			if (node.open === "tag") {
				var own = attributeText(node, "entity");
				if (own !== undefined) {
					own = owner([], "", own, node.attrs.filter(function (item) { return item.name === "targetProject"; })[0]).entity;
					node.attrs.forEach(function (item) { given(item.name, item.kids, own, []); });
				}
			} else if (node.open === "{") {
				var named = entryOf(node, "entity");
				if (!named || isData(node)) return;
				var target = owner([], "", literal(named.value), entryOf(node, "targetProject")).entity;
				entries(node).forEach(function (entry) {
					given(entry.name, entry.value, target, []);
					var options = entry.name === "options" && entry.value.length === 1 && entry.value[0].open === "{" && entry.value[0];
					if (options) entries(options).forEach(function (option) { given(option.name, option.value, target, ["options"]); });
				});
			}
		});

		function ofAlias(chain, keys, role, exact) {
			var uses = aliases[textOf(chain)] || [], kinds = uses.map(function (use) {
				var kind = holds(use.keys.concat(keys), role, exact);
				return !kind || use.entity !== null && use.entity !== entity ? "other" : use.entity !== null && kind === "field" ? "change" : "unsure";
			});
			if (!kinds.length) return "";
			return kinds.every(function (kind) { return kind === kinds[0]; }) ? kinds[0] : "unsure";
		}
		// record: the chain that ends with .values, .labels or .key
		function ofRecord(record, from) {
			var known = entityOfChain(record.slice(0, -1), from, 0);
			if (known) return known === entity ? "change" : "";
			// a page shows the records of the entities; a Flow also reads what comes from elsewhere
			return owners.length === 1 && owners[0] === entity && record[record.length - 1] !== "key"
				&& (/\.svelte$/.test(path) || /(^|\/)EntityGateway\.flow\.js$/.test(path) && ofPayload(record)) ? "change" : "unsure";
		}
		// input.payload.values, the values the entity components send to EntityGateway
		function ofPayload(record) {
			function sent(text) { return /^input\.payload(\.|$)/.test(text); }
			var key = textOf(record);
			return sent(key) || !!assigned[key] && assigned[key].every(function (value) {
				return value.length > 2 && sent(value[0].v + value[1].v + value[2].v);
			});
		}
		function isRecord(chain) { return /^(values|labels|key)$/.test(chain[chain.length - 1]); }

		function kindOf(node, exact) {
			var kids = node.parent.kids, before = kids[node.index - 1];
			if (node.t === "id" && before && before.t === "p" && /^\??\.$/.test(before.v)) {
				var chain = chainEnd(kids, node.index - 2).parts;
				if (isRecord(chain)) return ofRecord(chain, node);
				var given = ofAlias(chain, [], "key", true);
				return given === "other" ? "" : given;
			}
			if (exact && node.t === "str" && node.parent.open === "[" && kids.length === 1 && node.parent.index > 0) {
				var around = node.parent.parent.kids, end = node.parent.index - 1, indexed = chainEnd(around, around[end].v === "?." ? end - 1 : end).parts;
				if (isRecord(indexed)) return ofRecord(indexed, node);
			}
			var at = place(node);
			if (request.data) {
				return at.role === "key" && at.keys.length === 2 && at.keys[0] === "entities" ? at.keys[1] === entity ? "change" : "" : "other";
			}
			if (at.role === "value" && node.t === "id") {
				// { dueDate } written short in values: the key is the field, the variable keeps its name
				if (!node.parent.open || node.parent.open !== "{" || !entries(node.parent).some(function (entry) { return entry.short && entry.key === node; })) return "";
				at.role = "key";
			}
			if (at.named) {
				var kind = holds(at.keys, at.role, exact);
				if (!kind) return "";
				// a field of another entity, or one read through a relation
				if (at.entity !== null && at.entity !== entity) return exact || !at.entity ? "" : "unsure";
				return at.entity && kind === "field" ? "change" : "unsure";
			}
			var object = at.at, list = at.top && at.top.kids || [], index = object && object.index;
			if (object) {
				var sign = list[index - 1], next = list[index + 1];
				if (sign && sign.v === "=") {
					var given = ofAlias(chainEnd(list, index - 2).parts, at.keys, at.role, exact);
					if (given) return given;
				}
				// const { dueDate } = row.values
				if (object.open === "{" && next && next.v === "=" && at.role === "key" && !at.keys.length) {
					var value = [];
					for (var i = index + 2; i < list.length && !endsStatement(list, i, index + 2); i++) value.push(list[i]);
					var source = chainOf(value);
					if (source && isRecord(source)) return ofRecord(source, node);
				}
			}
			// values: { due: … } or { field: "due", op: … } prepared for an entity nothing names here
			if (at.role === "key" && /^(filter|where|defaults|values)$/.test(at.keys[at.keys.length - 1])) return "unsure";
			if (at.role === "value" && at.keys[at.keys.length - 1] === "field" && node.t === "str" && node.parent.open === "{" && entryOf(node.parent, "op")) return "unsure";
			// the access rules of the project: a scope that names a former field would hide or show the wrong records
			if (exact && /(^|\/)entityAccess\.block\.js$/.test(path)) return "unsure";
			return "other";
		}

		function tell(node, kind, prefix) {
			if (!kind) return;
			var usage = usageAt(text, path, node, kind);
			if (kind === "change") {
				usage.start = node.s; usage.end = node.e;
				usage.value = node.t === "str" ? text.charAt(node.s) + request.name + text.charAt(node.s) : short(node) ? request.name + ": " + field : (prefix || "") + request.name;
			}
			found.push(usage);
		}
		function short(node) { return node.parent.open === "{" && entries(node.parent).some(function (entry) { return entry.short && entry.key === node; }); }

		if (!root) {
			return yamlUsages(text, path, word);
		}
		nodes.forEach(function (node) {
			var before = node.parent && node.parent.kids && node.parent.kids[node.index - 1];
			var custom = /^(field_|cell_)(.*)$/.exec(node.open === "attr" ? node.name : node.t === "id" && before && before.v === "snippet" ? node.v : "");
			if (custom && custom[2] === field) {
				// {#snippet field_due(…)} or field_due={…} of a form or a table of the entity
				var element = elementOf(node), own = element && attributeText(element, "entity");
				if (own === undefined || own === null || own === entity) tell(node, own === entity && node.t === "id" ? "change" : "unsure", custom[1]);
				return;
			}
			if (node.t === "id" && node.v === field) tell(node, kindOf(node, true), "");
			else if (node.t === "str" && node.v === field) tell(node, kindOf(node, true), "");
			else if ((node.t === "str" || node.t === "text") && word.test(node.v)) {
				// inside a longer text: an expression kept as text, a path through a relation, else words of a message
				if (new RegExp("values\\??\\.(" + field.replace(/\$/g, "\\$") + ")(?![A-Za-z0-9_$])").test(node.v)) tell(node, "unsure");
				else if (node.t === "str" && /^[\w$.+ -]+$/.test(node.v) && kindOf(node, false) === "unsure") tell(node, "unsure");
			}
		});
		return found;
	}

	// The source with the usages to change written with the new name
	function rename(text, usages) {
		usages.filter(function (usage) { return usage.kind === "change"; }).sort(function (a, b) { return b.start - a.start; })
			.forEach(function (usage) { text = text.substring(0, usage.start) + usage.value + text.substring(usage.end); });
		return text;
	}

	return { analyze: analyze, entity: entity, open: open, rename: rename };
}());
