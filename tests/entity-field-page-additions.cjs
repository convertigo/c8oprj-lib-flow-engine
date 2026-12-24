"use strict";
// The lines that add a field of the data model to a page beside another one: what is written, what is only told.
const assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path");
const load = (name) => eval(fs.readFileSync(path.join(__dirname, "../_flow/modules", name), "utf8"));
const usages = load("entity-field-usages.js"), places = load("entity-field-places.js"), additions = load("entity-field-additions.js"), pages = load("entity-field-page-additions.js");
const file = "_flow/frontbuilder/svelte/model/App/src/routes/+page.flow.svelte";
const input = (more) => ({ kind: "input", path: null, name: "label", to: "due", needs: "save", sure: true, reason: "", ...more });
const answer = (names, more) => ({ kind: "answer", path: names, name: "label", to: "due", needs: "shown", sure: true, reason: "", ...more });
const flows = { create: [input(), answer(["order", "label"])], read: [answer(["order", "label"])], list: [answer(["items", "label"])] };
const propose = (text, more) => pages.propose({ text, path: file, project: "App", entity: "Order", field: "due", like: "label", type: "date", label: "Due date", flows, ...more }, usages);
const page = (variables, actions, structure) => ['<FlowComponent $$id="home">', "  <Variables>", ...variables.map((line) => "    " + line), "  </Variables>",
	'  <Events><OnMount $$id="load"><Actions>', ...actions.map((line) => "    " + line), "  </Actions></OnMount></Events>", "  <Structure>", ...structure.map((line) => "    " + line), "  </Structure>", "</FlowComponent>", ""].join("\n");
const brief = (found) => found.changes.map((change) => change.place + " " + change.line + (change.sure ? "" : "?") + (change.lines.length ? "" : "-"));
const lines = (found) => found.changes.flatMap((change) => change.lines.map((line) => line.text));
// every line is written, and nothing is left to add
function written(text, more) {
	const found = propose(text, more), after = additions.write(text, found.changes);
	assert.ok(lines(found).every((line) => after.includes(line)));
	assert.deepEqual(lines(propose(after, more)), [], after);
	return { found, after };
}

// the form: the variable, its control and the value sent are one change, which needs the input of the Flow
const LIST = '<CallSequence $$id="loadList" requestable=".list" $$out="page.orders" />', READ = '<CallSequence $$id="loadOne" requestable="App.read" $$out="page.one" />';
const form = page(['<State $$id="label" type="string" value="" />'], [], ['<Form $$id="f"><Children>', '  <Input $$id="labelIn" label="Label" required={true} bind:value={page.label} />',
	'  <Button $$id="go" label="Go" type="submit" disabled={!page.label} />', '</Children><Events><OnSubmit $$id="s"><Actions>', '  <CallSequence $$id="c" requestable=".create"><Variables>', '    <Variable name="label" value="@page.label" />',
	"  </Variables></CallSequence>", '  <SetValue $$id="clearLabel" target="page.label" value="" />', "</Actions></OnSubmit></Events></Form>"]);
const made = written(form);
assert.deepEqual(brief(made.found), ["form 13"]);
assert.deepEqual(made.found.changes[0].needs, ["save"]);
assert.deepEqual(lines(made.found), ['<State $$id="due" type="string" value="" />', '<Input $$id="dueIn" label="Due date" type="date" bind:value={page.due} />',
	'<SetValue $$id="clearDue" target="page.due" value="" />', '<Variable name="due" value="@page.due" />']);
