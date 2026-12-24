"use strict";
// The usages of a field of the data model in the sources of a project: those written again when it is renamed, those
// nothing proves, which refuse the rename, and the same words that belong to something else.
const assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path");
const usages = eval(fs.readFileSync(path.join(__dirname, "../_flow/modules/entity-field-usages.js"), "utf8"));
const entities = { Task: ["title", "due", "owner"], Report: ["task", "title", "period"], Person: ["name"] };

// the kinds found, in order, and the source written with the new name
function read(text, field, entity = "Task", file = "_flow/flows/a.flow.js", data = false) {
	const found = usages.analyze({ project: "App", text, path: file, field, entity, name: "renamed", entities, data });
	return { kinds: found.map((usage) => usage.kind), text: usages.rename(text, found), found };
}
function changed(text, expected, field, entity, file, data) {
	const out = read(text, field, entity, file, data);
	assert.equal(out.text, expected);
	assert.ok(!out.kinds.includes("unsure"), text + " " + out.kinds);
}
const same = (text, ...more) => changed(text, text, ...more);
const unsure = (text, ...more) => assert.ok(read(text, ...more).kinds.includes("unsure"), text);
const page = "_flow/frontbuilder/svelte/model/P/src/routes/+page.flow.svelte";

// calls of an entity
changed('local.p = entity.list({ entity: "Task", options: { filter: { due: due }, orderBy: "due" } })', 'local.p = entity.list({ entity: "Task", options: { filter: { renamed: due }, orderBy: "renamed" } })', "due");
changed('entity.save({ entity: "Task", values: { due, title: "due" } })', 'entity.save({ entity: "Task", values: { renamed: due, title: "due" } })', "due");
changed('entity.list({ entity: "Task", options: { filter: { and: [{ field: "due", op: "lt", value: "due" }] } } })', 'entity.list({ entity: "Task", options: { filter: { and: [{ field: "renamed", op: "lt", value: "due" }] } } })', "due");
same('entity.save({ entity: "Report", values: { title: "x" } })', "title");
// a comment, a variable, a text and a regular expression are no usage
same('// due\n/* row.values.due */ local.due = input.due; local.t = "the due date"; local.ok = /due/.test(local.due)', "due");
assert.deepEqual(read('local.due = input.due // l\'échéance\nlocal.t = "due date"', "due").kinds, []);
// the record a chain comes from
changed('local.r = entity.read({ entity: "Task", key: { id: 1 } })\nlocal.t = local.r.values.title', 'local.r = entity.read({ entity: "Task", key: { id: 1 } })\nlocal.t = local.r.values.renamed', "title");
same('local.r = entity.read({ entity: "Report", key: { id: 1 } })\nlocal.t = local.r.values.title + local.r.labels.title', "title");
changed('const found = entity.list({ entity: "Task" })\nconst one = found.rows[0]\nreturn { title: one.values["title"] }', 'const found = entity.list({ entity: "Task" })\nconst one = found.rows[0]\nreturn { title: one.values["renamed"] }', "title");
changed('local.p = entity.list({ entity: "Task" })\nforEach({ items: local.p.rows, $$nodes() { local.t = current.values.title } })', 'local.p = entity.list({ entity: "Task" })\nforEach({ items: local.p.rows, $$nodes() { local.t = current.values.renamed } })', "title");
changed('const p = entity.list({ entity: "Task" })\nconst l = p.rows.map((row) => row.values.title)\nfor (const r of p.rows) use(r.values.title)', 'const p = entity.list({ entity: "Task" })\nconst l = p.rows.map((row) => row.values.renamed)\nfor (const r of p.rows) use(r.values.renamed)', "title");
changed('local.r = entity.read({ entity: "Task" })\nconst { due } = local.r.values', 'local.r = entity.read({ entity: "Task" })\nconst { renamed: due } = local.r.values', "due");
changed('local.r = entity.read({ entity: "Task" })\nlocal.t = local.r.values?.["due"] + local.r.key.due', 'local.r = entity.read({ entity: "Task" })\nlocal.t = local.r.values?.["renamed"] + local.r.key.renamed', "due");
// two loops that name their record alike, on one line or without a block
changed('const t = entity.list({ entity: "Task" })\nconst p = entity.list({ entity: "Person" })\nfor (const r of p.rows) {}\nfor (const r of p.rows) result.x = 1; for (const r of t.rows) result.x = r.values.due; for (const r of p.rows) result.x = r.values.due',
	'const t = entity.list({ entity: "Task" })\nconst p = entity.list({ entity: "Person" })\nfor (const r of p.rows) {}\nfor (const r of p.rows) result.x = 1; for (const r of t.rows) result.x = r.values.renamed; for (const r of p.rows) result.x = r.values.due', "due");
