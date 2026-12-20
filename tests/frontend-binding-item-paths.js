// A property that describes the items of a list (the columns of a table) names, in one field of its items, a path of
// one item of the array a sibling property holds (items.properties.path: kind "path", current "item", sourceProperty
// "source"). Its editor offers these paths: the definition given to the picker lists them when the schema of that
// array is known, and is left as it is when it is not (the path is then typed).
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const modules = path.join(__dirname, "../_flow/modules");
const load = (name) => vm.runInNewContext(fs.readFileSync(path.join(modules, name), "utf8"), {});
const service = load("frontend-catalog-service.js");
const schemas = load("schema-utils.js");
const plain = (value) => value === undefined ? undefined : JSON.parse(JSON.stringify(value));
const same = (actual, expected, message) => assert.deepEqual(plain(actual), plain(expected), message);
const schemaEnv = {
	normalizeTree: (value) => value === undefined ? undefined : plain(value),
	objectPathParts: (text) => String(text).replace(/\[(\d+)\]/g, ".$1").split(".").filter(Boolean),
	isRuntimeHandle: () => false,
	runtimeHandleType: () => ""
};
const env = {
	normalizeTree: schemaEnv.normalizeTree,
	cloneTree: plain,
	schemaPaths: (schema, prefix) => schemas.paths(schema, prefix, schemaEnv),
	schemaArrayPaths: (schema, prefix) => schemas.arrayPaths(schema, prefix, schemaEnv),
	schemaLeafEntries: (schema, prefix) => schemas.leafEntries(schema, prefix, schemaEnv),
	schemaSimpleType: (schema) => schemas.simpleType(schema, schemaEnv),
	schemaAtPath: (schema, at) => schemas.atPath(schema, at, schemaEnv),
	schemaIsLeaf: schemas.isLeaf,
	schemaIsMetaKey: schemas.isMetaKey
};

const order = { type: "object", properties: {
	id: { type: "string" },
	customer: { type: "string" },
	total: { type: "number" },
	address: { type: "object", properties: { city: { type: "string" }, zip: { type: "string" } } },
	lines: { type: "array", items: { type: "object", properties: { sku: { type: "string" } } } }
} };
const replySource = { category: "local", name: "reply", scopeId: "home" };
const untypedSource = { category: "local", name: "anything", scopeId: "home" };
const bindingSources = [
	{ category: "local", id: "reply", label: "page.reply", source: replySource,
		schema: { type: "object", properties: { orders: { type: "array", items: order }, total: { type: "integer" } } } },
	{ category: "local", id: "anything", label: "page.anything", source: untypedSource, schema: { type: "object" } },
	{ category: "action", id: "load", label: "load", source: { category: "action", actionId: "load" } },
	{ category: "route", id: "route", label: "Current route", source: { category: "route", value: "route" } }
];
const columns = (pathField) => ({
	label: "Columns", kind: "binding", type: "array", literalType: "array", default: [],
	items: { type: "object", properties: {
		path: Object.assign({ label: "Path", kind: "path", current: "item", sourceProperty: "source" }, pathField || {}),
		label: { label: "Label", labelOf: "path" },
		format: { label: "Format", optional: true, suggestions: ["text", "number"] }
	} },
	bindingSources
});
const definition = columns();
const original = JSON.stringify(definition);
const actionSchemas = { load: { type: "object", properties: { rows: { type: "array", items: { type: "object", properties: {
	sku: { type: "string" }, stock: { type: "integer" } } } } } } };
const context = service.bindingSchemaContext({ model: { clientActions: [] }, tree: {} }, actionSchemas);
const property = (name) => ({ kind: "property", name });
const from = (source, ...names) => ({ mode: "source", source, path: names.map(property) });
const enriched = (props, declared) => service.enrichBindingDefinition(declared || definition, context, env, { props });
const pathsOf = (props, declared) => enriched(props, declared).items.properties.path.paths;