assert.deepEqual(made.found.rules.map((rule) => rule.line), [9, 10], "the checks and the uses are told");
assert.ok(made.after.includes('value="@page.label" />\n        <Variable name="due"'));
// the control follows the type of the new field, never the one of the other
const control = (more) => lines(propose(form, more))[1];
assert.equal(control({ type: "string" }), '<Input $$id="dueIn" label="Due date" bind:value={page.due} />');
assert.equal(control({ type: "decimal" }), '<Input $$id="dueIn" label="Due date" inputMode="decimal" bind:value={page.due} />');
assert.equal(control({ type: "text", label: 'A "b"' }), '<Textarea $$id="dueIn" label="A &quot;b&quot;" bind:value={page.due} />');
assert.equal(control({ type: "enum", values: ["A", { value: "B", label: "Bee" }] }), '<Select $$id="dueIn" label="Due date" options={[{ value: "A", label: "A" }, { value: "B", label: "Bee" }]} bind:value={page.due} />');
assert.deepEqual(lines(propose(form, { type: "boolean" })), ['<State $$id="due" type="boolean" value={false} />', '<Checkbox $$id="dueIn" label="Due date" bind:checked={page.due} />', '<SetValue $$id="clearDue" target="page.due" value={false} />', '<Variable name="due" value="@page.due" />']);
assert.match(propose(form, { type: "string", relation: { entity: "Client" } }).changes[0].reason, /Client/);
assert.deepEqual(brief(propose(form, { type: "string", relation: { entity: "Client" } })), ["form 13?-"]);
// a value kept by an event, in an object of the page, filled with the record to change
const edit = page(['<State $$id="f" type="object" value={{ label: "" }} />', '<State $$id="one" type="object" value={{}} />'], [READ, '<SetValue $$id="keep" target="page.f.label" value="@page.one.order.label" />'],
	['<Input $$id="name" value="@page.f.label"><Events><OnInput $$id="i"><Actions><SetValue $$id="k" target="page.f.label" value="@event.value" /></Actions></OnInput></Events></Input>',
		'<CallSequence $$id="c" requestable=".create"><Variables><Variable name="label" value={page.f.label.trim()} /></Variables></CallSequence>']);
const edited = written(edit);
assert.deepEqual(lines(edited.found), ['due: ""', '<Input $$id="dueInput" label="Due date" type="date" bind:value={page.f.due} />', '<SetValue $$id="dueSet" target="page.f.due" value="@page.one.order.due" />', '<Variable name="due" value="@page.f.due" />']);
assert.deepEqual(edited.found.changes[0].needs, ["save", "shown"]);
assert.ok(edited.after.includes('value={{ label: "", due: "" }}') && edited.after.includes('</Input>\n    <Input $$id="dueInput"'));
// no control, a computed value, a Flow that does not take the field: told, nothing written
assert.deepEqual(brief(propose(form.replace("bind:value={page.label}", 'value="x"'))), ["form 13?-"]);
assert.deepEqual(brief(propose(form.replace('"@page.label"', "{JSON.stringify([event.value])}"))), ["form 13?-"]);
assert.deepEqual(brief(propose(form, { flows: { create: [input({ to: "", needs: null, sure: false, reason: "Fixed." })] } })), ["form 13?-"]);
assert.deepEqual(brief(propose(form, { flows: { create: [input({ sure: false, reason: "Doubt." })] } })), ["form 13?"]);
assert.deepEqual(brief(propose(form, { hidden: true })), ["form 13?"]);
assert.deepEqual(brief(propose(form.replace('<State $$id="label"', () => '<State $$id="due" type="string" value="" />\n    <State $$id="label"'))), ["form 14?-"], "another variable has the name");
assert.deepEqual(propose(form, { given: true }).changes, [], "a value the server gives is not typed");

