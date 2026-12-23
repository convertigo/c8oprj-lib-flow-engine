// A person declares the inputs of a Flow from its tree, without writing its header: the Inputs node is there before the
// first input and its palette offers one entry, an input is a node whose Properties are its name, type, default value,
// required and description, and it is renamed and deleted as the other nodes. Each change writes the inputs entry of
// the header (_flow.inputs, the format a header written by hand has) and nothing else: the rest of the text, its line
// endings and the other entries of the header stay as their author wrote them. The requests are those the Studio sends:
// the palette of a node, the action of a palette entry, the mutation named by the node for a property typed as text.
var engineDir = new java.io.File(arguments.length ? arguments[0] : "_flow").getCanonicalFile();
var __flowEngineDir = String(engineDir.getAbsolutePath());
var __flowProjectDir = String(java.nio.file.Files.createTempDirectory("flow-inputs-authoring-").toFile().getAbsolutePath());
var files = Packages.org.apache.commons.io.FileUtils;
var engine = eval(String(files.readFileToString(new java.io.File(engineDir, "Engine.js"), "UTF-8")));
function api(name, request) { return JSON.parse(String(engine[name](JSON.stringify(request)))); }
function check(ok, message) { if (!ok) throw new Error(message); }
function same(label, actual, expected) {
	check(actual === expected, label + "\n  expected: " + JSON.stringify(expected) + "\n  actual:   " + JSON.stringify(actual));
}

// The Flow a Studio creates, before any save (DEFAULT_FLOW_SOURCE of the Flow bean).
var BODY = "function Flow({ input, config, result }) {\n  return result\n}\n";
var BORN = "const _flow = { sourceVersion: 3 }\n" + BODY;

function tree(source, options) {
	return api("describeTree", Object.assign({ target: "flow", name: "Flow", flowSource: source }, options || {}));
}
function nodeAt(source, path, options) {
	var found = null;
	(function walk(nodes) {
		(nodes || []).forEach(function (node) {
			if (node.path === path) found = node;
			walk(node.children);
		});
	})(tree(source, options).children);
	return found && Object.assign({}, found, { info: JSON.parse(found.info || "{}"), definition: JSON.parse(found.definition || "null") });
}
function palette(source, focusPath) {
	return api("authoringPalette", { target: "flow", name: "Flow", flowSource: source, surface: "virtual", focusPath: focusPath,
		position: "inside", detail: "compact", applyFallback: false });
}
// What the Studio sends for a palette entry dropped on a node.
function drop(source, item, targetPath) {
	return api("authoringMutate", { target: "flow", name: "Flow", flowSource: source, surface: "virtual", includeTree: true,
		action: { id: item.authoringAction.id, targetPath: targetPath, position: "inside", targetSlotId: item.targetSlot.id } });
}
function mutate(source, mutation) {
	return api("applyMutation", { target: "flow", name: "Flow", flowSource: source, includeTree: true, mutation: mutation });
}
// What the Studio sends for a property of a node typed in its Properties: the text becomes a value by the definition
// of the property, and goes to the path of the node with the mutation the node names.
function edit(source, input, property, text) {
	var node = nodeAt(source, "flow.inputs." + input);
	var typed = api("propertyValue", { propertyDefinition: node.info.propertyDefinitions[property], text: text });
	check(typed.ok, "the text " + JSON.stringify(text) + " is taken for " + property + ": " + JSON.stringify(typed.error));
	return mutate(source, { op: node.info.sourceMutationOp, path: node.path + "." + property, value: typed.value });
}
function rename(source, input, name) {
	return mutate(source, Object.assign({}, nodeAt(source, "flow.inputs." + input).info.renameMutation, { value: name }));
}
function remove(source, input) { return mutate(source, { op: "delete", path: "flow.inputs." + input }); }
function inputsOf(out) {
	var folder = (out.children || []).filter(function (node) { return node.path === "flow.inputs"; })[0];
	return folder ? folder.children.map(function (node) { return node.summary; }) : null;
}
function written(label, out, expected) {
	check(out.ok, label + " is refused: " + JSON.stringify(out.error));
	same(label, out.source, expected);
	return out.source;
}
function refused(label, out, code, sentence) {
	check(!out.ok && out.error.code === code, label + " must be refused with " + code + ": " + JSON.stringify(out.error || out.source));
	same(label + ", the sentence shown", out.error.message, sentence);
}

