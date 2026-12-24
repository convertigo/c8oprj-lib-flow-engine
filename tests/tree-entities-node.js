// The tree of a project shows its data model: an Entities node from _flow/data/model.yaml, an entity per entry, a field per
// field with its type, a value per value of a list. The tree and the properties edit the model, never engine.yaml.
var engineDir = new java.io.File(arguments.length > 0 ? arguments[0] : "_flow").getAbsoluteFile();
var __flowEngineDir = String(engineDir.getAbsolutePath());
var __flowProjectDir = String(java.nio.file.Files.createTempDirectory("flow-tree-entities-").toAbsolutePath());
var files = Packages.org.apache.commons.io.FileUtils;
var engine = eval(String(files.readFileToString(new java.io.File(engineDir, "Engine.js"), "UTF-8")));
var checks = 0;
function assertTrue(value, message) { checks++; if (!value) throw new Error(message); }
function find(node, path) {
	if (node && node.path === path) return node;
	var children = node && node.children || [];
	for (var i = 0; i < children.length; i++) { var found = find(children[i], path); if (found) return found; }
	return null;
}
function describe() {
	var tree = JSON.parse(engine.describeTree(JSON.stringify({ target: "engine", engineSource: "version: 1\n", includeFlowCatalog: false })));
	assertTrue(tree.ok === true, "engine tree: " + JSON.stringify(tree).substring(0, 400));
	return tree;
}
assertTrue(!find(describe(), "entities"), "no model, no Entities node");
// the label a user reads and the entity a relation refers to; a label that only repeats the name is left out
files.writeStringToFile(new java.io.File(__flowProjectDir, "_flow/data/model.yaml"), [
	"version: 2", "entities:", "  Person: { fields: { name: { type: string, label: Name } } }",
	"  Task:", "    fields:", "      dueDate: { type: date, label: Échéance }", "      owner: { type: int64, label: Responsable, relation: { entity: Person } }", ""
].join("\n"), "UTF-8");
var fields = describe();
assertTrue(find(fields, "entities.Person.fields.name").summary === "name: string", "a label that is the name: " + find(fields, "entities.Person.fields.name").summary);
assertTrue(find(fields, "entities.Task.fields.dueDate").summary === "dueDate: date (Échéance)", "a field tells its label: " + find(fields, "entities.Task.fields.dueDate").summary);
assertTrue(find(fields, "entities.Task.fields.owner").summary === "owner: -> Person (Responsable)", "a relation tells its entity: " + find(fields, "entities.Task.fields.owner").summary);
assertTrue(JSON.parse(find(fields, "entities.Task.fields.owner").info).renameValue === "owner", "a field is renamed by its name, not by what the tree shows");
files.writeStringToFile(new java.io.File(__flowProjectDir, "_flow/data/model.yaml"), [
	"version: 2", "imports: { userManager: lib_UserManager }", "entities:",
	"  User:", "    extends: userManager.User",
	"  Equipment:", "    label: Equipments", "    fields:", "      label: { type: string, maxLength: 120 }", "      serial: string", ""
].join("\n"), "UTF-8");
var tree = describe();
var folder = find(tree, "entities");
assertTrue(folder && folder.kind === "folder" && folder.children.length === 2, "the Entities node lists two entities: " + JSON.stringify(folder).substring(0, 400));
var info = JSON.parse(folder.info || "{}");
assertTrue(info.sourceWritable === true && info.deletable === false && info.slots.entries.accepts[0] === "entity", "takes a new entity: " + folder.info);
assertTrue(info.display.under === "project" && info.display.label === "Entities" && info.display.icon && info.display.open === false
	&& info.display.file === "_flow/data/model.yaml", "a project tree shows the entities under the project: " + folder.info);
assertTrue(find(tree, "entities.User").summary === "User extends userManager.User", "an imported entity says what it extends");
var equipment = find(tree, "entities.Equipment");
assertTrue(equipment.summary === "Equipment (Equipments)" && equipment.children.length === 2, "an entity lists its fields: " + JSON.stringify(equipment).substring(0, 400));
assertTrue(find(tree, "entities.Equipment.fields.label").summary === "label: string" && find(tree, "entities.Equipment.fields.serial").summary === "serial: string",
	"a field says its type");