// the texts: the value alone or after its label, which becomes the one of the new field
const texts = (...shown) => page(['<State $$id="one" type="object" value={{}} />'], [READ], shown);
const shown = (text, more) => lines(written(texts(text), more).found)[0];
assert.equal(shown('<Text $$id="lbl" text={"Label : " + page.one.order.label} />'), '<Text $$id="dueText" text={"Due date : " + (page.one.order.due ?? "")} format="date" />');
assert.equal(shown('<Text $$id="labelText" variant="muted" format="decimal" text="@page.one.order.label" />'), '<Text $$id="dueText" variant="muted" text="@page.one.order.due" format="date" />');
assert.equal(shown("<Text $$id=\"lbl\" text={page.one?.order?.label} />"), '<Text $$id="dueText" text={page.one?.order?.due} format="date" />');
assert.equal(shown("<Text $$id=\"lbl\" text={`Label: ${page.one.order.label}`} />"), "<Text $$id=\"dueText\" text={`Due date: ${page.one.order.due ?? \"\"}`} format=\"date\" />");
assert.equal(shown('<Text $$id="lbl" text="Label: {page.one.order.label}" />'), "<Text $$id=\"dueText\" text=\"Due date: {page.one.order.due ?? ''}\" format=\"date\" />");
assert.equal(shown('<Text $$id="lbl" text="@.read.order.label" />'), '<Text $$id="dueText" text="@.read.order.due" format="date" />');
// a composed text, another component, Svelte code, a value of another call: told or left out
assert.deepEqual(brief(propose(texts('<Text $$id="a" text={page.one.order.label + " - " + page.one.order.id} />'))), ["text 9?-"]);
assert.deepEqual(brief(propose(texts('<Badge $$id="a" text="@page.one.order.label" />'))), ["text 9?-"]);
assert.deepEqual(brief(propose(texts("<p>{page.one.order.label}</p>"))), ["text 9?-"]);
assert.deepEqual(brief(propose(texts('<Card $$id="c"><Children>{#each page.one.rows as r}<Text $$id="a" text={r.label} />{/each}</Children></Card>'))), ["text 9?-"]);
assert.deepEqual(brief(propose(texts('<Text $$id="a" text="@page.one.client.label" />'))), []);
assert.deepEqual(brief(propose(texts('<If $$id="i" test={page.one.order.label}><Then><Text $$id="a" text="@page.one.order.label" /></Then></If>'))), ["text 9?"]);
assert.deepEqual(brief(propose(texts('<Text $$id="a" text="@page.one.order.label" />'), { flows: { read: [answer(null)] } })), ["text 9?"], "the path of the answer is not known");
assert.deepEqual(brief(propose(texts('<Text $$id="a" text="@page.one.order.label" />', '<Text $$id="b" text="@page.one.order.due" />'))), [], "shown already");
// the rows of a loop
const rows = (...list) => page(['<State $$id="orders" type="object" value={{ items: [] }} />', '<Derived $$id="rows" value={(page.orders.items || []).map((o) => ({ ...o, more: page.x }))} />', '<Derived $$id="sums" value={page.orders.items.map((o) => o.label)} />'], [LIST], list);
assert.equal(lines(written(rows('<ForEach $$id="e" source="@page.orders.items" context="o"><Children><Text $$id="t" text="@o.label" /></Children></ForEach>')).found)[0], '<Text $$id="dueText" text="@o.due" format="date" />');

// the columns of a table, with the format of the dates beside
const table = (columns, source = "@page.rows") => rows('<DataTable $$id="t" source="' + source + '" columns={[' + columns + "]} />");
assert.equal(lines(written(table('{ path: "label", label: "Label", emphasis: true }')).found)[0], '{ path: "due", label: "Due date", format: "date" }');
const dated = written(table('{ key: "label", path: "label", label: "Label" }, { path: "at", format: "dd/MM/yyyy" }', "@page.orders.items"));
assert.ok(dated.after.includes('label: "Label" }, { key: "due", path: "due", label: "Due date", format: "dd/MM/yyyy" }, { path: "at"'));
assert.deepEqual(brief(dated.found), ["column 11"]);
assert.deepEqual(brief(propose(table('{ path: "label" }', "@page.sums"))), ["column 11?"], "the rows are computed");
assert.deepEqual(brief(propose(table('{ template: "{label} {id}" }'))), ["column 11?-"]);
assert.deepEqual(brief(propose(table('{ path: "label" }, { path: "due" }'))), []);
// the components of the entity read it by themselves
const own = (text) => propose(page([], [], [text]), { flows: {} });
assert.deepEqual(lines(own('<EntityTable $$id="t" entity="Order" columns={[{ path: "label", label: "L" }]} />')), ['{ path: "due", label: "Due date" }']);
// the entity of the same name of another project does not have the new field
assert.deepEqual(brief(own('<EntityTable $$id="t" entity="Order" targetProject="Stock" columns={["label"]} />')), []);
assert.deepEqual(lines(own('<EntityTable $$id="t" entity="Order" targetProject="App" columns={["label"]} />')).length, 1);
const computed = own('<EntityTable $$id="t" entity="Order" targetProject={page.project} columns={["label"]} />');
assert.deepEqual(lines(computed), []);
assert.match(computed.changes[0].reason, /project of this entity is computed/);
assert.deepEqual(lines(own('<EntityView $$id="t" entity="Client" sections={[{ fields: ["label"] }]} related={[{ entity: "Order", columns: ["label"] }]} />')), ['"due"']);
assert.equal(own('<EntityForm $$id="t" entity="Order" />').whole.length, 1);
// Windows line ends stay
assert.ok(!/[^\r]\n/.test(written(form.replace(/\n/g, "\r\n")).after));