// --- a Flow without input: the place to add one is there, and offers inputs only ---
var inputs = nodeAt(BORN, "flow.inputs");
check(inputs && inputs.summary === "Inputs" && inputs.children.length === 0, "a Flow without input shows an empty Inputs node");
check(inputs.info.sourceWritable === true && inputs.info.deletable === false, "the Inputs node is written to and stays");
var offered = palette(BORN, "flow.inputs");
check(offered.ok && offered.items.length === 1, "the palette of Inputs offers one entry, no block: " + JSON.stringify(offered.items.map(function (item) { return item.id; })).substring(0, 300));
var addInput = offered.items[0];
check(addInput.label === "Add input" && addInput.category === "Flow inputs" && addInput.authoringAction && addInput.targetSlot.id === "entries",
	"the entry is Add input, applied by its action: " + JSON.stringify(addInput).substring(0, 400));
check(!palette(BORN, "nodes").items.some(function (item) { return item.id === addInput.id; }), "the list of blocks of the Flow does not offer an input");
// the entry names its icon as a block of the palette does: the name of the icon, beside the files a Studio draws
function iconForm(item) {
	return ["icon", "iconify", "iconUrl", "iconSvg", "iconFile", "iconFile16", "iconFile32"].filter(function (key) { return !!item[key]; }).join(" ");
}
var aBlock = palette(BORN, "nodes").items.filter(function (item) { return item.id === "flow.block.comment"; })[0];
check(addInput.icon === "mdi:variable" && addInput.iconify === addInput.icon && aBlock.iconify === aBlock.icon,
	"the entry and a block name their icon: " + JSON.stringify([addInput.icon, addInput.iconify, aBlock.icon, aBlock.iconify]));
same("the icon of the entry is given in the form of the icon of a block", iconForm(addInput), iconForm(aBlock));
check(nodeAt(BORN, "flow.inputs", { readOnlyReference: true }) === null, "a Flow that cannot be written shows no empty Inputs node");

// --- add an input to the Flow never saved, then a second: the header alone changes ---
var added = drop(BORN, addInput, "flow.inputs");
var source = written("first input of a Flow never saved", added,
	'const _flow = { sourceVersion: 3, inputs: { input: { type: "string" } } }\n' + BODY);
same("the new input is the selection", added.selectionMutationPath, "flow.inputs.input");
same("the new input is in the tree at once", JSON.stringify(inputsOf(added)), '["input: string"]');
added = drop(source, palette(source, "flow.inputs").items[0], "flow.inputs");
source = written("second input", added,
	'const _flow = { sourceVersion: 3, inputs: { input: { type: "string" }, input2: { type: "string" } } }\n' + BODY);
same("the second input is the selection", added.selectionMutationPath, "flow.inputs.input2");

// --- an input is a node with its Properties ---
var node = nodeAt(source, "flow.inputs.input2");
check(node.kind === "input" && node.info.deletable === true && node.info.sourceWritable === true && node.children.length === 0,
	"an input is one node that is deleted and written to: " + JSON.stringify(node).substring(0, 300));
same("the Properties of an input", JSON.stringify(node.info.propertyOrder), '["name","type","default","required","description"]');
same("the types offered are those a header accepts",
	JSON.stringify(node.info.propertyDefinitions.type["enum"]), '["string","integer","number","boolean","array","object","any"]');
same("the name shown is the name of the input", node.info.propertyDefinitions.name["default"], "input2");
check(palette(source, "flow.inputs.input2").items.length === 0, "an input takes nothing from the palette");

// --- name: by the tree or by the property, the input keeps its place and its former name is gone ---
var renamed = rename(source, "input", "customer");
source = written("renamed in the tree", renamed,
	'const _flow = { sourceVersion: 3, inputs: { customer: { type: "string" }, input2: { type: "string" } } }\n' + BODY);
same("the renamed input stays the selection", renamed.selectionMutationPath, "flow.inputs.customer");
renamed = edit(source, "input2", "name", "limit");
source = written("renamed in the Properties", renamed,
	'const _flow = { sourceVersion: 3, inputs: { customer: { type: "string" }, limit: { type: "string" } } }\n' + BODY);