changed('const t = entity.list({ entity: "Task" })\nfor (const r of t.rows)\n  result.x = String(\n    r.values.due\n  )', 'const t = entity.list({ entity: "Task" })\nfor (const r of t.rows)\n  result.x = String(\n    r.values.renamed\n  )', "due");
changed('const t = entity.list({ entity: "Task" })\nfor (const r of t.rows)\n  if (input.ok) { result.ok = true }\n  else { result.x = r.values.due }', 'const t = entity.list({ entity: "Task" })\nfor (const r of t.rows)\n  if (input.ok) { result.ok = true }\n  else { result.x = r.values.renamed }', "due");
// a record nothing identifies: a Flow may read it from elsewhere, a page shows entities, and the gateway receives them
unsure('local.t = input.record.values.title', "title");
unsure('local.t = input.record.values.due', "due");
unsure('local.r = http.get({ url: "x" })\nlocal.t = local.r.body.values.due', "due");
changed('<Text text="@page.item.values.due" />', '<Text text="@page.item.values.renamed" />', "due", "Task", page);
changed('local.v = input.payload.values || {}\nlocal.d = local.v.values\nlocal.values = input.payload.values || {}\nlocal.t = local.values.due', 'local.v = input.payload.values || {}\nlocal.d = local.v.values\nlocal.values = input.payload.values || {}\nlocal.t = local.values.renamed', "due", "Task", "_flow/flows/EntityGateway.flow.js");
// another project, a mode of sort, a regular expression after a condition
same('<EntityTable entity="Task" targetProject="Remote" orderBy="due" />', "due", "Task", page);
unsure('<EntityTable entity="Task" targetProject={page.p} orderBy="due" />', "due", "Task", page);
changed('<EntityTable entity="Task" targetProject="" orderBy="due" />', '<EntityTable entity="Task" targetProject="" orderBy="renamed" />', "due", "Task", page);
{
	const counted = { text: 'entity.aggregate({ entity: "Task", orderBy: "count" })', path: "a.js", field: "count", entity: "Task", name: "renamed", entities: { Task: ["count"] } };
	assert.deepEqual(usages.analyze(counted).map((usage) => usage.kind), ["unsure"]);
}
same('if (ok) /row.values.due/.test(s)', "due");
// a field of the entity around, a name kept in a variable, conditions and values prepared for an entity nothing names
changed('<EntityView entity="Task" related={[{entity:"Report",field:"task",sourceField:"due"}]} />', '<EntityView entity="Task" related={[{entity:"Report",field:"task",sourceField:"renamed"}]} />', "due", "Task", page);
changed('const by = "due"\nentity.list({ entity: "Task", options: { searchField: by } })', 'const by = "renamed"\nentity.list({ entity: "Task", options: { searchField: by } })', "due");
unsure('return { values: { due: 1 } }', "due");
unsure('local.c.push({ field: "due", op: "lt", value: 1 })', "due");
assert.deepEqual(read('throw { errors: [{ field: "due", message: "x" }] }', "due").kinds, ["other"]);
unsure('local.a = entity.read({ entity: "Task" })\nlocal.a = entity.read({ entity: "Report" })\nlocal.t = local.a.values.title', "title");
// what is prepared before the call
changed('local.v = { due: 1 }\nlocal.v.due = 2\nentity.save({ entity: "Task", values: local.v })', 'local.v = { renamed: 1 }\nlocal.v.renamed = 2\nentity.save({ entity: "Task", values: local.v })', "due");
unsure('local.v = { due: 1 }\nentity.save({ entity: input.entity, values: local.v })', "due");
unsure('entity.save({ entity: input.entity, values: { due: 1 } })', "due");
unsure('local.code = "row.values.due"', "due");
unsure('function block({ input }) { return { scope: { owner: input.request.user } } }', "owner", "Task", "_flow/blocks/app/entityAccess.block.js");
// the key of a result keeps its name, and is told
assert.deepEqual(read('return { due: 1 }', "due").kinds, ["other"]);

// pages
changed('<p>L\'échéance due</p><EntityTable entity="Task" orderBy="due" columns={[{path:"due",label:"due",format:"date"}]} searchFields={["title","due"]} />',
	'<p>L\'échéance due</p><EntityTable entity="Task" orderBy="renamed" columns={[{path:"renamed",label:"due",format:"date"}]} searchFields={["title","renamed"]} />', "due", "Task", page);
changed('<EntityView entity="Task" sections={[{label:"x",fields:["title",{path:"due"}]}]} related={[{entity:"Report",field:"task",columns:[{path:"title"}]}]} />',
	'<EntityView entity="Task" sections={[{label:"x",fields:["renamed",{path:"due"}]}]} related={[{entity:"Report",field:"task",columns:[{path:"title"}]}]} />', "title", "Task", page);
changed('<EntityTable entity="Task"><Cell2><Link label="@row.values.title" /></Cell2></EntityTable><EntityTable entity="Report"><Cell2><Link label="@row.values.title" /></Cell2></EntityTable>',
	'<EntityTable entity="Task"><Cell2><Link label="@row.values.renamed" /></Cell2></EntityTable><EntityTable entity="Report"><Cell2><Link label="@row.values.title" /></Cell2></EntityTable>', "title", "Task", page);