// what a Flow gives to the pages: the names of its answer, there or to add
const carried = (body, header = 'inputs: { label: { type: "any" } }') => additions.propose({ text: ["const _flow = { sourceVersion: 3, " + header + " }", "function demo({ input, config, result }) {", ...body, "}"].join("\n"), path: "_flow/flows/demo.flow.js", project: "App",
	entity: "Order", entities: { Order: ["label", "amount", "due"] }, field: "due", like: "label", type: "date" }, places, usages).carried.map((one) => [one.kind, one.path && one.path.join("."), one.name, one.to, !!one.needs].join(" "));
const ROW = 'const row = entity.read({ entity: "Order", key: { id: 1 } })', ROWS = 'const page = entity.list({ entity: "Order" })';
assert.deepEqual(carried([ROW, "return { order: { title: row.values.label } }"]), ["answer order.title title due true"]);
assert.deepEqual(carried([ROW, "return { order: { label: row.values.label, when: row.values.due } }"]), ["answer order.label label when false"]);
assert.deepEqual(carried([ROWS, "local.items = list.map({ items: page.rows, select: { label: current.values.label } })", "return { items: local.items }"]), ["answer items.label label due true"]);
assert.deepEqual(carried([ROWS, "const items = page.rows.map((row) => ({ label: row.values.label }))", "return { items }"]), ["answer items.label label due true"]);
assert.deepEqual(carried([ROWS, "return { items: page.rows.map(function (row) { return { label: row.values.label } }) }"]), ["answer items.label label due true"]);
assert.deepEqual(carried([ROW, "result.order = { label: row.values.label }"]), ["answer order.label label due true"]);
assert.deepEqual(carried([ROW, "return { order: { label: row.values.label, short: row.values.label.trim() } }"]), ["answer order.label label due true", "answer order.short short due true"]);
assert.deepEqual(carried([ROW, "return { order: row }"]), ["answer order.values.label label due false"]);
assert.deepEqual(carried(['entity.save({ entity: "Order", values: { label: input.name } })'], "inputs: { name: {} }"), ["input  name due true"]);
assert.deepEqual(carried(['entity.save({ entity: "Order", values: { label: input.name, due: input.when } })'], "inputs: { name: {}, when: {} }"), ["input  name when false"]);
assert.deepEqual(carried([ROW, "return { order: { fee: Number(row.values.label) * 2, label: row.values.label } }"]), ["answer order.label label due true"]);
assert.deepEqual(carried([ROW, "return { order: { title: row.values.label, label: row.values.label } }"]), ["answer order.title title due true", "answer order.label label due true"]);
assert.deepEqual(carried([ROW, "result.order = { label: row.values.label }", 'return { order: { label: "Other" } }']), ["answer  label due true"]);
assert.deepEqual(carried([ROW, "if (row) { return { label: row.values.label } }", "return { items: [1].map((n) => { return n }) }"]), ["answer label label due true"]);
// an input of this name already serves something else
assert.equal(additions.propose({ text: 'const _flow = { sourceVersion: 3, inputs: { label: {}, due: {} } }\nfunction demo({ input, config, result }) {\n  entity.save({ entity: "Client", values: { label: input.due } })\n  entity.save({ entity: "Order", values: { label: input.label } })\n}',
	path: "_flow/flows/demo.flow.js", project: "App", entity: "Order", entities: { Order: ["label", "due"], Client: ["label"] }, field: "due", like: "label", type: "date" }, places, usages).changes[0].sure, false);

