"use strict";
// The lines that add a field of the data model to a Flow beside another one: what is written, what is only told.
const assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path");
const load = (name) => eval(fs.readFileSync(path.join(__dirname, "../_flow/modules", name), "utf8"));
const usages = load("entity-field-usages.js"), places = load("entity-field-places.js"), additions = load("entity-field-additions.js");
const entities = { Order: ["client", "amount", "label", "due"], Client: ["name", "label"] };
const file = "_flow/flows/demo.flow.js";
const propose = (text, more) => additions.propose({ text, path: file, project: "App", entity: "Order", entities, field: "due", like: "label", type: "date", ...more }, places, usages);
const flow = (body, header = 'inputs: { label: { type: "any" } }') => ["const _flow = { sourceVersion: 3, " + header + " }", "function demo({ input, config, result }) {", ...body, "}"].join("\n");
const ROW = 'const row = entity.read({ entity: "Order", key: { id: 1 } })', SAVE = (values) => 'entity.save({ entity: "Order", values: ' + values + " })";

// every line is written, reads back as a place of the field, and nothing is left to add
function written(text, expected, more) {
	const found = propose(text, more), chosen = found.changes.filter((change) => change.lines.length), after = additions.write(text, chosen);
	assert.equal(after, expected, after);
	assert.deepEqual(propose(after, more).changes.filter((change) => change.lines.length), []);
	assert.ok(chosen.every((change) => change.lines.every((line) => after.includes(line.text) && text.split("\n")[line.line - 1].includes(line.like.split(" ")[0]))));
	new Function(after.replace(/^const _flow = /, "void "));
	return found;
}
const brief = (found) => found.changes.map((change) => change.place + " " + change.line + (change.sure ? "" : "?") + (change.lines.length ? "" : "-"));

// a value saved comes with its input; the rule of the other field is told, never copied
const create = flow(['  if (!input.label.trim()) throw { code: "LABEL" }', "  const row = " + SAVE('{ amount: "3", label: input.label.trim() }'), "  return {", "    order: {", "      id: row.key.id,",
	"      label: row.values.label, // shown", "    },", "  }"], "inputs: { label: { type: \"string\", required: true } }");
const made = written(create, create.replace("required: true } }", 'required: true }, due: { type: "string" } }').replace("label.trim() }", "label.trim(), due: input.due }")
	.replace("// shown", "// shown\n      due: row.values.due,"));
assert.deepEqual(brief(made), ["save 4", "response 8"]);
assert.deepEqual(made.rules.map((rule) => rule.line), [1, 3]);
assert.equal(new Set(made.changes.map((change) => change.id)).size, 2);
// one line alone
assert.equal(additions.write(create, [made.changes[1]]), create.replace("// shown", "// shown\n      due: row.values.due,"));

// a last entry, with or without a comment, a quoted name, another name in the answer, a relation shown by its label
written(flow([ROW, "return {", "  label: row.values.label", "}"]), flow([ROW, "return {", "  label: row.values.label,", "  due: row.values.due", "}"]));
written(flow([ROW, "return {", "  label: row.values.label // kept", "}"]), flow([ROW, "return {", "  label: row.values.label, // kept", "  due: row.values.due", "}"]));
written(flow([ROW, 'return { "title": String(row.values.label || "") }']), flow([ROW, 'return { "title": String(row.values.label || ""), "due": row.values.due }']));
written(flow([ROW, "return { client: row?.labels?.client }"]), flow([ROW, "return { client: row?.labels?.client, due: row?.values?.due }"]), { like: "client" });
// fields given one by one
written(flow([ROW, "  result.label = row.values.label", "  result.ok = true"]), flow([ROW, "  result.label = row.values.label", "  result.due = row.values.due", "  result.ok = true"]));
written(flow([ROW, "  result.label = row.values.label;", "  result.ok = true;"]), flow([ROW, "  result.label = row.values.label;", "  result.due = row.values.due;", "  result.ok = true;"]));
// an object the caller sends whole, a variable, two saves of one input
written(flow([SAVE("{ label: input.values.label }")], "inputs: { values: {} }"), flow([SAVE("{ label: input.values.label, due: input.values.due }")], "inputs: { values: {} }"));
written(flow(["const label = input.label.trim()", SAVE("{ label }")]), flow(["const label = input.label.trim()", SAVE("{ label, due: input.due }")], 'inputs: { label: { type: "any" }, due: { type: "any" } }'));
written(flow([SAVE("{ label: input.label }"), SAVE("{ label: input.label }")]), flow([SAVE("{ label: input.label, due: input.due }"), SAVE("{ label: input.label, due: input.due }")], 'inputs: { label: { type: "any" }, due: { type: "any" } }'));
// the outputs the Flow declares follow
written(flow([ROW, "return { label: row.values.label }"], 'outputs: { label: { type: "string" } }'), flow([ROW, "return { label: row.values.label, due: row.values.due }"], 'outputs: { label: { type: "string" }, due: { type: "string" } }'));
written(flow([SAVE("{ label: input.label }")], 'inputs: { label: { type: "string" } }'), flow([SAVE("{ label: input.label, due: input.due }")], 'inputs: { label: { type: "string" }, due: { type: "string" } }'), { type: "decimal" });
// an emptied field reaches the Flow
written(flow([SAVE("{ label: input.label }")], 'inputs: { label: { type: "number" } }'), flow([SAVE("{ label: input.label, due: input.due }")], 'inputs: { label: { type: "number" }, due: { type: "string" } }'), { type: "decimal" });