same("the input renamed in the Properties stays the selection", renamed.selectionMutationPath, "flow.inputs.limit");
// the code of the Flow reads the input under its new name; a text and a member of the same name stay as they are
var READS = 'const _flow = { sourceVersion: 3, inputs: { loanId: { type: "string" }, loan: { type: "string" } } }\n'
	+ 'function Flow({ input, config, result }) {\n  const row = { loanId: input.loanId, loan: input.loan, text: "loanId" }\n'
	+ '  if (!input.loanId) {\n    return { id: row.loanId }\n  }\n  return { id: input["loanId"] + "-" + row.loanId }\n}\n';
renamed = rename(READS, "loanId", "ref");
written("an input the code reads", renamed, READS.replace("inputs: { loanId", "inputs: { ref").replace(/input\.loanId/g, "input.ref").replace('input["loanId"]', 'input["ref"]'));
var LITERALS = READS.replace('text: "loanId"', 'text: \'input["loanId"]\', note: `input["loanId"] \\${input["loanId"]} ${input["loanId"] || "{"}`, input: { loanId: 1 }')
	.replace('row.loanId }\n}', 'row.input["loanId"] }\n}').replace("  if (", '  // input["loanId"]\n  if (');
written("only the reads of the input", rename(LITERALS, "loanId", "ref"), LITERALS.replace("inputs: { loanId", "inputs: { ref").replace(/input\.loanId/g, "input.ref")
	.replace('${input["loanId"] ||', '${input["ref"] ||').replace('id: input["loanId"]', 'id: input["ref"]'));
check(JSON.stringify(renamed.children).indexOf("input.loanId") === -1, "the tree reads the input under its new name");
var tagged = nodeAt('const _flow = { sourceVersion: 3, config: { roles: [{ name: "reader" }] } }\n' + BODY, "flow.config.roles");
same("a list of the configuration is shown as it is written", tagged && tagged.summary, 'roles: [{"name":"reader"}]');
refused("a name already taken", edit(source, "limit", "name", "customer"), "MUTATION_NAME_CONFLICT", "This Flow already has an input named customer.");
refused("a name that is not an identifier", rename(source, "limit", "my limit"), "INVALID_MUTATION_NAME",
	"The name of an input begins with a letter or one underscore, followed by letters, digits or underscores.");
refused("a reserved name", rename(source, "limit", "__body"), "INVALID_MUTATION_NAME",
	"The name of an input begins with a letter or one underscore, followed by letters, digits or underscores.");

// --- type, default value, required, description ---
function header(inputsText) { return "const _flow = { sourceVersion: 3, inputs: " + inputsText + " }\n" + BODY; }
source = written("type", edit(source, "limit", "type", "number"), header('{ customer: { type: "string" }, limit: { type: "number" } }'));
source = written("default value of a text: the text typed, digits included", edit(source, "customer", "default", "42"),
	header('{ customer: { type: "string", default: "42" }, limit: { type: "number" } }'));
source = written("emptied default value: no default value", edit(source, "customer", "default", ""),
	header('{ customer: { type: "string" }, limit: { type: "number" } }'));
source = written("default value of a number, typed as text", edit(source, "limit", "default", "10"),
	header('{ customer: { type: "string" }, limit: { type: "number", default: 10 } }'));
same("the tree says the type and the default value", JSON.stringify(inputsOf(tree(source))), '["customer: string","limit: number = 10"]');
refused("a default value that is not of the type", edit(source, "limit", "default", "ten"), "FLOW_INPUT_DEFAULT_INVALID",
	'The default value of input limit does not fit its type: Expected a number, received the text "ten".');
refused("a type the default value cannot take", edit(source, "limit", "type", "boolean"), "FLOW_INPUT_DEFAULT_INVALID",
	"The default value of input limit does not fit its type: Expected a boolean (true, false, 1 or 0), received a value of type number."
	+ " Change or clear the default value before changing the type.");
source = written("a type the default value takes: the default value follows", edit(source, "limit", "type", "string"),
	header('{ customer: { type: "string" }, limit: { type: "string", default: "10" } }'));
source = written("back to a number", edit(source, "limit", "type", "integer"),
	header('{ customer: { type: "string" }, limit: { type: "integer", default: 10 } }'));
// past 120 columns the inputs take one line each, as the writer of a header lays a value out
source = written("required", edit(source, "customer", "required", "true"),
	header('{\n  customer: { type: "string", required: true },\n  limit: { type: "integer", default: 10 },\n}'));
