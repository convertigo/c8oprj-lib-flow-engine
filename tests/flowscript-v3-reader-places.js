// The Java reader of FlowScript v3 gives, on demand, the places of what it reads in the text (__flowScriptAt of a
// node): the statement, the comment above it, its label, the names its author can read there with what they stand
// for, and by property the expression that gives it. The edit of one place of a source uses them
// (flowscript-v3-local-edit.js). Without the demand, a reading is what it was: no place in the definition.
// A comment above a statement is its comment with any line end: in a text with CRLF line ends it was read as a
// comment node of its own.
var Reader = Packages.com.convertigo.libflowengine.FlowScriptV3Reader;
var checks = 0;
function check(ok, message) { checks++; if (!ok) throw new Error(message); }
function brief(value) { return String(JSON.stringify(value)).substring(0, 2500); }

var lines = [
	"const _flow = { sourceVersion: 3, inputs: { minTotal: { type: \"number\", default: 0 } } }",
	"",
	"const { trim: clean } = flow.import(\"text\")",
	"",
	"function Orders({ input, config, result }) {",
	"  const orders = input.rows.filter(order => order.total >= input.minTotal);",
	"  let total = 0",
	"  // the sum",
	"  // of the amounts",
	"  for (const order of orders) {",
	"    total += order.amount",
	"  }",
	"  big: if (total > 1000) {",
	"    throw { code: \"TOO_BIG\", message: `total ${total}` }",
	"  }",
	"  const who = clean({ $$comment: \"trimmed\", text: input.name })",
	"  return { orders, count: orders.length, total }",
	"}",
	""
];
["\n", "\r\n"].forEach(function (eol) {
	var source = lines.join(eol), label = eol === "\n" ? "LF" : "CRLF";
	function text(range) { return source.substring(range[0], range[1]); }
	var plain = JSON.parse(String(Reader.read(source, null))), placed = JSON.parse(String(Reader.read(source, null, true)));
	check(!plain.diagnostics.length && !placed.diagnostics.length, label + ": the source is read: " + brief(plain.diagnostics) + brief(placed.diagnostics));
	check(JSON.stringify(plain).indexOf("__flowScriptAt") < 0 && JSON.stringify(plain).indexOf("__flowScriptImports") < 0, label + ": a reading gives no place");
	var nodes = placed.definition.nodes;
	function at(node) { return node.__flowScriptAt; }
	// the same definition with and without the places
	var placeKeys = ["__flowScriptAt", "__flowScriptImports", "__flowScriptOtherBindings", "__flowScriptLabelledDeclaration"];
	var bare = JSON.parse(JSON.stringify(placed.definition, function (key, value) { return placeKeys.indexOf(key) >= 0 ? undefined : value; }));
	check(JSON.stringify(bare) === JSON.stringify(plain.definition), label + ": the places change nothing else of the definition");
	check(nodes.map(function (node) { return node.block; }).join() === "list.filter,set,forEach,if,text.trim,set,set,set,return", label + ": the nodes: " + brief(nodes));
	check(JSON.stringify(placed.definition.__flowScriptImports) === '{"clean":"text.trim"}', label + ": the imports and their names: " + brief(placed.definition.__flowScriptImports));
	check(JSON.stringify(placed.definition.__flowScriptOtherBindings) === '["Orders","big"]', label + ": the function and label names are available to the editor");

	// a statement ends where its text ends: its semicolon is in it, the line end that follows is not
	check(text(at(nodes[0]).span) === "const orders = input.rows.filter(order => order.total >= input.minTotal);" && text(at(nodes[0]).props.$$out.at) === "orders" && at(nodes[0]).props.$$out.declares === true,
		label + ": the statement of a filter, with the declaration it fills: " + brief(at(nodes[0])));
	check(text(at(nodes[1]).span) === "let total = 0", label + ": a statement without semicolon: " + JSON.stringify(text(at(nodes[1]).span)));
	check(text(at(nodes[2].nodes[0]).span) === "total += order.amount" && at(nodes[2].nodes[0]).loop === true, label + ": a statement in a loop: " + brief(at(nodes[2].nodes[0])));
	check(text(at(nodes[3].then[0]).span) === "throw { code: \"TOO_BIG\", message: `total ${total}` }", label + ": a throw: " + JSON.stringify(text(at(nodes[3].then[0]).span)));
	check(text(at(nodes[3]).span).indexOf("big: if (total > 1000) {") === 0 && text(at(nodes[3]).label) === "big" && nodes[3].id === "big", label + ": a label: " + brief(at(nodes[3])));
	check(/^return \{[^\n]*\}$/.test(text(at(nodes[8]).span)) && [5, 6, 7].every(function (index) { return JSON.stringify(at(nodes[index]).span) === JSON.stringify(at(nodes[8]).span); }),
		label + ": the fields of a returned object share its statement");

	// the comment above a statement is its comment, with its place
	check(nodes[2].comment === "the sum\nof the amounts" && text(at(nodes[2]).comment) === "// the sum" + eol + "  // of the amounts", label + ": the comment of a statement: " + brief(nodes[2].comment) + brief(at(nodes[2])));

	// by property, the expression that gives it, and the names it is written with
	var where = at(nodes[0]).props.where, added = at(nodes[2].nodes[0]).props.value;
	check(text(where.at) === "order.total >= input.minTotal" && where.names.order === "current" && text(at(nodes[0]).props.items.at) === "input.rows", label + ": the test of a filter, with the name of its item: " + brief(at(nodes[0]).props));
	check(text(added.at) === "order.amount" && JSON.stringify(added.wrap) === '["${local.total + (",")}"]' && at(nodes[2].nodes[0]).names.total === "local.total"
		&& at(nodes[2].nodes[0]).names.order === "current", label + ": the operand of a +=, and what is around it in the stored value: " + brief(at(nodes[2].nodes[0])));
	check(text(at(nodes[2]).props.items.at) === "orders" && text(at(nodes[3]).props.condition.at) === "total > 1000" && text(at(nodes[3].then[0]).props.message.at) === "`total ${total}`",
		label + ": the list of a loop, a condition, a property of a throw");
	check(text(at(nodes[4]).props.text.at) === "input.name" && text(at(nodes[4]).props.$$comment.at) === '"trimmed"' && at(nodes[4]).props.$$comment.literal === true
		&& text(at(nodes[4]).props.$$out.at) === "who" && at(nodes[4]).props.$$out.declares === true, label + ": the properties, an attribute and the declared output of a call: " + brief(at(nodes[4]).props));
	check(text(at(nodes[1]).props.path.at) === "total" && at(nodes[1]).props.path.declares === true && text(at(nodes[1]).props.value.at) === "0", label + ": a declaration and its value: " + brief(at(nodes[1]).props));
	check(text(at(nodes[5]).props.path.at) === "orders" && at(nodes[5]).props.path.key === "alone" && text(at(nodes[6]).props.path.at) === "count" && at(nodes[6]).props.path.key === "named"
		&& text(at(nodes[6]).props.value.at) === "orders.length" && at(nodes[7]).props.value.key === "total", label + ": the fields of a returned object, named or alone: " + brief([at(nodes[5]).props, at(nodes[6]).props, at(nodes[7]).props]));
	// the names of the statement: what is declared above it, not what it declares
	check(at(nodes[1]).names.orders === "local.orders" && at(nodes[1]).names.total === undefined && at(nodes[8]).names.who === "local.who" && at(nodes[8]).names.clean === undefined,
		label + ": the names in scope of a statement: " + brief(at(nodes[1]).names) + brief(at(nodes[8]).names));
});
print("flowscript-v3-reader-places: " + checks + " checks passed");