// a name taken by another variable, a value given elsewhere, rows built by hand, a name hidden by Svelte
const taken = written(form.replace("  </Variables>", () => '    <Derived $$id="due" value={1} />\n  </Variables>'));
assert.ok(taken.after.includes('<State $$id="due_2"') && taken.after.includes("bind:value={page.due_2}") && taken.after.includes('name="due" value="@page.due_2"'), taken.after);
const other = (value) => page(['<State $$id="one" type="object" value={{ order: { label: "" } }} />'], [READ, '<SetValue $$id="s" target="page.one" value={' + value + "} />"], ['<Text $$id="a" text="@page.one.order.label" />']);
assert.deepEqual(brief(propose(other('{ order: { label: "Other" } }'))), ["text 10?"]);
assert.deepEqual(brief(propose(other("{ order: {} }"))), ["text 10"]);
const built = (value) => page(['<State $$id="one" type="object" value={{}} />', '<Derived $$id="r" value={' + value + "} />"], [READ.replace("App.read", ".list")], ['<ForEach $$id="e" source="@page.r" context="r"><Children><Text $$id="t" text="@r.label" /></Children></ForEach>']);
assert.deepEqual(brief(propose(built('page.one.items ? [{ label: "x" }] : []'))), ["text 10?"], "the rows are computed");
assert.deepEqual(brief(propose(built("[page.one.items][0]"))), ["text 10?"]);
assert.deepEqual(brief(propose(built("(page.one?.items ?? []).filter((r) => r.id).slice(0, 3)"))), ["text 10"]);
assert.deepEqual(brief(propose(rows('<ForEach $$id="e" source="@page.orders.items" context="r"><Children>{#each others as r}<Text $$id="t" text="@r.label" />{/each}</Children></ForEach>'))), ["text 11?-"]);
// two columns of one field, a key that is not what is shown, a nested path, columns prepared elsewhere
assert.deepEqual(brief(propose(table('{ key: "label", path: "id" }'))), []);
assert.deepEqual(brief(propose(table('{ key: "a", path: "label" }, { key: "b", path: "label" }'))), ["column 11"]);
assert.equal(lines(written(texts('<DataTable $$id="t" source="@page.one" columns={[{ path: "order.label" }]} />')).found)[0], '{ path: "order.due", format: "date" }');
assert.deepEqual(brief(propose(rows('<DataTable $$id="t" source="@page.rows" columns="@page.columns" />'))), ["column 11?-"]);
// a label on two lines, a value read by its name, a test of the new field beside, two texts of one record
assert.equal(lines(propose(texts('<Text $$id="a" text={"Label: " + page.one.order.label} />'), { label: "Due\nday" }))[0], '<Text $$id="dueText" text={"Due day: " + (page.one.order.due ?? "")} format="date" />');
assert.deepEqual(brief(propose(texts('<Text $$id="a" text={page.one.order["label"]} />'))), ["text 9?-"]);
assert.deepEqual(brief(propose(texts('<Text $$id="a" text="@page.one.order.label" />', '<If $$id="i" test="@page.one.order.due"><Then /></If>'))), ["text 9"]);
assert.deepEqual(brief(propose(texts('<Text $$id="a" text="@page.one.order.label" />', '<Text $$id="b" text="@page.one.order.label" />'))), ["text 9"]);
// a side of a condition, a key made of two texts, a key taken by another column: nothing invalid is written
assert.deepEqual(brief(propose(table('page.compact ? { path: "label" } : { path: "id" }'))), ["column 11?-"]);
assert.deepEqual(brief(own('<EntityView $$id="t" entity="Order" fields={[page.simple ? "label" : "id"]} />')), ["column 7?-"]);
assert.deepEqual(brief(propose(table('{ path: "label" + "Short" }'))), []);
assert.deepEqual(brief(propose(table('{ key: "due", path: "id" }, { path: "label" }'))), ["column 11?-"]);
assert.deepEqual(brief(propose(table('{ key: "label", path: "label" }, { key: "due", path: "due" }'))), []);
// two records of one row take their own column
const both = { flows: { read: [answer(["order", "label"]), answer(["backup", "label"])] } };
assert.deepEqual(lines(written(texts('<DataTable $$id="t" source="@page.one" columns={[{ path: "order.label" }, { path: "backup.label" }]} />'), both).found), ['{ path: "order.due", format: "date" }', '{ path: "backup.due", format: "date" }']);
// quotes in the expression of an attribute
assert.equal(lines(written(texts('<Text $$id="a" class="{page.on ? "on" : ""}" text="@page.one.order.label" />')).found)[0], '<Text $$id="dueText" class="{page.on ? "on" : ""}" text="@page.one.order.due" format="date" />');
assert.equal(lines(written(texts('<Text $$id="a" class="{page.on ? "on" : ""} b {page.b ? "}" : ""}" text="@page.one.order.label" />')).found).length, 1);
// the variable is given again: by an object with quoted names, by a value the page does not follow
assert.deepEqual(brief(propose(other('{ "order": { "label": "Other" } }'))), ["text 10?"]);
assert.deepEqual(brief(propose(other("page.fallback"))), ["text 10?"]);
const twice = { flows: { read: [answer(["order", "label"]), answer(["order", "label"], { needs: "again" })] } };
assert.deepEqual(brief(propose(other('{ order: { label: "Other" } }'), twice)), ["text 10?"]);
assert.deepEqual(brief(propose(other("{ order: {} }"), twice)), ["text 10"]);
// rows that give their own value to the field
assert.deepEqual(brief(propose(built("page.one.items.map(r => ({ ...r, due: null }))"))), ["text 10?"]);
assert.deepEqual(brief(propose(built("page.one.items.map(r => ({ ...r, ...page.more }))"))), ["text 10?"]);
assert.deepEqual(brief(propose(built("page.one.items.map(r => ({ ...r, more: 1 }))"))), ["text 10"]);
// the names of a block of Svelte hide those of the page inside it only
const loop = (inside, before = "") => rows(before + '<ForEach $$id="e" source="@page.orders.items" context="r"><Children>' + inside + "</Children></ForEach>");
assert.deepEqual(brief(propose(loop('{#each others as { item: r }}<Text $$id="t" text={r.label} />{/each}'))), ["text 11?-"]);
assert.deepEqual(brief(propose(loop('{#snippet one(r)}<Text $$id="t" text={r.label} />{/snippet}'))), ["text 11?-"]);
assert.deepEqual(brief(propose(loop('<Text $$id="t" text={r.label} />', "{#each others as r}{/each}"))), ["text 11"]);
// each side of a condition shows its own text; one shown only when it has a value is there already
assert.equal(lines(written(texts('{#if page.x}<Text $$id="a" text="@page.one.order.label" />{:else}<Text $$id="b" text="@page.one.order.label" />{/if}')).found).length, 2);
assert.deepEqual(brief(propose(texts('<Text $$id="a" text="@page.one.order.label" />', '{#if page.one.order.due}<Text $$id="b" text="@page.one.order.due" />{/if}'))), []);
assert.deepEqual(brief(propose(texts('<Text $$id="a" text="@page.one.order.label" />', '<If $$id="i" test="@page.one.order.due"><Then><Text $$id="b" text="@page.one.order.due" /></Then></If>'))), []);
for (const [open, close] of [['<If $$id="i" test="@page.details"><Then>', "</Then></If>"], ["{#if page.details}", "{/if}"], ["{#if page.other.order.due}", "{/if}"], ['<If $$id="i" test={page.other.order.due}><Then>', "</Then></If>"],
	["{#if page.details}{:else if page.one.order.due}", "{/if}"]])
	assert.deepEqual(brief(propose(texts('<Text $$id="a" text="@page.one.order.label" />', open + '<Text $$id="b" text="@page.one.order.due" />' + close))), ["text 9"], open);