changed('<script>const cols = [{ path: "due" }];</script><EntityTable entity="Task" columns={cols} />{#each rows as r}{r.due}{/each}',
	'<script>const cols = [{ path: "renamed" }];</script><EntityTable entity="Task" columns={cols} />{#each rows as r}{r.due}{/each}', "due", "Task", page);
changed('<EntityForm entity="Report" defaults={{period:page.period}} fields={[{name:"period"}]} />', '<EntityForm entity="Report" defaults={{renamed:page.period}} fields={[{name:"renamed"}]} />', "period", "Report", page);
changed('{#if ok}{/if}<EntityTable entity="Task" orderBy="due" />{#each page.l.rows as row}{:else}{@render x(row.values.due)}{/each}', '{#if ok}{/if}<EntityTable entity="Task" orderBy="renamed" />{#each page.l.rows as row}{:else}{@render x(row.values.renamed)}{/each}', "due", "Task", page);
changed('<EntityForm entity="Task">{#snippet field_due(f, value)}{value}{/snippet}</EntityForm>', '<EntityForm entity="Task">{#snippet field_renamed(f, value)}{value}{/snippet}</EntityForm>', "due", "Task", page);
same('<EntityForm entity="Report">{#snippet field_title(f, value)}{value}{/snippet}</EntityForm>', "title", "Task", page);
same('<EntityForm entity="Task">{page.field_due}</EntityForm>', "due", "Task", page);
unsure('<EntityForm entity="Task" field_due={custom} />', "due", "Task", page);
changed('<script>const sort = "due";</script><EntityTable entity="Task" targetProject="App" orderBy={sort} searchFields={["due"]} />', '<script>const sort = "renamed";</script><EntityTable entity="Task" targetProject="App" orderBy={sort} searchFields={["renamed"]} />', "due", "Task", page);
same('<script>const sort = "due";</script><EntityTable entity="Task" targetProject="Remote" orderBy={sort} />', "due", "Task", page);
changed('local.t = entity.read({ entity: "Task" })\nlocal.x = math.if(x) / local.t.values.due / 2', 'local.t = entity.read({ entity: "Task" })\nlocal.x = math.if(x) / local.t.values.renamed / 2', "due");
unsure('<EntityTable entity={page.kind} columns={[{path:"due"}]} />', "due", "Task", page);
unsure('<EntityTable entity="Report" columns={[{path:"task.due"}]} />', "due", "Task", page);
same('<EntityStat entity="Report" period={{field:"title",days:3}} />', "period", "Report", page);
// demonstration data
changed('{"entities": {"Task": [{"id": 1, "title": "title"}], "Report": [{"title": "x"}]}}', '{"entities": {"Task": [{"id": 1, "renamed": "title"}], "Report": [{"title": "x"}]}}', "title", "Task", "_flow/resources/entities/demo.json", true);
// a configuration is told, not changed
assert.deepEqual(read('sql: "SELECT due FROM task" # due\n# due\n', "due", "Task", "_flow/engine.yaml").found.map((usage) => usage.kind + usage.line), ["other1"]);
// a source that is not closed is read to its end
read('<EntityTable entity="Task" columns={[{path:"due"', "due", "Task", page);
read('local.a = { due: "x', "due");
// the places that name an entity: a call, a component or a request; doubtful elsewhere; a longer text only tells its name
{
	const named = (text, file = "_flow/flows/a.flow.js", data = false) => usages.entity({ project: "App", text, path: file, entity: "Task", data }).map((usage) => usage.kind + " " + usage.line);
	assert.deepEqual(named('// Task\nlocal.p = entity.list({ entity: "Task" })\nif (input.request.entity === "Task") {}\nconst Task = 1'), ["change 2", "change 3"]);
	assert.deepEqual(named('entity.list({ entity: "Task", targetProject: "Other" })\nentity.list({ entity: "Task", targetProject: input.p })'), ["other 1", "unsure 2"]);
	assert.deepEqual(named('const name = "Task"\nconst rules = { Task: 1, other: "x" }\nthrow { message: "Task not found" }\nuse({ kind: "Task" })'), ["unsure 1", "unsure 2", "other 3", "unsure 4"]);
	assert.deepEqual(named('<Text text="Task" />\n<EntityTable entity="Task" />\n<EntityTable entity="Tasks" />', page), ["unsure 1", "change 2"]);
	assert.deepEqual(named("rules:\n  - Task # Task\n", "_flow/engine.yaml"), ["other 2"]);
	assert.deepEqual(named('{ "entities": { "Task": [{ "title": "Task" }] } }', "_flow/resources/entities/demo.json", true), ["change 1", "other 1"]);
}
console.log("ENTITY_FIELD_USAGES_OK");