same("the tree says a required input", JSON.stringify(inputsOf(tree(source))), '["customer: string, required","limit: integer = 10"]');
source = written("description", edit(source, "customer", "description", "Customer to list the orders of"),
	header('{\n  customer: { type: "string", required: true, description: "Customer to list the orders of" },\n  limit: { type: "integer", default: 10 },\n}'));
source = written("emptied description: no description", edit(source, "customer", "description", ""),
	header('{\n  customer: { type: "string", required: true },\n  limit: { type: "integer", default: 10 },\n}'));
// written false, not removed: the variable of the Flow synchronized from the header follows what the header says
source = written("not required any more", edit(source, "customer", "required", "false"),
	header('{\n  customer: { type: "string", required: false },\n  limit: { type: "integer", default: 10 },\n}'));

// --- the default values of the other types ---
var typedSource = header('{ flag: { type: "boolean" }, rows: { type: "array" }, filter: { type: "object" }, free: { type: "any" } }');
check(nodeAt(typedSource, "flow.inputs.flag").info.propertyDefinitions["default"].kind === "boolean", "the default value of a boolean is chosen, true or false");
typedSource = written("default value of a boolean", edit(typedSource, "flag", "default", "true"),
	header('{\n  flag: { type: "boolean", default: true },\n  rows: { type: "array" },\n  filter: { type: "object" },\n  free: { type: "any" },\n}'));
typedSource = written("default value of an array, typed as JSON", edit(typedSource, "rows", "default", '["a", "b"]'),
	header('{\n  flag: { type: "boolean", default: true },\n  rows: { type: "array", default: ["a", "b"] },\n  filter: { type: "object" },\n  free: { type: "any" },\n}'));
refused("a default value that is not an object", edit(typedSource, "filter", "default", "everything"), "FLOW_INPUT_DEFAULT_INVALID",
	'The default value of input filter does not fit its type: Expected an object, received the text "everything".');
check(edit(typedSource, "filter", "default", '{ "status": "open" }').source.indexOf('filter: { type: "object", default: { status: "open" } },') > 0,
	"default value of an object, typed as JSON");
check(edit(typedSource, "free", "default", "${limit}").source.indexOf('free: { type: "any", default: "${limit}" },') > 0,
	"a default value naming a symbol is kept as it is typed");

// --- delete: one input, then the last one; the Inputs node stays to take the next ---
var removed = remove(source, "customer");
source = written("deleted input", removed, header('{ limit: { type: "integer", default: 10 } }'));
same("the deleted input left the tree", JSON.stringify(inputsOf(removed)), '["limit: integer = 10"]');
removed = remove(source, "limit");
source = written("last input deleted", removed, "const _flow = { sourceVersion: 3, inputs: {} }\n" + BODY);
same("the Inputs node stays, empty", JSON.stringify(inputsOf(removed)), "[]");
source = written("an input added again", drop(source, palette(source, "flow.inputs").items[0], "flow.inputs"),
	'const _flow = { sourceVersion: 3, inputs: { input: { type: "string" } } }\n' + BODY);

// --- copy and paste: what the Studio sends for an input pasted on Inputs or on another input ---
function paste(text, targetPath, transfer) {
	return api("authoringMutate", { target: "flow", name: "Flow", flowSource: text, surface: "virtual", includeTree: true,
		transfer: Object.assign({ targetPath: targetPath }, transfer) });
}
var copied = { sourcePath: "flow.inputs.input", name: "input", traits: ["flow.input"], value: { type: "integer", "default": 3 } };
var pasted = paste(source, "flow.inputs", copied);
written("an input pasted on Inputs takes a free name", pasted, header('{ input: { type: "string" }, input2: { type: "integer", default: 3 } }'));
same("the pasted input is the selection", pasted.selectionMutationPath, "flow.inputs.input2");
written("an input pasted on an input goes beside it", paste(source, "flow.inputs.input", copied),
	header('{ input: { type: "string" }, input2: { type: "integer", default: 3 } }'));
refused("what is not an input is not pasted on Inputs",
	paste(source, "flow.inputs", { sourcePath: "flow.config.api", name: "api", traits: ["config.group"], value: { url: "http://x" } }),
	"INVALID_AUTHORING_TRANSFER_TARGET", "Neither this object nor its parents accept the copied object's traits.");