function modelText() { return String(files.readFileToString(new java.io.File(__flowProjectDir, "_flow/data/model.yaml"), "UTF-8")); }
// the places of a field, from the model to the answers of the Flows, for a field that is there and for one to add
files.writeStringToFile(new java.io.File(__flowProjectDir, "_flow/flows/equipment_list.flow.js"), [
	"const _flow = { sourceVersion: 3 }", "", "function equipment_list({ input, config, result }) {", '  const page = entity.list({ entity: "Equipment" })',
	"  return { items: page.rows.map(row => ({", "    label: row.values.label,", "  })) }", "}", ""].join("\n"), "UTF-8");
function fieldPlaces(request) { return JSON.parse(String(engine.entityFieldPlaces(JSON.stringify(request)))); }
function brief(out) { return (out.places || []).map(function (one) { return one.place + " " + one.state + " " + one.file + ":" + one.line + " " + one.sure; }).join("|") || JSON.stringify(out); }
var atLabel = brief(fieldPlaces({ entity: "Equipment", field: "label" })), atOwner = brief(fieldPlaces({ entity: "Equipment", field: "owner" }));
assertTrue(atLabel === "entity present _flow/data/model.yaml:9 true|response present _flow/flows/equipment_list.flow.js:6 true", "the places of a field: " + atLabel);
assertTrue(atOwner === "entity missing _flow/data/model.yaml:8 true|response missing _flow/flows/equipment_list.flow.js:6 true", "the places a field would go to: " + atOwner);
assertTrue(fieldPlaces({ entity: "Nope", field: "label" }).error.code === "ENTITY_NOT_FOUND" && fieldPlaces({ entity: "User", field: "a b" }).error.code === "INVALID_ENTITY_FIELD",
	"an unknown entity or a wrong name is refused");