for (const [open, close] of [["{#if page.one.order.due == null}{:else if page.one.order.due}", "{/if}"], ["{#if !page.one.order.due}{:else}", "{/if}"], ['<If $$id="i" test={!page.one.order.due}><Then></Then><Else>', "</Else></If>"]])
	assert.deepEqual(brief(propose(texts('<Text $$id="a" text="@page.one.order.label" />', open + '<Text $$id="b" text="@page.one.order.due" />' + close))), [], open);
assert.deepEqual(brief(propose(texts('<Text $$id="a" text={page.one.order?.["label"]} />'))), ["text 9?-"]);
// an answer that is a part of the result, an input read by its name
assert.deepEqual(carried([ROW, "result.order = { label: row.values.label }", 'result.summary = { order: { label: "Other" } }', "return result.summary"]), ["answer  label due true"]);
assert.deepEqual(carried([ROW, "result.order = { label: row.values.label }", "return result"]), ["answer order.label label due true"]);
for (const [declared, read] of [["label: {}, due: {}", "input.other"], ["label: {}", 'input["due"]'], ["label: {}", 'input?.["due"]']]) assert.equal(additions.propose({ text: "const _flow = { sourceVersion: 3, inputs: { " + declared + " } }\nfunction demo({ input, config, result }) {\n  entity.save({ entity: \"Client\", values: { label: " + read + " } })\n  entity.save({ entity: \"Order\", values: { label: input.label } })\n}",
	path: "_flow/flows/demo.flow.js", project: "App", entity: "Order", entities: { Order: ["label", "due"], Client: ["label"] }, field: "due", like: "label", type: "date" }, places, usages).changes[0].sure, false, declared + read);
// the format of a text follows the type, none for a plain text
const plain = '<Text $$id="a" text="@page.one.order.label" />';
assert.equal(lines(propose(texts(plain), { type: "timestamp" }))[0], '<Text $$id="dueText" text="@page.one.order.due" format="datetime" />');
assert.equal(lines(propose(texts(plain), { type: "string" }))[0], '<Text $$id="dueText" text="@page.one.order.due" />');
console.log("ENTITY_FIELD_PAGE_ADDITIONS_OK");