check(palette(source, "flow.inputs").items.length === 1
	&& api("authoringPalette", { target: "flow", name: "Flow", flowSource: source, readOnlyReference: true, surface: "virtual",
		focusPath: "flow.inputs", position: "inside", detail: "compact", applyFallback: false }).items.length === 0,
	"a Flow that cannot be written offers no input to add");

// --- the rest of the text is its author's: other entries of the header, layout, comments, line endings ---
var AUTHORED = [
	"// Lists the orders of a customer.",
	"const _flow = {",
	"  sourceVersion: 3,",
	"  accessibility: 'private', // not called from outside",
	"  inputs: { customer: { type: 'string' } },",
	"  config: { api: { url: \"http://orders.example\" },   retries: 2 },",
	"}",
	"",
	"function Flow({ input, config, result }) {",
	"  // the body is not written again",
	"  const   who = input.customer",
	"  return { who, url: config.api.url }",
	"}",
	""
];
var authored = AUTHORED.join("\n");
function authoredWith(line, eol) { return AUTHORED.map(function (text, index) { return index === 4 ? line : text; }).join(eol || "\n"); }
var kept = written("an input added to a header written by hand: its other lines are kept byte for byte",
	drop(authored, palette(authored, "flow.inputs").items[0], "flow.inputs"),
	authoredWith('  inputs: { customer: { type: "string" }, input: { type: "string" } },'));
kept = written("a property set in a header written by hand", edit(kept, "input", "type", "integer"),
	authoredWith('  inputs: { customer: { type: "string" }, input: { type: "integer" } },'));
// a header without inputs takes them after its last entry, laid out as its lines are
var noInputs = AUTHORED.filter(function (text, index) { return index !== 4; });
written("first input of a header on several lines", drop(noInputs.join("\n"), addInput, "flow.inputs"),
	noInputs.slice(0, 5).concat(['  inputs: { input: { type: "string" } },']).concat(noInputs.slice(5)).join("\n"));
written("first input of a header on several lines without a last comma",
	drop(noInputs.join("\n").replace("retries: 2 },", "retries: 2 }"), addInput, "flow.inputs"),
	noInputs.slice(0, 4).concat(['  config: { api: { url: "http://orders.example" },   retries: 2 },', '  inputs: { input: { type: "string" } }'])
		.concat(noInputs.slice(5)).join("\n"));
written("first input of an empty header", drop("const _flow = {}\n" + BODY, addInput, "flow.inputs"),
	'const _flow = { inputs: { input: { type: "string" } } }\n' + BODY);
// an entry written with a quoted key is found where it stands
written("inputs under a quoted key", edit('const _flow = { "sourceVersion": 3, "inputs": { "a": { "type": "string" } }, \'accessibility\': \'public\' }\n' + BODY, "a", "type", "number"),
	'const _flow = { "sourceVersion": 3, "inputs": { a: { type: "number" } }, \'accessibility\': \'public\' }\n' + BODY);
// Windows line endings are those of the file after the change, on one line or on several
var crlf = authored.replace(/\n/g, "\r\n");
var keptCrlf = written("an input added to a text with CRLF line endings",
	drop(crlf, palette(crlf, "flow.inputs").items[0], "flow.inputs"),
	authoredWith('  inputs: { customer: { type: "string" }, input: { type: "string" } },', "\r\n"));
keptCrlf = edit(keptCrlf, "input", "description", "A description long enough to send the inputs of this header past the width of a line");
check(keptCrlf.ok && keptCrlf.source.indexOf('  inputs: {\r\n    customer: { type: "string" },\r\n    input: {') > 0 && !/[^\r]\n/.test(keptCrlf.source),
	"inputs laid on several lines keep the CRLF line endings: " + JSON.stringify(keptCrlf.source).substring(0, 500));
written("the Flow never saved with CRLF line endings", drop(BORN.replace(/\n/g, "\r\n"), addInput, "flow.inputs"),
	('const _flow = { sourceVersion: 3, inputs: { input: { type: "string" } } }\n' + BODY).replace(/\n/g, "\r\n"));

