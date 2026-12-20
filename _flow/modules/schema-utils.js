(function () {
	function addUnique(array, value) {
		if (array.indexOf(value) === -1) {
			array.push(value);
		}
	}

	function joinPath(base, leaf) {
		base = String(base || "");
		leaf = String(leaf || "");
		if (base === "") {
			return leaf;
		}
		if (leaf === "") {
			return base;
		}
		return base + "." + leaf;
	}

	function arrayItemPath(prefix) {
		prefix = String(prefix || "");
		return prefix ? prefix + "[0]" : "[0]";
	}

	function valueType(value) {
		if (value === null || value === undefined) {
			return "null";
		}
		if (Object.prototype.toString.call(value) === "[object Array]") {
			return "array";
		}
		if (typeof value === "object") {
			return "object";
		}
		if (typeof value === "number") {
			return Math.floor(value) === value ? "integer" : "number";
		}
		if (typeof value === "boolean") {
			return "boolean";
		}
		return "string";
	}

	function merge(left, right) {
		if (!left) {
			return right;
		}
		if (!right) {
			return left;
		}
		if (left.type === "unknown") {
			return right;
		}
		if (right.type === "unknown") {
			return left;
		}
		if (left.type !== right.type) {
			return { type: "unknown" };
		}
		if (left.type === "object") {
			var properties = {};
			Object.keys(left.properties || {}).forEach(function (key) {
				properties[key] = left.properties[key];
			});
			Object.keys(right.properties || {}).forEach(function (key) {
				properties[key] = merge(properties[key], right.properties[key]);
			});
			return { type: "object", properties: properties };
		}
		if (left.type === "array") {
			return { type: "array", items: merge(left.items, right.items) || { type: "unknown" } };
		}
		return left;
	}

	function infer(value, depth, env) {
		if (env.isRuntimeHandle(value)) {
			return { type: "handle<" + env.runtimeHandleType(value) + ">", handle: true };
		}
		value = env.normalizeTree(value);
		depth = depth || 0;
		if (depth > 8) {
			return { type: "unknown" };
		}
		var type = valueType(value);
		if (type === "array") {
			var itemSchema = null;
			for (var i = 0; i < value.length && i < 12; i++) {
				itemSchema = merge(itemSchema, infer(value[i], depth + 1, env));
			}
			return { type: "array", items: itemSchema || { type: "unknown" } };
		}
		if (type === "object") {
			var properties = {};
			Object.keys(value || {}).slice(0, 120).forEach(function (key) {
				properties[key] = infer(value[key], depth + 1, env);
			});
			return { type: "object", properties: properties };
		}
		return { type: type };
	}

	// The schema of the result of a Flow, read from a sample of it: the first items of a list, the first values of a
	// map, a bounded depth and a bounded number of objects, whatever the size of the result. The result is read where
	// it is, never copied, and an object met again inside itself is left unknown (the answer writes "[Circular]").
	var SAMPLE_ITEMS = 12, SAMPLE_DEPTH = 8, SAMPLE_OBJECTS = 2000;
	// An object is told by its fields when their names are names and stay few. Any other one is a map, whose keys are
	// data (an e-mail, an identifier, a date): they are never written, only what their values share.
	var PLAIN_KEY = /^[A-Za-z_][A-Za-z0-9_]*$/, PLAIN_KEYS = 40;

	function plainKeys(keys) {
		if (keys.length > PLAIN_KEYS) {
			return false;
		}
		for (var i = 0; i < keys.length; i++) {
			if (!PLAIN_KEY.test(keys[i])) {
				return false;
			}
		}
		return true;
	}

	function inferSample(value, env) {
		return sampleSchema(value, env, { objects: SAMPLE_OBJECTS, inside: [] }, 0);
	}

	function sampleSchema(value, env, state, depth) {
		value = env.jsValue(value);
		if (value === null || value === undefined) {
			return { type: "null" };
		}
		if (typeof value === "bigint") {
			return { type: "integer" };
		}
		if (typeof value !== "object") {
			return { type: typeof value === "function" ? "unknown" : valueType(value) };
		}
		if (env.isRuntimeHandle(value)) {
			return { type: "handle<" + env.runtimeHandleType(value) + ">", handle: true };
		}
		// a Java object is written as its text
		if (env.isHostObject(value)) {
			return { type: "string" };
		}
		if (depth > SAMPLE_DEPTH || state.objects <= 0 || state.inside.indexOf(value) !== -1) {
			return { type: "unknown" };
		}
		state.objects--;
		state.inside.push(value);
		var schema, shared = null, i;
		if (Object.prototype.toString.call(value) === "[object Array]") {
			for (i = 0; i < value.length && i < SAMPLE_ITEMS; i++) {
				shared = complete(shared, sampleSchema(value[i], env, state, depth + 1), true);
			}
			schema = { type: "array", items: shared || { type: "unknown" } };
		} else {
			var keys = Object.keys(value);
			if (plainKeys(keys)) {
				schema = { type: "object", properties: {} };
				for (i = 0; i < keys.length; i++) {
					schema.properties[keys[i]] = sampleSchema(value[keys[i]], env, state, depth + 1);
				}
			} else {
				for (i = 0; i < keys.length && i < SAMPLE_ITEMS; i++) {
					shared = complete(shared, sampleSchema(value[keys[i]], env, state, depth + 1), true);
				}
				schema = { type: "object", additionalProperties: shared || { type: "unknown" } };
			}
		}
		state.inside.pop();
		return schema;
	}

	function isBlank(schema) {
		return schema.type === "unknown" || schema.type === "null";
	}

	function isContainer(schema) {
		return schema.type === "object" || schema.type === "array";
	}

	function isMap(schema) {
		return !schema.properties && !!schema.additionalProperties && typeof schema.additionalProperties === "object";
	}

	// The known schema with one of its keys set: what a human added to the file (a description) stays.
	function revised(known, key, value, without) {
		var out = {};
		Object.keys(known).forEach(function (name) {
			if (name !== without) {
				out[name] = known[name];
			}
		});
		out[key] = value;
		return out;
	}

	// What is known of a result, completed by what a later one shows. Nothing known is lost: a value that is null,
	// missing or not told takes nothing away, an object or a list stays one whatever comes next, a text, a number or
	// a boolean keeps the type first seen (an integer and a number are numbers), and a map stays a map. Runs converge:
	// once each result was seen, seeing them again changes nothing. The order counts for scalars only: {x:1} then
	// {x:"s"} gives an integer, the reverse a string. Inside one sample (the items of a list), two scalar types leave
	// the type unknown.
	function complete(known, seen, sameSample) {
		if (!known) {
			return seen;
		}
		if (!seen || isBlank(seen)) {
			return known;
		}
		if (isBlank(known)) {
			return seen;
		}
		if (known.type === seen.type) {
			if (known.type === "object") {
				return completeObject(known, seen, sameSample);
			}
			return known.type === "array"
				? revised(known, "items", complete(known.items, seen.items, sameSample) || { type: "unknown" })
				: known;
		}
		var numbers = { integer: true, number: true };
		if (numbers[known.type] === true && numbers[seen.type] === true) {
			return revised(known, "type", "number");
		}
		if (isContainer(known)) {
			return known;
		}
		if (isContainer(seen)) {
			return seen;
		}
		return sameSample === true ? { type: "unknown" } : known;
	}

	function completeObject(known, seen, sameSample) {
		var properties = {}, values = null, map = isMap(known) || isMap(seen);
		[known, seen].forEach(function (side) {
			if (isMap(side)) {
				values = complete(values, side.additionalProperties, sameSample);
				return;
			}
			Object.keys(side.properties || {}).forEach(function (key) {
				// a field may be named as a member every object has (constructor, toString)
				var own = Object.prototype.hasOwnProperty.call(properties, key) ? properties[key] : null;
				properties[key] = complete(own, side.properties[key], sameSample);
			});
		});
		var keys = Object.keys(properties);
		if (!map && plainKeys(keys)) {
			return revised(known, "properties", properties);
		}
		keys.forEach(function (key) {
			values = complete(values, properties[key], sameSample);
		});
		return revised(known, "additionalProperties", values || { type: "unknown" }, "properties");
	}

	function isMetaKey(key) {
		return {
			type: true,
			description: true,
			longDescription: true,
			required: true,
			"default": true,
			nullable: true,
			enum: true,
			format: true,
			example: true,
			examples: true,
			items: true,
			properties: true,
			additionalProperties: true
		}[key] === true;
	}

	function isLeaf(value) {
		if (value === null || value === undefined) {
			return true;
		}
		if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
			return true;
		}
		if (Object.prototype.toString.call(value) === "[object Array]") {
			return true;
		}
		if (typeof value === "object" && value.type && value.type !== "object" && !value.properties) {
			if (value.type === "array" && value.items) {
				return false;
			}
			return true;
		}
		return false;
	}

	// Paths, array paths and leaves of a schema: the schema is made plain once, then walked (a copy at each level made
	// the walk quadratic on large schemas); each list keeps the first occurrence of a path.
	function uniqueList() {
		var list = [];
		var seen = Object.create(null);
		return {
			list: list,
			add: function (value) {
				if (!seen[value]) {
					seen[value] = true;
					list.push(value);
				}
			}
		};
	}

	function paths(schema, prefix, env) {
		var out = uniqueList();
		collectPaths(env.normalizeTree(schema), String(prefix || ""), out);
		return out.list;
	}

	function collectPaths(schema, prefix, out) {
		if (schema && typeof schema === "object" && schema.type === "array") {
			if (prefix) {
				out.add(prefix);
			}
			if (schema.items) {
				collectPaths(schema.items, arrayItemPath(prefix), out);
			}
			return;
		}
		if (isLeaf(schema)) {
			if (prefix) {
				out.add(prefix);
			}
			return;
		}
		var source = schema.properties || schema;
		var filterMeta = !schema.properties;
		var keys = Object.keys(source || {}).filter(function (key) {
			return !filterMeta || !isMetaKey(key);
		});
		if (prefix) {
			out.add(prefix);
		}
		keys.forEach(function (key) {
			var childPrefix = joinPath(prefix, key);
			var child = source[key];
			if (isLeaf(child)) {
				out.add(childPrefix);
			} else {
				collectPaths(child, childPrefix, out);
			}
		});
	}

	function simpleType(schema, env) {
		return plainSimpleType(env.normalizeTree(schema));
	}

	function plainSimpleType(schema) {
		if (!schema || typeof schema !== "object") {
			return schema === null ? "null" : typeof schema;
		}
		if (schema.type) {
			return String(schema.type);
		}
		if (schema.properties) {
			return "object";
		}
		return "unknown";
	}

	function arrayPaths(schema, prefix, env) {
		var out = uniqueList();
		collectArrayPaths(env.normalizeTree(schema), String(prefix || ""), out);
		return out.list;
	}

	function collectArrayPaths(schema, prefix, out) {
		if (!schema || typeof schema !== "object") {
			return;
		}
		if (schema.type === "array") {
			if (prefix) {
				out.add(prefix);
			}
			if (schema.items) {
				collectArrayPaths(schema.items, arrayItemPath(prefix), out);
			}
			return;
		}
		if (isLeaf(schema)) {
			return;
		}
		var source = schema.properties || schema;
		var filterMeta = !schema.properties;
		Object.keys(source || {}).filter(function (key) {
			return !filterMeta || !isMetaKey(key);
		}).forEach(function (key) {
			collectArrayPaths(source[key], joinPath(prefix, key), out);
		});
	}

	function leafEntries(schema, prefix, env) {
		var out = [];
		collectLeafEntries(env.normalizeTree(schema), String(prefix || ""), out);
		return out;
	}

	// options: { limit (20 by default), balanced }. Balanced, the paths kept under the limit are taken in turn from each
	// root branch (out.page, out.error...) in their order, then listed in the order of the schema, and pathsOmitted
	// counts the others: a long first branch no longer hides the rows of a page or the fields of an error.
	function summary(schema, env, options) {
		// These walkers only read the schema. Normalize once at the boundary,
		// retaining Java-value conversion without copying it for each result list.
		schema = env.normalizeTree(schema);
		var paths = uniqueList(), arrays = uniqueList(), leaves = [];
		collectPaths(schema, "", paths);
		collectArrayPaths(schema, "", arrays);
		collectLeafEntries(schema, "", leaves);
		var limit = options && options.limit > 0 ? options.limit : 20;
		if (!options || options.balanced !== true) {
			return { type: plainSimpleType(schema), paths: paths.list.slice(0, limit),
				arrayPaths: arrays.list.slice(0, limit), leafPaths: leaves.slice(0, limit) };
		}
		var out = { type: plainSimpleType(schema), paths: balancedSelection(paths.list, limit, String),
			arrayPaths: balancedSelection(arrays.list, limit, String),
			leafPaths: balancedSelection(leaves, limit, function (entry) { return entry.path; }) };
		if (paths.list.length > out.paths.length) {
			out.pathsOmitted = paths.list.length - out.paths.length;
		}
		return out;
	}

	function balancedSelection(items, limit, pathOf) {
		if (items.length <= limit) {
			return items.slice(0);
		}
		var groups = [], byRoot = {};
		items.forEach(function (item, index) {
			var root = String(pathOf(item)).split(/[.\[]/)[0];
			if (!byRoot[root]) {
				byRoot[root] = [];
				groups.push(byRoot[root]);
			}
			byRoot[root].push(index);
		});
		var kept = [];
		for (var round = 0; kept.length < limit; round++) {
			for (var g = 0; g < groups.length && kept.length < limit; g++) {
				if (round < groups[g].length) {
					kept.push(groups[g][round]);
				}
			}
		}
		return kept.sort(function (a, b) { return a - b; }).map(function (index) { return items[index]; });
	}

	function collectLeafEntries(schema, prefix, out) {
		if (!schema || typeof schema !== "object") {
			if (prefix) {
				out.push({ path: prefix, type: plainSimpleType(schema) });
			}
			return;
		}
		if (schema.type === "array") {
			if (schema.items) {
				collectLeafEntries(schema.items, arrayItemPath(prefix), out);
			}
			return;
		}
		if (isLeaf(schema)) {
			if (prefix) {
				out.push({ path: prefix, type: plainSimpleType(schema) });
			}
			return;
		}
		var source = schema.properties || schema;
		var filterMeta = !schema.properties;
		Object.keys(source || {}).filter(function (key) {
			return !filterMeta || !isMetaKey(key);
		}).forEach(function (key) {
			collectLeafEntries(source[key], joinPath(prefix, key), out);
		});
	}

	function atPath(schema, path, env) {
		if (!schema) {
			return null;
		}
		var current = schema;
		var text = String(path || "");
		if (text === "") {
			return current;
		}
		var parts = env.objectPathParts(text);
		for (var i = 0; i < parts.length; i++) {
			if (!current) {
				return null;
			}
			if (current.type === "array" && current.items) {
				current = current.items;
				if (/^\d+$/.test(String(parts[i]))) {
					continue;
				}
			}
			var source = current.properties || current;
			current = Object.prototype.hasOwnProperty.call(source, parts[i]) ? source[parts[i]]
				: current.type === "object" && current.additionalProperties && typeof current.additionalProperties === "object" ? current.additionalProperties : null;
		}
		return current || null;
	}

	function unwrapDocument(schema, env) {
		schema = env.normalizeTree(schema);
		if (!schema) {
			return schema;
		}
		if (schema.type === "object" && schema.properties && schema.properties.document) {
			return schema.properties.document;
		}
		if (!schema.type && schema.document !== undefined && Object.keys(schema).length === 1) {
			return schema.document;
		}
		return schema;
	}

	function hasContent(schema) {
		if (!schema) {
			return false;
		}
		if (schema.type && schema.type !== "object") {
			return true;
		}
		return Object.keys(schema.properties || {}).length > 0;
	}

	function score(schema, env) {
		schema = env.normalizeTree(schema);
		if (!schema) {
			return 0;
		}
		if (schema.type === "unknown" || schema.type === "null") {
			return 0;
		}
		if (schema.type === "array") {
			return score(schema.items, env);
		}
		if (schema.type === "object" || schema.properties) {
			// a map (keys that are data, values of one schema) is known as such, whatever its values
			var out = isMap(schema) ? 1 : 0;
			Object.keys(schema.properties || {}).forEach(function (key) {
				out += score(schema.properties[key], env);
			});
			return out;
		}
		return schema.type ? 1 : 0;
	}

	function assignAtPath(root, path, schema) {
		if (!path || !schema) {
			return;
		}
		var parts = String(path).split(".");
		var current = root;
		for (var i = 0; i < parts.length - 1; i++) {
			var part = parts[i];
			current.type = "object";
			current.properties = current.properties || {};
			if (!current.properties[part]) {
				current.properties[part] = { type: "object", properties: {} };
			}
			current = current.properties[part];
		}
		current.type = "object";
		current.properties = current.properties || {};
		var leaf = parts[parts.length - 1];
		current.properties[leaf] = merge(current.properties[leaf], schema) || schema;
	}

	function item(schema) {
		return schema && schema.type === "array" && schema.items ? schema.items : schema;
	}

	function object(schema, env) {
		schema = env.normalizeTree(schema || {});
		if (schema.type) {
			return schema;
		}
		return {
			type: "object",
			properties: schema
		};
	}

	return {
		valueType: valueType,
		merge: merge,
		infer: infer,
		inferSample: inferSample,
		complete: complete,
		isMetaKey: isMetaKey,
		isLeaf: isLeaf,
		paths: paths,
		simpleType: simpleType,
		arrayPaths: arrayPaths,
		leafEntries: leafEntries,
		summary: summary,
		atPath: atPath,
		unwrapDocument: unwrapDocument,
		hasContent: hasContent,
		score: score,
		assignAtPath: assignAtPath,
		item: item,
		object: object
	};
}())
