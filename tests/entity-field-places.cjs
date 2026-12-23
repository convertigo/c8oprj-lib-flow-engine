"use strict";
// The places a field of the data model goes through in a Flow, there or missing, and what nothing proves told as such.
const assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path");
const load = (name) => eval(fs.readFileSync(path.join(__dirname, "../_flow/modules", name), "utf8"));
const usages = load("entity-field-usages.js"), places = load("entity-field-places.js");
const entities = { Order: ["client", "amount", "label"], Client: ["name", "label"] };

// "place state line", with the name when it is not the one of the field, "*" for a whole record and "?" for a doubt
function read(lines, field = "label", entity = "Order", file = "_flow/flows/demo.flow.js") {
	return places.analyze({ project: "App", text: lines.join("\n"), path: file, field, entity, entities }, usages);
}
const brief = (found, field) => found.map((one) => one.place + " " + one.state + " " + one.line + (one.whole ? "*" : "") + (one.name && one.name !== field ? " " + one.name : "") + (one.sure ? "" : "?"));
function told(lines, expected, field = "label", entity, file) {
	const found = read(lines, field, entity, file);
	assert.deepEqual(brief(found, field), expected, lines.join("\n") + "\n" + JSON.stringify(found, null, 1));
	found.forEach((one) => { assert.equal(!one.sure, !!one.reason); assert.ok(lines[one.line - 1].includes(one.text)); });
}
const flow = (body, inputs = "id: { type: \"string\" }") => ["const _flow = { sourceVersion: 3, inputs: { " + inputs + " } }", "function demo({ input, config, result }) {", ...body, "}"];
const LIST = 'const page = entity.list({ entity: "Order" })', ONE = 'const row = entity.read({ entity: "Order", key: { id: input.id } })';
const CLIENT = 'const client = entity.read({ entity: "Client", key: { id: row.values.client } })';

// a field that goes everywhere, then one that goes nowhere yet: the same places
const create = [
	"const _flow = {", "  sourceVersion: 2,", "  inputs: {", '    text: { type: "any" },', '    amount: { type: "any" },', "  },", "}", "",
	"function demo({ input, config, result }) {", "  local.label = input.text.trim()", "  local.row = entity.save({", '    entity: "Order",', "    key: {},", "    values: {",
	'      amount: input.amount + "",', "      label: local.label,", "    },", "  })", "  return {", "    order: {", "      id: local.row.key.id,",
	"      title: local.row.values.label,", "      amount: Number(local.row.values.amount),", "    },", "  }", "}"];
told(create, ["input present 4 text", "save present 16", "response present 22 title"]);
told(create, ["input missing 3", "save missing 16", "response missing 23"], "due");
told(create, ["input present 5", "save present 15", "response present 23"], "amount");

// an answer without the field, beside one that has it
told(flow([LIST, "const short = page.rows.map(row => ({ id: row.key.id, amount: row.values.amount }))", "const long = page.rows.map((row) => ({", "  amount: row.values.amount,", "  label: row.values.label,", "}))", "return { short, long }"]),
	["response missing 4", "response present 7"]);
told(flow([LIST, "local.items = list.map({", "  items: page.rows,", "  select: { id: current.key.id, amount: current.values.amount },", "})", "result.items = local.items"]), ["response missing 6"]);

// two entities with the same field
told(flow([ONE, CLIENT, "return {", "  order: { label: row.values.label },", "  client: { label: client.values.label },", "}"]), ["response present 6"]);
told(flow([ONE, CLIENT, "return {", "  order: { label: row.values.label },", "  client: { label: client.values.label },", "}"]), ["response present 7"], "label", "Client");
told(flow([ONE, CLIENT, "return { amount: row.values.amount, label: client.values.label }"]), ["response present 5?"]);
told(flow([LIST, 'const clients = entity.list({ entity: "Client" })', "const out = []", "for (const one of clients.rows) {", "  out.push({ label: one.values.label })", "}",
	"for (const one of page.rows) {", "  out.push({ label: one.values.label })", "}", "return { out }"]), ["response present 10"]);
told(flow(['let one = entity.read({ entity: "Order", key: { id: 1 } })', 'one = entity.read({ entity: "Client", key: { id: 1 } })', "return { label: one.values.label }"]), ["response present 5?"]);

// a record given whole, copied, or read under another name
told(flow([ONE, "return row"]), ["response present 4*"]);
told(flow([LIST, "return { items: page.rows, total: page.total }"]), ["response present 4*"]);
told(flow(['return entity.list({ entity: "Order" })']), ["response present 3*"]);
told(flow([ONE, "return { ...row.values, id: row.key.id }"]), ["response present 4*"]);
told(flow([ONE, "const { label: title, amount } = row.values", "return { title, amount }"]), ["other present 4", "response present 5 title"]);
told(flow([ONE, "const values = row.values", 'return { title: values["label"] }']), ["response present 5 title"]);
told(flow(['const total = entity.count({ entity: "Order" })', "return { total }"]), []);