// The Source reads an array whose items have a schema: each field of one item is a path, an object by its own fields
// (address.city), and no position of an array inside the item.
same(pathsOf({ source: from(replySource, "orders") }), [
	{ path: "id", type: "string" }, { path: "customer", type: "string" }, { path: "total", type: "number" },
	{ path: "address", type: "object" }, { path: "address.city", type: "string" }, { path: "address.zip", type: "string" },
	{ path: "lines", type: "array" }
]);
// The other fields of an item, and the sources of the property itself, are what they were.
const whole = enriched({ source: from(replySource, "orders") });
same(whole.items.properties.label, definition.items.properties.label);
same(whole.items.properties.format, definition.items.properties.format);
assert.equal(whole.bindingSources.length, bindingSources.length);
assert.equal(whole.items.properties.path.sourceProperty, "source");
assert.equal(JSON.stringify(definition), original, "the definition of the provider is not modified");

// A block that reads row[path] only declares it (nested: false): the fields of the item itself.
same(pathsOf({ source: from(replySource, "orders") }, columns({ nested: false })).map((entry) => entry.path),
	["id", "customer", "total", "address", "lines"]);

// The result of a call (its schema comes with the action), read at a path.
same(pathsOf({ source: from({ category: "action", actionId: "load" }, "rows") }),
	[{ path: "sku", type: "string" }, { path: "stock", type: "integer" }]);

// Rows written in the property itself: the fields of its first item.
same(pathsOf({ source: { mode: "literal", value: [{ id: "A-1", address: { city: "Paris" } }] } }).map((entry) => entry.path),
	["id", "address", "address.city"]);

// Nothing to list: the definition is returned with the items it declares, and the path is typed.
const unknown = [
	["a source without a schema for its items", { source: from(untypedSource, "orders") }],
	["a source that is no array", { source: from(replySource, "total") }],
	["an array of texts", { source: { mode: "literal", value: ["a", "b"] } }],
	["an empty literal", { source: { mode: "literal", value: [] } }],
	["a source the picker does not list", { source: from({ category: "local", name: "gone", scopeId: "home" }, "orders") }],
	["a composed value", { source: { mode: "expression", parts: [{ kind: "literal", value: "x" }] } }],
	["no Source", {}],
	["no properties", undefined]
];
unknown.forEach(([what, props]) => {
	const result = enriched(props);
	assert.equal(result.items, definition.items, what + ": the items stay the declared ones");
	assert.equal(result.items.properties.path.paths, undefined, what);
});

// A property without described items, or whose items name no path of a sibling, is untouched.
const plainList = { kind: "binding", type: "array", bindingSources };
assert.equal(enriched({ source: from(replySource, "orders") }, plainList).items, undefined);
const texts = { kind: "binding", type: "array", items: { type: "object", properties: { label: { label: "Label" } } }, bindingSources };
assert.equal(enriched({ source: from(replySource, "orders") }, texts).items, texts.items);

// The same definition enriched in its document (every node, or the one of a picker) lists the same paths.
const document = {
	model: { clientActions: [] },
	tree: { children: [
		{ id: "orders", type: "DataTable", sourceMutationPath: "frontAst.slots.structure.children[0]",
			props: { source: from(replySource, "orders") }, propertyDefinitions: { columns: columns() } },
		{ id: "other", type: "DataTable", sourceMutationPath: "frontAst.slots.structure.children[1]",
			props: { source: from(untypedSource) }, propertyDefinitions: { columns: columns() } }
	] }
};
const documentText = JSON.stringify(document);
const walked = service.enrichBindingSources(document, actionSchemas, env, {});
same(walked.tree.children[0].propertyDefinitions.columns.items.properties.path.paths,
	pathsOf({ source: from(replySource, "orders") }));
assert.equal(walked.tree.children[1].propertyDefinitions.columns.items.properties.path.paths, undefined);
assert.equal(JSON.stringify(document), documentText, "enrichment never modifies the provider document");
const targeted = service.enrichBindingSources(document, actionSchemas, env,
	{ property: "columns", bindingTargetPath: "frontAst.slots.structure.children[0]", bindingDetail: "lazy" });
same(targeted.tree.children[0].propertyDefinitions.columns.items.properties.path.paths.map((entry) => entry.path),
	["id", "customer", "total", "address", "address.city", "address.zip", "lines"],
	"the paths of the items are listed whatever the detail asked for the sources");

console.log("frontend-binding-item-paths OK");