// what uses an entity or a field, as the References view lists it; of any other object nothing is said
function usagesOf(kind, path) { return JSON.parse(String(engine.objectUsages(JSON.stringify({ targetObject: { kind: kind, path: path } })))); }
function lines(out) { return (out.usages || []).map(function (one) { return one.file.replace(/^.*\//, "") + ":" + (one.line || one.path) + " " + one.sure; }).join("|") || JSON.stringify(out); }
assertTrue(lines(usagesOf("entity", "entities.Equipment")) === "equipment_list.flow.js:4 true", "the lines that name an entity: " + lines(usagesOf("entity", "entities.Equipment")));
assertTrue(lines(usagesOf("entityField", "entities.Equipment.fields.label")) === "equipment_list.flow.js:6 true", "the lines that use a field: " + lines(usagesOf("entityField", "entities.Equipment.fields.label")));
assertTrue(usagesOf("entityField", "entities.Equipment.fields.serial").searched === true && usagesOf("entityField", "entities.Equipment.fields.serial").usages.length === 0, "a field nothing uses");
files.writeStringToFile(new java.io.File(__flowProjectDir, "_flow/flows/other.flow.js"), 'function other() {\n  return { serial: { serial: 1 } }\n}\n', "UTF-8");
assertTrue(usagesOf("entityField", "entities.Equipment.fields.serial").usages.length === 0 && usagesOf("entityField", "entities.Equipment.fields.serial").others.length === 1, "the same name of something else, told once a line");
files.deleteQuietly(new java.io.File(__flowProjectDir, "_flow/flows/other.flow.js"));
assertTrue(usagesOf("node", "nodes[0]").searched === false && usagesOf("entity", "entities.Nope").searched === false, "an object whose usages are not searched is told so");
var modelBefore = modelText();
files.writeStringToFile(new java.io.File(__flowProjectDir, "_flow/data/model.yaml"), ["version: 2", "entities:", "  Site:", "    fields: { name: string }",
	"  Equipment:", "    display: { title: label }", "    fields:", "      label: string", "      site: { type: string, relation: { entity: Site, labelField: name } }", ""].join("\n"), "UTF-8");
assertTrue(lines(usagesOf("entity", "entities.Site")) === "model.yaml:entities.Equipment.fields.site true" && lines(usagesOf("entityField", "entities.Site.fields.name")) === "model.yaml:entities.Equipment.fields.site true",
	"a relation uses its entity and the field it shows: " + lines(usagesOf("entity", "entities.Site")));
assertTrue(usagesOf("entityField", "entities.Equipment.fields.site").requires[0].path === "entities.Site" && lines(usagesOf("entityField", "entities.Equipment.fields.label")).indexOf("model.yaml:entities.Equipment true|") === 0,
	"a relation requires its entity, and the display of an entity uses its field: " + lines(usagesOf("entityField", "entities.Equipment.fields.label")));
files.writeStringToFile(new java.io.File(__flowProjectDir, "_flow/data/model.yaml"), modelBefore, "UTF-8");
files.deleteQuietly(new java.io.File(__flowProjectDir, "_flow/flows/equipment_list.flow.js"));
function mutate(mutation, more) {
	var request = { target: "engine", engineSource: "version: 1\n", projectionPaths: ["entities"], mutation: mutation };
	Object.keys(more || {}).forEach(function (key) { request[key] = more[key]; });
	return JSON.parse(String(engine.applyMutation(JSON.stringify(request))));
}
var original = modelText();
var dry = mutate({ op: "replace", path: "entities.Equipment.label", value: "People" }, { dryRun: true });
assertTrue(dry.ok === true && dry.changed === true && dry.written === false && modelText() === original, "a dry run writes nothing: " + JSON.stringify(dry).substring(0, 400));
var labelled = mutate({ op: "replace", path: "entities.Equipment.label", value: "People" });
assertTrue(labelled.ok === true && labelled.source === "version: 1\n" && modelText() === original.replace("label: Equipments", "label: \"People\""),
	"one line of the model changes, not engine.yaml: " + JSON.stringify(labelled).substring(0, 400) + modelText());
assertTrue(find({ children: labelled.children }, "entities.Equipment").summary === "Equipment (People)", "the answer holds the tree of the entities");
assertTrue(mutate({ op: "replace", path: "entities.Equipment.fields.serial.label", value: "Serial number" }).ok === true, "the short form of a field takes a property");
var field = find(describe(), "entities.Equipment.fields.serial"), fieldInfo = JSON.parse(field.info);
assertTrue(JSON.parse(field.definition).type === "string" && JSON.parse(field.definition).label === "Serial number" && fieldInfo.propertyOrder.indexOf("maxLength") > 0,
	"the properties of a field: " + field.info.substring(0, 400));
mutate({ op: "replace", path: "entities.Equipment.fields.serial.type", value: "enum" });
var added = mutate({ op: "replace", path: "/entities/Equipment/fields/serial/values/1", value: { value: "VALUE", label: "Value" } });
assertTrue(added.ok === true && added.selectionVirtualPath === "entities.Equipment.fields.serial.values.1"
	&& find({ children: added.children }, "entities.Equipment.fields.serial.values.1").summary === "VALUE_2: Value", "a value added: " + JSON.stringify(added).substring(0, 400));
mutate({ op: "replace", path: "entities.Equipment.fields.serial.default", value: "VALUE" });
mutate({ op: "replace", path: "entities.Equipment.fields.serial.values.0.value", value: "LOW" });
assertTrue(JSON.parse(find(describe(), "entities.Equipment.fields.serial").definition)["default"] === "LOW", "the default follows its value");
mutate({ op: "delete", path: "entities.Equipment.fields.serial.values.1" });
assertTrue(find(describe(), "entities.Equipment.fields.serial").children.length === 1, "a value deleted");
mutate({ op: "replace", path: "entities.Equipment.display.title", value: "serial" });
assertTrue(mutate({ op: "replace", path: "entities.Equipment.fields.serial.values.0.value", value: "HIGH" }).selectionVirtualPath === "entities.Equipment.fields.serial.values.0"
	&& mutate({ op: "replace", path: "entities.Equipment.display.title", value: "serial" }).selectionVirtualPath === "entities.Equipment", "an edited property selects its node");
var renamedField = mutate({ op: "renameKey", path: "entities.Equipment.fields.serial", value: "grade" });
assertTrue(renamedField.ok === true && renamedField.selectionVirtualPath === "entities.Equipment.fields.grade" && /title: "?grade/.test(modelText()),
	"a field renamed, with what names it: " + modelText());
assertTrue(mutate({ op: "renameKey", path: "entities.Equipment.fields.grade", value: "label" }).error.code === "MUTATION_NAME_CONFLICT", "a taken name");
mutate({ op: "replace", path: "entities.Equipment.fields.grade.default", value: "" });
assertTrue(JSON.parse(find(describe(), "entities.Equipment.fields.grade").definition)["default"] === undefined, "an emptied property leaves the model");
mutate({ op: "delete", path: "entities.Equipment.fields.grade" });
assertTrue(!find(describe(), "entities.Equipment.fields.grade") && !/title:/.test(modelText()), "a field deleted, and the title that named it: " + modelText());
var palette = JSON.parse(String(engine.authoringPalette(JSON.stringify({ surface: "virtual", target: "engine", engineSource: "version: 1\n", focusPath: "entities.Equipment" }))));
var create = (palette.items || []).filter(function (item) { return String(item.authoringAction && item.authoringAction.id).indexOf("entity.field.create") === 0; })[0];
assertTrue(!!create, "the palette offers a field: " + JSON.stringify(palette).substring(0, 600));
var createdField = JSON.parse(String(engine.authoringMutate(JSON.stringify(Object.assign({ action: { id: create.authoringAction.id, targetPath: create.authoringAction.targetPath || "entities.Equipment", position: "inside" } },
	{ surface: "virtual", write: false, persist: false, engineSource: "version: 1\n" })))));
assertTrue(createdField.ok === true && !!find(describe(), "entities.Equipment.fields.field"), "a field created: " + JSON.stringify(createdField).substring(0, 400));
files.writeStringToFile(new java.io.File(__flowProjectDir, "_flow/data/model.yaml"), JSON.stringify({ version: 2, entities: { Equipment: { fields: { serial: "string" } } } }, null, 2) + "\n", "UTF-8");
mutate({ op: "replace", path: "entities.Equipment.fields.serial.label", value: "Serial" });
assertTrue(modelText() === '{\n  "version": 2,\n  "entities": {\n    "Equipment": {\n      "fields": {\n        "serial": {"type":"string","label":"Serial"}\n      }\n    }\n  }\n}\n', "a model in JSON stays in JSON: " + modelText());
// what a change does not touch keeps its text, in JSON and in YAML
var modelFile = new java.io.File(__flowProjectDir, "_flow/data/model.yaml");
var compactModel = ['{ "version": 2, "entities": {', '  "Item": {', '    "gateway": {"aggregate": ["state"]}, "storage": {"columns": {"state": "ST"}},',
	'    "traits": [{"Owned": {"owner": "state"}}], "fields": {', '      "name": { "type": "string",  "maxLength": 80 },', '      "state": {"type": "enum", "values": ["OPEN", "DONE"], "default": "OPEN"}',
	'    }', '  }', '} }'].join("\n");
files.writeStringToFile(modelFile, compactModel, "UTF-8");
mutate({ op: "renameKey", path: "entities.Item.fields.state", value: "step" });
assertTrue(modelText() === compactModel.replace('["state"]', '["step"]').replace('{"state": "ST"}', '{"step": "ST"}').replace('"owner": "state"', '"owner": "step"').replace('"state": {"type"', '"step": {"type"'),
	"a rename in a JSON model: " + modelText());
mutate({ op: "replace", path: "entities.Item.fields.step.values.2", value: { value: "LATE", label: "Late" } });
assertTrue(modelText().indexOf('"values": ["OPEN", "DONE", {"value":"LATE","label":"Late"}], "default"') > 0, "a value added beside short ones: " + modelText());
mutate({ op: "delete", path: "entities.Item.fields.step.values.0" });
mutate({ op: "replace", path: "entities.Item.fields.name.maxLength", value: 90 });
mutate({ op: "replace", path: "entities.Item.fields.due", value: { type: "date" } });
assertTrue(modelText().indexOf('"values": ["DONE", {"value":"LATE"') > 0 && modelText().indexOf('\n      "name": { "type": "string",  "maxLength": 90 },\n') > 0
	&& modelText().indexOf('},\n      "due": {"type":"date"}\n    }\n  }\n} }') > 0, "values, a field and a property: " + modelText());
mutate({ op: "delete", path: "entities.Item" });
var none = find(describe(), "entities");
assertTrue(none && none.children.length === 0 && JSON.parse(none.info).creationDescriptors.length === 1, "without an entity left, the node still takes one: " + JSON.stringify(none));
var commented = ["entities:", "  Item: # stock", "    fields:", "      # the name", "      name: { type: string } # short", "      size:", "        type: int64 # grams", ""].join("\n");
files.writeStringToFile(modelFile, commented, "UTF-8");
mutate({ op: "renameKey", path: "entities.Item.fields.name", value: "title" });
mutate({ op: "renameKey", path: "entities.Item.fields.size", value: "weight" });
var page = new java.io.File(__flowProjectDir, "_flow/flows/items.flow.js");
files.writeStringToFile(page, "local.rows = entity.list({ entity: \"Item\" });", "UTF-8");
var named = mutate({ op: "renameKey", path: "entities.Item", value: "Product" });
assertTrue(named.ok === false && named.error.code === "ENTITY_NAMED_ELSEWHERE" && /_flow\/flows\/items\.flow\.js/.test(named.error.message)
	&& modelText().indexOf("Item: # stock") > 0, "an entity a Flow names is not renamed alone: " + JSON.stringify(named).substring(0, 300));
files.writeStringToFile(page, "local.rows = entity.list({ entity: \"Items\" });", "UTF-8");
mutate({ op: "renameKey", path: "entities.Item", value: "Product" });
assertTrue(modelText() === commented.replace("name: {", "title: {").replace("size:", "weight:").replace("Item:", "Product:"), "renames in a YAML model keep its comments: " + modelText());
// a renamed field is renamed where the project names it, in the working copies too; what nothing proves refuses the rename
var listing = 'local.rows = entity.list({ entity: "Item", options: { filter: { size: 3 } } })\n', draft = listing + "local.first = local.rows.rows[0].values.size\n";
var other = new java.io.File(__flowProjectDir, "_flow/flows/other.flow.js");
files.writeStringToFile(modelFile, commented, "UTF-8");
files.writeStringToFile(page, listing, "UTF-8");
var drafts = {};
drafts[String(page.getCanonicalPath())] = draft;
var asked = mutate({ op: "renameKey", path: "entities.Item.fields.size", value: "weight" }, { dryRun: true, frontendSourceDrafts: drafts });
assertTrue(asked.ok === true && asked.written === false && !asked.sourceChanges && asked.usages.change.length === 2 && asked.usages.change[1].file === "_flow/flows/items.flow.js"
	&& asked.usages.change[1].line === 2 && modelText() === commented, "a dry run tells the usages: " + JSON.stringify(asked.usages));
var hidden = {};
hidden[String(page.getCanonicalPath())] = "local.rows = 0\n";
assertTrue(mutate({ op: "renameKey", path: "entities.Item.fields.size", value: "weight" }, { dryRun: true, frontendSourceDrafts: hidden }).usages.change.length === 1,
	"a usage of the saved file its working copy no longer shows is told");
var followed = mutate({ op: "renameKey", path: "entities.Item.fields.size", value: "weight" }, { frontendSourceDrafts: drafts });
assertTrue(followed.ok === true && followed.sourceChanges[String(page.getCanonicalPath())] === draft.replace("size: 3", "weight: 3").replace("values.size", "values.weight")
	&& String(files.readFileToString(page, "UTF-8")) === listing.replace("size: 3", "weight: 3") && followed.writtenTexts.length === 2
	&& followed.writtenTexts[1].before === commented && followed.writtenTexts[1].after === modelText(),
	"the working copy is answered, the saved file and the model are written: " + JSON.stringify(followed).substring(0, 600));
var kept = mutate({ op: "delete", path: "entities.Item.fields.weight" }, { frontendSourceDrafts: followed.sourceChanges });
assertTrue(kept.ok === false && kept.error.code === "ENTITY_FIELD_USED" && /items\.flow\.js:1, _flow\/flows\/items\.flow\.js:2/.test(kept.error.message), "a used field is not deleted: " + JSON.stringify(kept).substring(0, 300));
assertTrue(mutate({ op: "delete", path: "entities.Item" }).error.code === "ENTITY_NAMED_ELSEWHERE", "nor a named entity");
files.writeStringToFile(other, 'entity.save({ entity: input.entity, values: { weight: 1 } })', "UTF-8");
var doubt = mutate({ op: "renameKey", path: "entities.Item.fields.weight", value: "mass" });
assertTrue(doubt.ok === false && doubt.error.code === "ENTITY_FIELD_USAGE_UNSURE" && /other\.flow\.js:1/.test(doubt.error.message) && modelText() === followed.writtenTexts[1].after, "an unsure usage: " + JSON.stringify(doubt).substring(0, 300));
assertTrue(mutate({ op: "renameKey", path: "entities.Item.fields.weight", value: "mass" }, { dryRun: true }).usages.unsure.length === 1, "told by a dry run");
// the history of the Studio gives a former text back, unless the file was changed elsewhere
function former(texts) { return texts.map(function (text) { return { path: text.path, value: text.before, expected: text.after }; }); }
files.deleteQuietly(other);
var saved = String(files.readFileToString(page, "UTF-8"));
files.writeStringToFile(page, saved + "// edited\n", "UTF-8");
assertTrue(mutate({ op: "restoreTexts", value: former(followed.writtenTexts) }).error.code === "ENTITY_MODEL_CHANGED"
	&& modelText() === followed.writtenTexts[1].after, "not over a change made elsewhere");
files.writeStringToFile(page, saved, "UTF-8");
var back = mutate({ op: "restoreTexts", value: former(followed.writtenTexts) });
assertTrue(back.ok === true && back.written === true && modelText() === commented && String(files.readFileToString(page, "UTF-8")) === listing,
	"the former texts come back: " + JSON.stringify(back).substring(0, 300));
assertTrue(mutate({ op: "restoreTexts", value: [{ path: "../x", value: "", expected: "" }] }).ok === false, "only files of the project");
// a field added to the Flows beside another one: the lines are shown, then the chosen ones are written and undone at once
var likeModel = ["entities:", "  Item:", "    fields:", "      name: { type: string, maxLength: 80 }", "      size: decimal", "      due: { type: date, nullable: true } # new", ""].join("\n");
var creating = ['const _flow = { sourceVersion: 3, inputs: { name: { type: "any" } } }', "function items({ input, config, result }) {", '  if (!input.name) throw { code: "NAME" }',
	'  const row = entity.save({ entity: "Item", values: { name: input.name } })', "  return {", "    name: row.values.name,", "  }", "}", ""].join("\n");
var added = creating.replace('any" } }', 'any" }, due: { type: "any" } }').replace("input.name }", "input.name, due: input.due }").replace("values.name,", "values.name,\n    due: row.values.due,");
var listed = ["function other({ input, config, result }) {", '  const page = entity.list({ entity: "Item" })', '  return { items: page.rows.map(row => ({ name: row.values.name + "!", size: row.values.size })) }', "}", ""].join("\n");
files.writeStringToFile(modelFile, likeModel, "UTF-8"); files.writeStringToFile(page, creating, "UTF-8"); files.writeStringToFile(other, listed, "UTF-8");
var dueNode = find(describe(), "entities.Item.fields.due");
function onDue(call, action, more) {
	return JSON.parse(String(engine[call](JSON.stringify(Object.assign({ target: "engine", engineSource: "version: 1\n", root: { kind: "engine" }, action: action,
		targetObject: { kind: dueNode.kind, type: dueNode.type, path: dueNode.path, info: JSON.parse(dueNode.info) } }, more || {})))));
}
assertTrue(onDue("contextMenu").items.some(function (item) { return item.id === "entity.field.addLike"; }), "the menu of a field: " + JSON.stringify(onDue("contextMenu").items));
var shown = onDue("contextAction", { id: "entity.field.addLike" }).additions;
assertTrue(shown.like === "name" && shown.fields.join() === "name,size" && shown.changes.length === 3 && shown.changes[2].sure === false && !!shown.changes[2].reason
	&& shown.rules.map(function (rule) { return rule.file + ":" + rule.line; }).join() === "_flow/data/model.yaml:4,_flow/flows/items.flow.js:3" && !shown.changes[0].edits, "the lines to add: " + JSON.stringify(shown));
assertTrue(onDue("contextAction", { id: "entity.field.addLike", payload: { like: "size" } }).additions.changes.length === 1, "beside a chosen field");
var sureOnes = shown.changes.filter(function (change) { return change.sure; }).map(function (change) { return change.id; });
var asMutation = onDue("contextAction", { id: "entity.field.addLike", payload: { like: "name", changes: sureOnes } }).mutation;
var addedAnswer = mutate(asMutation);
assertTrue(addedAnswer.ok === true && addedAnswer.changed === true && addedAnswer.written === true && addedAnswer.writtenTexts.length === 1 && addedAnswer.selectionVirtualPath === "entities.Item.fields.due"
	&& String(files.readFileToString(page, "UTF-8")) === added && String(files.readFileToString(other, "UTF-8")) === listed && modelText() === likeModel,
	"the chosen lines are written, and nothing else: " + JSON.stringify(addedAnswer).substring(0, 500) + files.readFileToString(page, "UTF-8"));
assertTrue(mutate(asMutation).error.code === "ENTITY_FIELD_PLACES_CHANGED", "not twice");
assertTrue(mutate({ op: "restoreTexts", value: former(addedAnswer.writtenTexts) }).written === true && String(files.readFileToString(page, "UTF-8")) === creating, "one undo gives the Flows back");
// a file that cannot be written leaves the others as they were
var several = onDue("contextAction", { id: "entity.field.addLike" }).additions.changes.map(function (change) { return change.id; });
other.setWritable(false);
var refusedWrite = mutate({ op: "addFieldLike", path: "entities.Item.fields.due", value: { like: "name", changes: several } });
other.setWritable(true);
assertTrue(refusedWrite.ok === false && refusedWrite.error.code === "ENTITY_MODEL_NOT_WRITTEN" && String(files.readFileToString(page, "UTF-8")) === creating && String(files.readFileToString(other, "UTF-8")) === listed,
	"all the Flows or none: " + JSON.stringify(refusedWrite).substring(0, 400));
// an unsaved Flow keeps the lines unsaved
var unsaved = {}, pagePath = String(page.getCanonicalPath());
unsaved[pagePath] = "// edited\n" + creating;
var draftIds = onDue("contextAction", { id: "entity.field.addLike" }, { frontendSourceDrafts: unsaved }).additions.changes.filter(function (change) { return change.sure; }).map(function (change) { return change.id; });
var draftAnswer = mutate({ op: "addFieldLike", path: "entities.Item.fields.due", value: { like: "name", changes: draftIds } }, { frontendSourceDrafts: unsaved });
assertTrue(draftAnswer.ok === true && draftAnswer.changed === true && !draftAnswer.writtenTexts && draftAnswer.sourceChanges[pagePath] === "// edited\n" + added
	&& String(files.readFileToString(page, "UTF-8")) === creating, "the working copy alone: " + JSON.stringify(draftAnswer).substring(0, 500));
// the pages that use the Flow follow it, in the same change and the same undo
var formFile = new java.io.File(__flowProjectDir, "_flow/frontbuilder/svelte/model/App/src/routes/+page.flow.svelte");
var formText = ['<FlowComponent $$id="home">', '  <Variables>', '    <State $$id="name" type="string" value="" />', "  </Variables>", '  <Structure>', '    <Input $$id="nameIn" label="Name" bind:value={page.name} />',
	'    <CallSequence $$id="add" requestable=".items"><Variables>', '      <Variable name="name" value="@page.name" />', "    </Variables></CallSequence>", "  </Structure>", "</FlowComponent>", ""].join("\n");
files.writeStringToFile(formFile, formText, "UTF-8");
var withPage = onDue("contextAction", { id: "entity.field.addLike" }).additions.changes.filter(function (change) { return change.sure; }), ofPage = withPage.filter(function (change) { return /svelte$/.test(change.file); });
assertTrue(withPage.length === 3 && ofPage.length === 1 && ofPage[0].place === "form" && ofPage[0].lines.length === 3 && ofPage[0].needs.length === 1 && ofPage[0].needs[0] === withPage[0].id
	&& ofPage[0].lines[1].text === '<Input $$id="dueIn" label="Due" type="date" bind:value={page.due} />', "the page after its Flow: " + JSON.stringify(withPage));
assertTrue(mutate({ op: "addFieldLike", path: "entities.Item.fields.due", value: { like: "name", changes: [ofPage[0].id] } }).error.code === "INVALID_MUTATION"
	&& String(files.readFileToString(formFile, "UTF-8")) === formText, "not the page without its Flow");
var both = mutate({ op: "addFieldLike", path: "entities.Item.fields.due", value: { like: "name", changes: withPage.map(function (change) { return change.id; }) } });
assertTrue(both.ok === true && both.writtenTexts.length === 2 && String(files.readFileToString(page, "UTF-8")) === added && /name="due" value="@page\.due"/.test(String(files.readFileToString(formFile, "UTF-8"))),
	"the Flow and its page: " + JSON.stringify(both).substring(0, 500));
assertTrue(mutate({ op: "restoreTexts", value: former(both.writtenTexts) }).written === true && String(files.readFileToString(formFile, "UTF-8")) === formText && String(files.readFileToString(page, "UTF-8")) === creating, "one undo gives both back");
files.deleteQuietly(formFile);
files.deleteQuietly(other);
files.deleteQuietly(page);
files.writeStringToFile(modelFile, "%YAML 1.1\n---\nentities:\n  Item:\n    fields:\n      name: string # kept\n", "UTF-8");
var whole = mutate({ op: "replace", path: "entities.Item.label", value: "Items" });
assertTrue(whole.ok === false && whole.error.code === "ENTITY_MODEL_NOT_EDITABLE" && /# kept/.test(modelText()), "comments are not lost: " + JSON.stringify(whole).substring(0, 300));
[["entities", "Equipment"], ".entities.Equipment", "[entities].Equipment", "entities"].forEach(function (path) {
	var other = JSON.parse(String(engine.applyMutation(JSON.stringify({ target: "engine", engineSource: "version: 1\n",
		mutation: { op: "replace", path: path, value: {} } }))));
	assertTrue(other.ok === false && other.error.code === "ENTITY_MODEL_READ_ONLY", "path " + JSON.stringify(path) + ": " + JSON.stringify(other).substring(0, 300));
});
var batch = JSON.parse(String(engine.applyMutation(JSON.stringify({ target: "engine", engineSource: "version: 1\n",
	mutation: { op: "batch", mutations: [{ op: "replace", path: "config.a", value: 1 }, { op: "replace", path: "entities.E", value: {} }] } }))));
assertTrue(batch.ok === false && batch.error.code === "ENTITY_MODEL_READ_ONLY", "a batch: " + JSON.stringify(batch).substring(0, 300));
var rootMerge = JSON.parse(String(engine.applyMutation(JSON.stringify({ target: "engine", engineSource: "version: 1\n",
	mutation: { op: "merge", path: "", value: { entities: { E: {} } } } }))));
assertTrue(rootMerge.ok === false && rootMerge.error.code === "ENTITY_MODEL_READ_ONLY", "a merge at the root: " + JSON.stringify(rootMerge).substring(0, 300));
[{ op: "replace", value: { version: 1, entities: { E: {} } } }, { op: "renameKey", path: "config", value: "entities" }].forEach(function (mutation) {
	var refused = JSON.parse(String(engine.applyMutation(JSON.stringify({ target: "engine", engineSource: "version: 1\nconfig:\n  a: 1\n", mutation: mutation }))));
	assertTrue(refused.ok === false && refused.error.code === "ENTITY_MODEL_READ_ONLY", JSON.stringify(mutation) + ": " + JSON.stringify(refused).substring(0, 300));
});
var renamed = JSON.parse(String(engine.applyMutation(JSON.stringify({ target: "engine", engineSource: "version: 1\nconfig:\n  a: 1\n",
	mutation: { op: "renameKey", path: "config.a", value: "entities" } }))));
assertTrue(renamed.ok !== false, "a key of the configuration may be named entities: " + JSON.stringify(renamed).substring(0, 300));
var authoredDot = JSON.parse(String(engine.authoringMutate(JSON.stringify({ surface: "virtual", includeTree: false, dryRun: true,
	engineSource: "version: 1\n", mutation: { op: "replace", __engineMutationPath: "[entities].Equipment", value: {} } }))));
assertTrue(authoredDot.ok === false && authoredDot.error.code === "ENTITY_MODEL_READ_ONLY", "an authoring path in brackets: " + JSON.stringify(authoredDot).substring(0, 300));
var config = JSON.parse(String(engine.applyMutation(JSON.stringify({ target: "engine", engineSource: "version: 1\n",
	mutation: { op: "replace", path: "config.entitiesLabel", value: "x" } }))));
assertTrue(config.ok !== false, "a key of the configuration is still changed: " + JSON.stringify(config).substring(0, 300));

files.writeStringToFile(new java.io.File(__flowProjectDir, "_flow/data/model.yaml"), [
	"version: 2", "entities:", "  Item:", "    fields:", "      a.b: string", "      a_b: number", "      a-b: date", ""
].join("\n"), "UTF-8");
var item = find(describe(), "entities.Item");
var ids = item.children.map(function (child) { return child.name; });
assertTrue(ids.length === 3 && ids[0] !== ids[1] && ids[1] !== ids[2] && ids[0] !== ids[2], "three fields, three ids: " + ids);

files.writeStringToFile(new java.io.File(__flowProjectDir, "_flow/data/model.yaml"), "entities:\n  Item: [\n", "UTF-8");
var broken = find(describe(), "entities");
assertTrue(broken && broken.kind === "error" && broken.summary.indexOf("\n") < 0, "an unreadable model gives one line: " + JSON.stringify(broken).substring(0, 400));
print("tree-entities-node OK (" + checks + " checks)");
