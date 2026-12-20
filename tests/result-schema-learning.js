// The schema of the result of a Flow is learned by the runs that ask for it (learnResultSchema: the run of a developer
// in the Studio) and stored in _flow/schemas/<Flow>/result.out.schema.json, a file meant to be committed. This test
// proves that learning harms neither the run nor the file:
// - a folder or a file that cannot be written, or a result that holds itself, leaves the answer of a plain run (no
//   AccessDeniedException with an absolute path, no StackOverflowError);
// - a field that comes back null keeps its type and its nested paths, a null or text result does not replace the
//   whole schema, and two results in turn do not rewrite the file at each run;
// - an empty file, or one left with the marks of a merge conflict, counts as no file and is written again, and
//   requestable.schema answers;
// - the keys of a map (e-mails, identifiers) are not written as field names: a map is stored as the schema of its
//   values, none of its keys;
// - runs that returned no field ({} or null) do not make the result learned: the schema of the code stays the one
//   given.
var engineDir = String(new java.io.File(arguments.length > 0 ? arguments[0] : "_flow").getAbsolutePath());
var __flowEngineDir = engineDir;
var FileUtils = Packages.org.apache.commons.io.FileUtils;
var checks = 0;
function assertTrue(value, message) {
	checks++;
	if (!value) throw new Error(message);
}

var root = new java.io.File(Packages.java.lang.System.getProperty("java.io.tmpdir"), "flow-result-schema-learning").getCanonicalFile();
if (root.isDirectory()) {
	FileUtils.deleteDirectory(root);
}
var __flowProjectDir = String(root.getAbsolutePath());
function write(path, text) { FileUtils.writeStringToFile(new java.io.File(root, path), text, "UTF-8"); }
function flowFile(name) { return new java.io.File(root, "_flow/flows/" + name + ".flow.js"); }
function flowSource(name) { return String(FileUtils.readFileToString(flowFile(name), "UTF-8")); }
function schemaFile(name) { return new java.io.File(root, "_flow/schemas/" + name + "/result.out.schema.json"); }
function schemaText(name) { return String(FileUtils.readFileToString(schemaFile(name), "UTF-8")); }
function schema(name) { return JSON.parse(schemaText(name)); }

// Standalone there are no Convertigo objects: the Flows of the project are given as the engine finds them.
function __requestableByQName(qname) {
	var parts = String(qname).split(".");
	if (parts.length !== 2 || parts[0] !== "Learning" || !flowFile(parts[1]).isFile()) return null;
	return {
		getClass: function () { return { getName: function () { return "com.twinsoft.convertigo.beans.flow.Flow"; } }; },
		getProject: function () { return { getName: function () { return "Learning"; }, getDirPath: function () { return String(root.getAbsolutePath()); } }; },
		getName: function () { return parts[1]; },
		getFlowSource: function () { return flowSource(parts[1]); },
		getAllVariables: function () { return new java.util.ArrayList(); },
		getAccessibility: function () { return "Public"; }
	};
}
var source = String(FileUtils.readFileToString(new java.io.File(engineDir, "Engine.js"), "UTF-8"));
var anchor = "context: typeof context === \"undefined\" ? null : context\n\t\t};\n\t}\n";
assertTrue(source.split(anchor).length === 2, "Observation anchor changed: the environment of the requestable service");
var engine = eval(source.replace(anchor, "requestableByQName: __requestableByQName, " + anchor));

write("c8oProject.yaml", "↓Learning [core.Project]:\n");
// Each Flow answers the JSON it receives: the test chooses the result of each run.
["Fields", "Whole", "Turns", "Kinds", "Empty", "Conflict", "Keys", "Wide", "Frozen", "Closed", "Nothing", "Nulls"].forEach(function (name) {
	write("_flow/flows/" + name + ".flow.js", 'const _flow = { sourceVersion: 3 }\n\nfunction ' + name + '({ input }) {\n  return JSON.parse(input.payload)\n}\n');
});
// A result that holds itself.
write("_flow/flows/Loop.flow.js", 'const _flow = { sourceVersion: 3 }\n\nfunction Loop({ input }) {\n  const node = { name: "a", rows: [{ id: 1 }] }\n  node.self = node\n  return node\n}\n');