// fields given one by one, a value given later, a variable given twice
told(flow([ONE, "result.label = row.values.label"]), ["response present 4"]);
told(flow([ONE, "result.amount = row.values.amount"]), ["response missing 4"]);
told(flow([ONE, "const out = { amount: row.values.amount }", "out.label = row.values.label", "return out"]), ["response present 5"]);
told(flow([ONE, "const out = { amount: row.values.amount }", "if (input.id) {", "  out.label = row.values.label", "}", "return out"]), ["response present 6?"]);
told(flow([ONE, "let out = { label: row.values.label }", "out = {}", "return out"]), ["response present 4?"]);
told(flow(["const v = {}", 'entity.save({ entity: "Order", values: v })', "v.label = input.id"]), ["save missing 4", "other present 5"]);
told(flow(["const v = {}", "v.label = input.id", 'entity.save({ entity: "Order", values: v })']), ["input present 1 id", "save present 4"]);
told(flow(["let v = null", "if (input.id) {", "  v = input.id", "}", 'entity.save({ entity: "Order", values: { label: v } })']), ["input present 1 id?", "save present 7"]);
told(flow(["const v = input.values || {}", 'entity.save({ entity: "Order", values: { label: v.label } })'], "values: {}"), ["input present 1 values?", "save present 4"]);
// a field to add goes by itself where the record is whole, and an object that has "items" is no loop
told(flow([ONE, "return row"]), ["response missing 4*"], "due");
told(flow([ONE, 'const c = entity.list({ entity: "Client" })', "result.rows = list.map({ items: c.rows, select: { items: row, label: current.values.label } })"]), ["response present 5*"]);

// branches, replacements, parameters and disabled steps are no certainty
const SAVE = (values) => 'entity.save({ entity: "Order", values: ' + values + " })";
told(flow(["const x = input.id", "result.x = keep({ x: 1 })"]).concat("function keep({ x }) {", "  const saved = " + SAVE("{ label: x }"), "}"), ["save present 7"]);
told(flow(["let x", "if (input.id) {", "  x = input.id", "}", SAVE("{ label: x }")]), ["input present 1 id?", "save present 7"]);
told(flow([ONE, 'return { selected: row.values.label ? "A" : "B" }']), ["response present 4 selected?"]);
told(flow([ONE, 'return { selected: row.values.label ? row.values.label : null }']), ["response present 4 selected"]);
told(flow([ONE, 'const v = { ...row.values, label: "x" }', "return { v }"]), ["response present 4?"]);
told(flow([ONE, 'const v = { label: "x", ...row.values }', "return { v }"]), ["response present 4*"]);
told(flow([ONE, "const v = { label: row.values.label }", 'v.label = "x"', "return { v }"]), ["response present 4?", "response present 5?"]);
told(flow(["const v = {}", "v.label = input.a", SAVE("v"), "v.label = input.b", SAVE("v")], "a: {}, b: {}"), ["input present 1 a", "input present 1 b", "save present 4", "save present 6"]);
told(flow(["// @disabled", SAVE("{ label: input.id }"), SAVE("{ label: input.id }")]), ["input present 1 id", "save present 4?", "save present 5"]);
told(flow(['entity.save({ $$disabled: true, entity: "Order", values: { label: input.id } })']), ["input present 1 id?", "save present 3?"]);
told(flow([ONE, "if (input.id) {", "  result.label = row.values.label", "} else {", "  result.amount = row.values.amount", "}"]), ["response present 5?", "response missing 7?"]);

told(flow([LIST, "const items = page.rows.filter(row => row.values.amount > 0)", "return { items }"]), ["response present 4*"]);
told(flow([LIST, "return { items: page.rows.filter(row => row.values.label !== null) }"]), ["response present 4*"]);
told(flow(["const values = { label: input.a, ...input.patch }", SAVE("values")], "a: {}, patch: {}"), ["input present 1 a?", "save present 3?"]);
told(flow(["const v = { label: input.a }", "if (input.ok) v.label = input.b", SAVE("v")], "a: {}, b: {}, ok: {}"), ["input present 1 b?", "input present 1 a?", "save present 3?", "save present 4?"]);
told(flow([ONE, "return { size: row.values.label.length }"]), ["response present 4 size?"]);