// --- inputs written by hand: read in their order, their other keys shown below, the former forms as before ---
var byHand = 'const _flow = { sourceVersion: 3, inputs: { zone: { type: "string", enum: ["eu", "us"] }, address: { type: "object", properties: { city: { type: "string" } } }, age: { type: "unknown" } } }\n' + BODY;
same("the inputs are shown in the order of the header", JSON.stringify(inputsOf(tree(byHand))), '["zone: string","address: object","age: unknown"]');
check(nodeAt(byHand, "flow.inputs.address.properties.city.type").info.sourceWritable === true && nodeAt(byHand, "flow.inputs.zone.enum"),
	"the keys of an input its Properties do not show stay below it");
check(nodeAt(byHand, "flow.inputs.age").info.propertyDefinitions.type["enum"].indexOf("unknown") === 7, "a type written by hand stays offered for its input");
check(edit(byHand, "zone", "default", "eu").source.indexOf('zone: { type: "string", enum: ["eu", "us"], default: "eu" }') > 0, "the other keys of an input are kept");
refused("a default value outside the values of the input", edit(byHand, "zone", "default", "asia"), "FLOW_INPUT_DEFAULT_INVALID",
	'_flow.inputs.zone.default takes one of "eu", "us", not "asia".');
var former = tree('const _flow = { sourceVersion: 2, input: { name: { type: "string" } } }\nfunction Former() {}\n').children
	.filter(function (child) { return child.name === "inputs"; });
check(former.length === 1 && former[0].path === "flow.input" && former[0].children[0].kind === "object", "inputs written the former way are shown as before");

// --- what the Execution tab lists: the native variables synchronized from the header just written ---
var sync = api("syncInputs", { flowName: "Flow", flowSource: kept, metadataOnly: true });
same("the inputs declared from the tree are those synchronized to the variables of the Flow", JSON.stringify(sync.inputDefinitions),
	'{"customer":{"type":"string"},"input":{"type":"integer"}}');

// --- the other mutations of a Flow are written as before, and a named entry of its configuration no longer replaces it ---
var configured = 'const _flow = { sourceVersion: 3, inputs: { a: { type: "string" } }, config: { api: { url: "http://x" } } }\n\nfunction Flow({ input, config, result }) {\n  return\n}\n';
var group = palette(configured, "flow.config").items[0];
var grouped = drop(configured, group, "flow.config");
check(grouped.ok && grouped.source.indexOf('config: { api: { url: "http://x" }, group: {} }') > 0 && grouped.source.indexOf("function Flow(") > 0,
	"a configuration group added from the palette of a Flow is written in its configuration: " + JSON.stringify(grouped.source || grouped.error));
same("the new group is the selection", grouped.selectionMutationPath, "flow.config.group");
var replaced = mutate(configured, { op: "replace", path: "flow.inputs.a.default", value: "" });
check(replaced.ok && replaced.source.indexOf('a: { type: "string", default: "" }') > 0, "a replace keeps the value given, an empty text included");

// --- the mutation of an input property takes the path of an input property, and no other ---
[["flow.inputs.name", "zz"], ["flow.config.name", "settings"], ["flow.inputs.a.default.x", 1], ["flow.inputs", {}]].forEach(function (wrong) {
	refused("an input property set at " + wrong[0], mutate(configured, { op: "setInputProperty", path: wrong[0], value: wrong[1] }),
		"INVALID_MUTATION_TARGET", "A property of an input is set at flow.inputs.<input>.<property>: " + wrong[0] + " is not the property of an input.");
});

// --- the comments of a header stay where their author wrote them ---
var COMMENTED = ["const _flow = {", "  sourceVersion: 3,", "  accessibility: 'private', // not called from outside", "}", ""];
function commentedWith(lines, eol) { return lines.join(eol || "\n") + BODY.replace(/\n/g, eol || "\n"); }
var AFTER_COMMENT = COMMENTED.slice(0, 3).concat(['  inputs: { input: { type: "string" } },']).concat(COMMENTED.slice(3));
written("first input after a last entry whose line ends with a comment: the comment stays with its entry",
	drop(commentedWith(COMMENTED), addInput, "flow.inputs"), commentedWith(AFTER_COMMENT));
written("the same with CRLF line endings", drop(commentedWith(COMMENTED, "\r\n"), addInput, "flow.inputs"), commentedWith(AFTER_COMMENT, "\r\n"));
written("the same without a last comma: the comma comes before the comment",
	drop(commentedWith(COMMENTED).replace("'private', //", "'private' //"), addInput, "flow.inputs"),
	commentedWith(AFTER_COMMENT).replace('"string" } },', '"string" } }'));