// the declared outputs are followed by their path, else the user is told
written(flow([ROW, "return { order: { label: row.values.label } }"], 'outputs: { label: "string", order: { type: "object", properties: { label: "string" } } }'),
	flow([ROW, "return { order: { label: row.values.label, due: row.values.due } }"], 'outputs: { label: "string", order: { type: "object", properties: { label: "string", due: "string" } } }'));
written(flow([ROW, "result.label = row.values.label"], 'outputs: { label: "string" }'), flow([ROW, "result.label = row.values.label", "result.due = row.values.due"], 'outputs: { label: "string", due: "string" }'));
assert.deepEqual(brief(propose(flow([ROW, 'return { label: "x", nested: { label: row.values.label } }'], 'outputs: { label: "string" }'))), ["response 4?"]);
// two inputs for two saves, a variable saved twice, two objects on a line
written(flow([SAVE("{ label: input.a }"), SAVE("{ label: input.b }")], 'inputs: { a: "string", b: "any" }'), flow([SAVE("{ label: input.a, due: input.due }"), SAVE("{ label: input.b, due: input.due }")], 'inputs: { a: "string", due: "string", b: "any" }'));
assert.deepEqual(brief(propose(flow(["const v = { label: input.label }", SAVE("v"), SAVE("v").replace("Order", "Client")]))), ["save 3?"]);
assert.deepEqual(brief(propose(flow(["const v = { label: input.label }", SAVE("v")]))), ["save 3"]);
assert.deepEqual(brief(propose(flow(["const p = {}", "p.values = { label: input.label }", SAVE("p.values"), "const { values } = p", SAVE("values").replace("Order", "Client")]))), ["save 4?"]);
assert.deepEqual(brief(propose(flow(["local.v = { label: input.label }", SAVE("local.v")]))), ["save 3"]);
assert.equal(new Set(propose(flow([ROW, "return { a: { label: row.values.label }, b: { label: row.values.label } }"])).changes.map((change) => change.id)).size, 2);
// line ends of Windows
const windows = (text) => text.replace(/\n/g, "\r\n");
written(windows(create), windows(additions.write(create, made.changes)));
written(windows(flow([SAVE('{ label: input.label || "a\\\nb" }')])), windows(flow([SAVE('{ label: input.label || "a\\\nb", due: input.due }')], 'inputs: { label: { type: "any" }, due: { type: "any" } }')));

// what is only told: a computed value, a branch, a fixed value, a name already taken, another entity
assert.deepEqual(brief(propose(flow([ROW, 'return { label: row.values.label + "!" }']))), ["response 4?"]);
assert.deepEqual(brief(propose(flow([ROW, "return { late: !row.values.label, label: row.values.label }"]))), ["response 4"]);
assert.deepEqual(brief(propose(flow([ROW, "if (row.key.id) result.label = row.values.label"]))), ["response 4?-"]);
assert.deepEqual(brief(propose(flow([SAVE('{ label: "x" }')]))), ["save 3?-"]);
assert.deepEqual(brief(propose(flow([ROW, "return { label: row.values.label, due: 3 }"]))), ["response 4?-"]);
assert.deepEqual(brief(propose(flow([ROW, "const label = row.values.label", "return { label }"]))), ["response 5?"]);
assert.deepEqual(brief(propose(flow(['const client = entity.read({ entity: "Client", key: { id: 1 } })', "return { label: client.values.label }"]))), []);
// already there, a record given whole, a value the server gives, a field some roles do not see
assert.deepEqual(brief(propose(flow([ROW, "return { label: row.values.label, dueOn: row.values.due }"]))), []);
const whole = propose(flow([ROW, "return { ...row.values, label: row.values.label, row }"]));
assert.ok(whole.changes.length === 0 && whole.whole.length > 0);
assert.deepEqual(brief(propose(create, { given: true })), ["response 8"]);
assert.deepEqual(brief(propose(create, { hidden: true })), ["save 4", "response 8?"]);
console.log("ENTITY_FIELD_ADDITIONS_OK");