// a list of the field beside the object, a value given in one case only, a field of the answer given again
const CLIENTS = 'const clients = entity.list({ entity: "Client" })';
told(flow([LIST, ONE, "const labels = page.rows.map(r => r.values.label)", "return { amount: row.values.amount, labels }"]), ["other present 5", "response missing 6?"]);
told(flow([LIST, CLIENTS, "const items = page.rows.filter(r => r.values.amount > 0)", "return { selected: input.ok ? items : clients.rows }"]), ["response present 5*?"]);
told(flow([LIST, CLIENTS, "return input.ok ? page.rows : clients.rows"]), ["response present 5*?"]);
told(flow([LIST, "return { items: page.rows || [] }"]), ["response present 4*"]);
told(flow([ONE, "return { order: row || input.useCache && input.cached }"]), ["response present 4*?"]);
told(flow([ONE, "return row === input.other"]), []);
told(flow([ONE, "return input.ok ? input.count > 0 ? row : input.cached : input.backup"]), ["response present 4*?"]);
told(flow([ONE, "return input.cached && row"]), ["response present 4*?"]);
told(flow([ONE, "return input.lookup?.[row]"]), []);
told(flow([ONE, "return { found: row || input.a && input.b ? 1 : 2 }"]), []);
told(flow([ONE, "return { found: row ? true : false }"]), []);
told(flow([ONE, "return row ? { label: row.values.label } : null"]), ["response present 4"]);
told(flow([LIST, "const items = page.rows.filter(r => r.values.amount > 0)", "const response = { items }", "response.items = []", "return { response }"]), ["response present 4*?"]);

// what nothing proves
told(flow([ONE, "return { text: row.values.label + \" \" + row.values.amount }"]), ["response present 4 text?"]);
told(flow([LIST, "return { items: page.rows.map(toRow) }"]).concat("function toRow(one) {", "  return { label: one.values.label }", "}"), ["response present 7?"]);
told(flow([ONE, "return { items: input.rows.map(row => ({ label: row.values.label })) }"]), ["response present 4?"]);
told(flow([ONE, "return { id: row.key.id }"]), ["response missing 4?"]);
told(flow([ONE, "return { label: row.values.label }"]), ["response present 4?"], "label", "Order", "_flow/blocks/app/demo.block.js");
told(flow(['entity.save({ entity: input.entity, values: { label: input.label } })'], 'label: { type: "string" }'), ["input present 1?", "save present 3?"]);
told(flow(['entity.save({ entity: "Order", values: build(input) })']), ["save unknown 3?"]);
told(flow(['entity.save({ entity: "Order", key: { id: input.id }, values: { amount: input.amount } })']), ["input missing 1?", "save missing 3?"]);
told(flow(['entity.save({ entity: "Order", values: { label: input.label } })']), ["save present 3", "input present 3?"]);
told(flow(['entity.save({ entity: "Order", values: { amount: input.amount } })'], 'amount: {}, label: {}'), ["input present 1?", "save missing 3"]);
told(flow(['entity.save({ entity: "Order", values: { label: input.first + input.last } })'], "first: {}, last: {}"), ["input present 1 first?", "input present 1 last?", "save present 3"]);

// what asks nothing: constants, the values the caller sends whole, a log, an error, a condition
told(flow(['entity.save({ entity: "Order", values: { amount: "3" } })']), ["save missing 3"]);
told(flow(['entity.save({ entity: "Order", values: input.values })'], "values: {}"), ["save present 3*"]);
told(flow([ONE, 'log({ message: "x", details: { amount: row.values.amount } })', "if (row.values.amount > 3) throw { code: \"X\", details: { amount: row.values.amount } }"]), []);
told(flow([ONE, 'if (row.values.label === "x") return { ok: true }', "return { amount: row.values.amount }"]), ["other present 4", "response missing 5"]);

// the line of the field in the model, in YAML and in JSON
const yaml = "version: 2\nentities:\n  Client:\n    fields:\n      label: string\n  Order:\n    label: Orders\n    fields:\n      amount: { type: decimal }\n      label:\n        type: string\n";
assert.deepEqual(places.modelLine(yaml, "Order", "label"), { line: 10, exact: true, text: "label:" });
assert.deepEqual(places.modelLine(yaml, "Order", "due"), { line: 8, exact: false, text: "fields:" });
assert.deepEqual(places.modelLine(JSON.stringify({ entities: { Client: { fields: { label: {} } }, Order: { label: "x", fields: { label: {} } } } }, null, 2), "Order", "label"), { line: 11, exact: true, text: '"label": {}' });
assert.deepEqual(places.modelLine(JSON.stringify({ meta: { entities: { Order: { fields: { label: 1 } } } }, entities: { Order: { fields: { label: 1 } } } }, null, 2), "Order", "label"), { line: 14, exact: true, text: '"label": 1' });
console.log("ENTITY_FIELD_PLACES_OK");