written("the same on one line", drop("const _flow = { sourceVersion: 3, accessibility: 'private' /* internal */ }\n" + BODY, addInput, "flow.inputs"),
	"const _flow = { sourceVersion: 3, accessibility: 'private' /* internal */, inputs: { input: { type: \"string\" } } }\n" + BODY);
written("first input of a header that holds a comment only", drop("const _flow = { /* nothing yet */ }\n" + BODY, addInput, "flow.inputs"),
	'const _flow = { /* nothing yet */ inputs: { input: { type: "string" } } }\n' + BODY);
written("first input of a header that holds a comment line only", drop("const _flow = {\n  // nothing yet\n}\n" + BODY, addInput, "flow.inputs"),
	'const _flow = {\n  // nothing yet\n  inputs: { input: { type: "string" } }\n}\n' + BODY);

// --- a Flow whose text has no _flow header: no Inputs node to fill and no input to add, its text is never written again ---
var HEADLESS = "function Flow({ input, config, result }) {\n  const   who = input.a\n  return { who }\n}\n";
check(tree(HEADLESS).children.length > 0 && nodeAt(HEADLESS, "flow.inputs") === null, "a Flow without header shows no Inputs node");
check(nodeAt("nodes:\n  - id: note\n    block: comment\n", "flow.inputs") === null, "a Flow written in YAML shows no Inputs node");
same("the palette has no Inputs node to offer an input on", palette(HEADLESS, "flow.inputs").error.code, "AUTHORING_FOCUS_NOT_FOUND");
refused("Add input sent for a Flow without header", drop(HEADLESS, addInput, "flow.inputs"), "INVALID_AUTHORING_ACTION_TARGET", "Unknown authoring target: flow.inputs.");

// --- a pasted entry is named as a renamed one: a dot in its name does not write it one level below ---
refused("an input pasted under a name with a dot", paste(configured, "flow.inputs", Object.assign({}, copied, { name: "a.b" })),
	"INVALID_MUTATION_NAME", "Use a name beginning with a letter or underscore, followed by letters, digits or underscores.");
refused("a configuration group pasted under a name with a dot",
	paste(configured, "flow.config", { sourcePath: "flow.config.api", name: "api.url", traits: ["config.group"], value: { url: "http://x" } }),
	"INVALID_MUTATION_NAME", "Use a name beginning with a letter or underscore, followed by letters, digits or underscores.");

// --- the default value of an integer is an integer: a decimal number is refused, not cut ---
var counted = header('{ limit: { type: "integer" } }');
refused("a decimal number as the default value of an integer", edit(counted, "limit", "default", "1.9"), "FLOW_INPUT_DEFAULT_INVALID",
	"The default value of input limit does not fit its type: Expected an integer, received the decimal number 1.9.");
written("an integer typed with a decimal point", edit(counted, "limit", "default", "42.0"), header('{ limit: { type: "integer", default: 42 } }'));

// --- the input of a property is one the header declares, by its own name: what every object answers to is not an input ---
["__proto__", "constructor", "toString", "unknown"].forEach(function (name) {
	refused("a property set on the input " + name, mutate(configured, { op: "setInputProperty", path: "flow.inputs." + name + ".description", value: "seen" }),
		"INVALID_MUTATION_TARGET", "This Flow declares no input at flow.inputs." + name + ".");
	refused("the input " + name + " renamed", mutate(configured, { op: "setInputProperty", path: "flow.inputs." + name + ".name", value: "other" }),
		"INVALID_MUTATION_TARGET", "This Flow declares no input at flow.inputs." + name + ".");
});
refused("a property of an input named __proto__", mutate(configured, { op: "setInputProperty", path: "flow.inputs.a.__proto__", value: { type: "integer" } }),
	"INVALID_MUTATION_TARGET", "A property of an input is set at flow.inputs.<input>.<property>: flow.inputs.a.__proto__ is not the property of an input.");
["__proto__", "constructor", "prototype"].forEach(function (name) {
	refused("an input pasted under the name " + name, paste(configured, "flow.inputs", Object.assign({}, copied, { name: name })),
		"INVALID_MUTATION_NAME", "Use a name beginning with a letter or underscore, followed by letters, digits or underscores.");
});
check(({}).description === undefined && ({}).type === undefined, "nothing was written beside the inputs of the Flow");
print("flow-inputs-authoring OK");