function run(name, payload, learn) {
	var request = { flowName: name, flowSource: flowSource(name), input: payload === undefined ? {} : { payload: JSON.stringify(payload) } };
	if (learn) request.learnResultSchema = true;
	return JSON.parse(String(engine.run(JSON.stringify(request))));
}
function learn(name, payload) { return run(name, payload, true); }
function updates(answer) { return (answer.schemaUpdates || []).length; }
function requestableSchema(name) {
	return JSON.parse(String(engine.requestableSchema(JSON.stringify({ requestable: "." + name, project: "Learning",
		projectDir: String(root.getAbsolutePath()) }))));
}
function leftovers(name) {
	return Array.prototype.slice.call(schemaFile(name).getParentFile().list()).map(String).filter(function (file) {
		return file !== "result.out.schema.json";
	});
}

var locked = [];
try {
	// 1. Learning never changes the answer of a run.
	// A folder that cannot be written: the answer of a plain run, nothing learned, no path of the machine.
	var schemas = new java.io.File(root, "_flow/schemas");
	schemas.mkdirs();
	schemas.setWritable(false, false);
	locked.push(schemas);
	var plainClosed = run("Closed", { a: 1 });
	var learningClosed = learn("Closed", { a: 1 });
	schemas.setWritable(true, false);
	assertTrue(plainClosed.ok === true && JSON.stringify(learningClosed) === JSON.stringify(plainClosed) && !schemaFile("Closed").exists(),
		"a schemas folder that cannot be written changed the answer of the run: " + JSON.stringify(learningClosed));
	// A stored file a human keeps read-only stays as it is, and the run answers.
	learn("Frozen", { a: 1 });
	var frozen = schemaText("Frozen");
	schemaFile("Frozen").setWritable(false, false);
	locked.push(schemaFile("Frozen"));
	var learningFrozen = learn("Frozen", { a: 1, b: "new" });
	schemaFile("Frozen").setWritable(true, false);
	assertTrue(learningFrozen.ok === true && learningFrozen.result.b === "new" && updates(learningFrozen) === 0 && schemaText("Frozen") === frozen,
		"a read-only schema file changed the run or was rewritten: " + JSON.stringify(learningFrozen));
	// A result that holds itself: the answer of a plain run, and what is not a loop is learned.
	var plainLoop = run("Loop");
	var learningLoop = learn("Loop");
	assertTrue(plainLoop.ok === true && plainLoop.result.self === "[Circular]" &&
		JSON.stringify(learningLoop.result) === JSON.stringify(plainLoop.result),
		"a result that holds itself is not answered as a plain run answers it: " + JSON.stringify(learningLoop).substring(0, 300));
	var loop = schema("Loop");
	assertTrue(loop.properties.name.type === "string" && loop.properties.self.type === "unknown" &&
		loop.properties.rows.items.properties.id.type === "integer",
		"the schema of a result that holds itself: " + JSON.stringify(loop));

	// 2. What is stored is completed, never reduced.
	// A field that comes back null, or does not come back, keeps its type and its nested paths.
	learn("Fields", { name: "Ada", user: { id: 1, mail: "ada@example.com" }, rows: [{ id: 1, tags: ["a"] }] });
	var fields = schemaText("Fields");
	var nulls = learn("Fields", { name: null, user: null, rows: null });
	var missing = learn("Fields", {});
	var noRows = learn("Fields", { name: "Ada", user: { id: 2 }, rows: [null] });
	assertTrue(updates(nulls) === 0 && updates(missing) === 0 && updates(noRows) === 0 && schemaText("Fields") === fields &&
		schema("Fields").properties.user.properties.mail.type === "string" &&
		schema("Fields").properties.rows.items.properties.tags.items.type === "string",
		"a null or missing field reduced the stored schema: " + schemaText("Fields"));
	// A field first seen null takes the type seen later.
	learn("Fields", { name: "Ada", note: null });
	assertTrue(schema("Fields").properties.note.type === "null", "a field only seen null: " + schemaText("Fields"));
	learn("Fields", { note: { text: "hello" } });
	assertTrue(schema("Fields").properties.note.properties.text.type === "string" && schema("Fields").properties.user.properties.id.type === "integer",
		"a field first seen null did not take the shape seen later: " + schemaText("Fields"));
	// A result of another kind (null, a text, a list, a number) never replaces a known object schema.
	learn("Whole", { id: 1, rows: [{ a: 1 }] });
	var whole = schemaText("Whole");
	[null, "unavailable", [1, 2], 42, false].forEach(function (other) {
		var answer = learn("Whole", other);
		assertTrue(answer.ok === true && updates(answer) === 0 && schemaText("Whole") === whole,
			"a result " + JSON.stringify(other) + " replaced the stored schema: " + schemaText("Whole"));
	});
	// A text, then an object: the object is what tells paths, and it stays.
	learn("Kinds", "unavailable");
	learn("Kinds", { state: "ok" });
	learn("Kinds", "unavailable");
	assertTrue(schema("Kinds").type === "object" && schema("Kinds").properties.state.type === "string",
		"a result that became an object: " + schemaText("Kinds"));
	// Two results in turn (the data, then an error; a reference once a number, once a text): both are known after the
	// first turn, then the file never changes again.
	var success = { error: null, data: { id: 1, label: "one" }, ref: 12, amount: 80 };
	var failure = { error: { code: "E1", message: "refused" }, data: null, ref: "A12", amount: 1200.5 };
	learn("Turns", success);
	learn("Turns", failure);
	var turns = schemaText("Turns");
	var stamp = schemaFile("Turns").lastModified();
	for (var turn = 0; turn < 3; turn++) {
		assertTrue(updates(learn("Turns", success)) === 0 && updates(learn("Turns", failure)) === 0 && schemaText("Turns") === turns,
			"two results in turn rewrite the file at turn " + turn + ": " + schemaText("Turns"));
	}
	assertTrue(schemaFile("Turns").lastModified() === stamp && schema("Turns").properties.error.properties.code.type === "string" &&
		schema("Turns").properties.data.properties.label.type === "string" && schema("Turns").properties.ref.type === "integer" &&
		schema("Turns").properties.amount.type === "number", "two results in turn do not end on one schema: " + turns);

	// 3. A stored file that cannot be read counts as no file, and the next learning run writes it again.
	[["Empty", ""], ["Conflict", '<<<<<<< HEAD\n{ "type": "object" }\n=======\n{ "type": "array" }\n>>>>>>> other\n']].forEach(function (broken) {
		var name = broken[0];
		write("_flow/schemas/" + name + "/result.out.schema.json", broken[1]);
		var read = requestableSchema(name);
		assertTrue(read.ok === true && read.schemaOrigin === "code",
			"a stored schema that cannot be read (" + name + ") fails requestable.schema: " + JSON.stringify(read).substring(0, 300));
		var repaired = learn(name, { city: "Paris" });
		assertTrue(repaired.ok === true && updates(repaired) === 1 && schema(name).properties.city.type === "string" &&
			requestableSchema(name).schemaOrigin === "learned", "a stored schema that cannot be read (" + name + ") is not written again");
	});
	// The file ends with a newline, and nothing else is left beside it.
	assertTrue(/\}\n$/.test(schemaText("Empty")) && !/\n\n$/.test(schemaText("Empty")) && leftovers("Empty").length === 0 &&
		leftovers("Turns").length === 0, "the stored file: " + JSON.stringify(schemaText("Empty")) + ", beside it: " + leftovers("Empty"));

	// 4. Keys that are data are not stored: an object whose keys are not all plain names, or that has more than 40
	// keys, is a map, known by the schema of its values.
	learn("Keys", { owner: "team", byMail: { "ada@example.com": { n: 1, last: null }, "linus@example.com": { n: 2, last: "2026-12-20" } } });
	var keys = schema("Keys");
	assertTrue(schemaText("Keys").indexOf("example.com") === -1 && keys.properties.owner.type === "string" &&
		keys.properties.byMail.type === "object" && keys.properties.byMail.properties === undefined &&
		keys.properties.byMail.additionalProperties.properties.n.type === "integer" &&
		keys.properties.byMail.additionalProperties.properties.last.type === "string",
		"the keys of a map are written, or its values are not told: " + schemaText("Keys"));
	// Other keys at the next run change nothing; a field never seen in a value is added to the values.
	var keysText = schemaText("Keys");
	assertTrue(updates(learn("Keys", { owner: "team", byMail: { "grace@example.com": { n: 3 } } })) === 0 && schemaText("Keys") === keysText,
		"other keys of a map rewrite the file: " + schemaText("Keys"));
	learn("Keys", { owner: "team", byMail: { "grace@example.com": { n: 3, city: "Paris" } } });
	assertTrue(schema("Keys").properties.byMail.additionalProperties.properties.city.type === "string" &&
		schemaText("Keys").indexOf("example.com") === -1, "a map is not completed by its values: " + schemaText("Keys"));
	// An object known by its fields that turns out to be a map (a key that is not a name) becomes one, for good.
	learn("Keys", { owner: "team", byMail: {}, totals: { y2025: 1 } });
	assertTrue(schema("Keys").properties.totals.properties.y2025.type === "integer", "an object with plain names: " + schemaText("Keys"));
	learn("Keys", { totals: { "2026": 2.5 } });
	learn("Keys", { totals: { y2025: 1 } });
	assertTrue(schema("Keys").properties.totals.properties === undefined && schema("Keys").properties.totals.additionalProperties.type === "number" &&
		schemaText("Keys").indexOf("y2025") === -1 && schemaText("Keys").indexOf("2026") === -1,
		"an object that turned out to be a map: " + schemaText("Keys"));
	// 40 fields are fields; one more and the object is a map, whatever the names, and the file stops growing.
	function wide(count, prefix) {
		var out = {};
		for (var i = 0; i < count; i++) out[prefix + i] = i;
		return out;
	}
	learn("Wide", { row: wide(40, "field") });
	assertTrue(Object.keys(schema("Wide").properties.row.properties).length === 40, "40 fields are not kept as fields: " + schemaText("Wide").length);
	learn("Wide", { row: wide(300, "id") });
	var wideText = schemaText("Wide");
	assertTrue(schema("Wide").properties.row.properties === undefined && schema("Wide").properties.row.additionalProperties.type === "integer" &&
		wideText.indexOf("id7") === -1 && wideText.indexOf("field7") === -1 && wideText.length < 400,
		"an object of 300 keys is not a map: " + wideText.substring(0, 300));
	assertTrue(updates(learn("Wide", { row: wide(300, "other") })) === 0 && schemaText("Wide") === wideText,
		"other keys make the file grow: " + schemaText("Wide").length);
	// A map at the root of a result is a known result.
	learn("Wide", null);
	write("_flow/flows/Root.flow.js", 'const _flow = { sourceVersion: 3 }\n\nfunction Root({ input }) {\n  return JSON.parse(input.payload)\n}\n');
	learn("Root", { "ada@example.com": { n: 1 } });
	var rootSchema = requestableSchema("Root");
	assertTrue(rootSchema.ok === true && rootSchema.schemaOrigin === "learned" && rootSchema.schema.type === "object" &&
		rootSchema.schema.additionalProperties.properties.n.type === "integer", "a map at the root is not a learned result: " + JSON.stringify(rootSchema).substring(0, 300));

	// 5. Runs that returned no field ({} or null) tell no more than the code: the result is not said learned, and the
	// schema given is the one of the code, until a run returns a field.
	function effective(name) {
		return JSON.parse(String(engine.outputSchema(JSON.stringify({ flowName: name, flowSource: flowSource(name), source: "effective",
			detail: "full", allowRequestableSchema: false }))));
	}
	[["Nothing", {}], ["Nulls", null]].forEach(function (empty) {
		var name = empty[0];
		learn(name, empty[1]);
		var told = effective(name);
		var read = requestableSchema(name);
		assertTrue(schemaFile(name).isFile() && told.learned === true && told.source === "static" && read.ok === true && read.schemaOrigin === "code" &&
			read.schema.type !== "null", "a run that returned " + JSON.stringify(empty[1]) + " is the learned result: " +
			JSON.stringify({ source: told.source, learned: told.learned, schema: told.schema, origin: read.schemaOrigin }));
	});
	learn("Nothing", { id: 1 });
	assertTrue(effective("Nothing").source === "learned" && requestableSchema("Nothing").schemaOrigin === "learned" &&
		requestableSchema("Nothing").schema.properties.id.type === "integer", "a run that returned a field after an empty one is not learned");
} finally {
	locked.forEach(function (file) { file.setWritable(true, false); });
	FileUtils.deleteDirectory(root);
}
print("result-schema-learning OK (" + checks + " checks)");
