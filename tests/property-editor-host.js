// Exercise the real host bridge with a minimal DOM adapter, not private source strings.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const source = fs.readFileSync(path.join(__dirname, "../_flow/resources/property-editor.js"), "utf8");
function host(tag) {
	const messages = [], listeners = {}, requests = [], domListeners = {};
	const app = { innerHTML: "", className: "" };
	const editor = {
		value: "", valid: true,
		setState(state) { this.state = state; this.value = state.value; },
		getAttribute(name) { return name === "data-key" ? "value" : null; },
		addEventListener(name, callback) { listeners[name] = callback; }
	};
	const document = {
		documentElement: { style: {}, setAttribute() {}, removeAttribute() {} },
		getElementById(id) { assert.equal(id, "app"); return app; },
		querySelector(selector) {
			if (selector === "[data-key]" || selector === tag + "[data-key]" || selector === "[data-picker-editor]") return editor;
			return null;
		},
		addEventListener(name, callback) { domListeners[name] = callback; }
	};
	const window = { flowEditor: {
		receive(message) { messages.push(JSON.parse(message)); },
		request(message) { requests.push(JSON.parse(message)); return '{"ok":true}'; }
	} };
	vm.runInNewContext(source, { window, document, customElements: { get(name) { return name === tag; } } });
	return { window, document, app, editor, messages, requests, listeners, domListeners };
}

for (const definition of [
	{ kind: "text" },
	{ kind: "customType", editorClass: "acme-value-editor" }
]) {
	const tag = definition.editorClass || "flow-text-editor";
	const h = host(tag);
	h.window.receiveFromJava({ mode: "property", embedded: true, virtualPath: "config.service.value",
		property: "value", propertyDefinition: definition, value: "Initial", theme: "dark" });
	assert.match(h.app.innerHTML, /wrap single embedded/);
	assert.ok(h.app.innerHTML.includes("<" + tag + " "), "the descriptor chooses the editor, even for a new type");
	assert.doesNotMatch(h.app.innerHTML, /data-apply|data-reset|<h1|Scope picker/,
		"embedded custom editors must not duplicate host actions or chrome");
	assert.equal(h.editor.state.value, "Initial");
	assert.equal(h.messages.length, 0, "opening an editor tells nothing");
	h.listeners["flow-value"]({ detail: { value: "Draft" } });
	assert.deepEqual(h.messages.at(-1), { type: "value", value: "Draft", valid: true, error: "" });
	h.listeners["flow-value"]({ detail: { value: "Invalid", valid: false, error: "Invalid value" } });
	assert.deepEqual(h.messages.at(-1), { type: "value", value: "Invalid", valid: false, error: "Invalid value" });
	h.window.flowSetContext({ tokens: [] });
	assert.equal(h.editor.state.value, "Invalid", "context refresh must preserve the uncommitted draft");
	h.editor.flowHost.request("context", {});
	assert.equal(h.requests.at(-1).payload.property, "value");
	assert.ok(h.messages.every(message => message.type === "value"), "editing must never implicitly save");
	h.window.receiveFromJava({ mode: "property", embedded: false, property: "value",
		propertyDefinition: definition, value: "Reloaded", summary: "Setting" });
	assert.match(h.app.innerHTML, /<h1>Setting<\/h1>/);
	assert.doesNotMatch(h.app.innerHTML, /wrap single embedded/);
	assert.equal(h.editor.state.value, "Reloaded");
	const picker = host(tag);
	picker.window.receiveFromJava({ mode: "picker", virtualPath: "config.service.value",
		definition: { props: { value: "Initial" } }, info: { propertyDefinitions: { value: definition } } });
	assert.ok(picker.app.innerHTML.includes("<" + tag + " "), "the Source Picker must use the same declared editor as the dialogue");
	assert.equal(picker.editor.state.value, "Initial");
	picker.listeners["flow-value"]({ detail: { value: "Picked draft" } });
	assert.equal(picker.messages.length, 0, "picker changes stay local until Apply");
	picker.domListeners.click({ target: { getAttribute(name) { return name === "data-apply-picked" ? "true" : null; } } });
	assert.deepEqual(picker.messages.at(-1), { type: "setProperty", property: "value", value: "Picked draft" });
}
// The same host consumes the frontend provider's context instead of asking the
// backend context service to interpret a frontend AST path.
for (const mode of ["property", "picker"]) {
	const h = host("flow-path-editor");
	const context = { destinationPolicy: { roots: ["local"], bases: ["local.items"] },
		scopes: { local: { paths: [{ path: "local.items", schema: { type: "array", items: { type: "integer" } } }] } } };
	const definition = { kind: "path", mode: "write", editorContext: context };
	h.window.receiveFromJava({ mode, embedded: true, virtualPath: "nodes[0]", property: "path", value: "local.items",
		propertyDefinition: definition, definition: { props: { path: "local.items" } }, info: { propertyDefinitions: { path: definition } } });
	assert.deepEqual(JSON.parse(JSON.stringify(h.editor.state.context)), context);
	assert.equal(h.requests.length, 0, "a supplied provider context needs no backend context request");
	h.listeners["flow-value"]({ detail: { value: "local.entries", valid: false, error: "Unavailable State" } });
	h.window.flowSetContext({ tokens: [] });
	assert.equal(h.editor.state.value, "local.entries", "refresh must preserve the pending draft");
	assert.deepEqual(JSON.parse(JSON.stringify(h.editor.state.context.destinationPolicy)), context.destinationPolicy);
}
// An engine attribute is read where its definition says: $$out lives in the node's out field.
{
	const h = host("flow-path-editor");
	const definition = { kind: "path", mode: "write", definitionPath: "out",
		editorContext: { destinationPolicy: { roots: ["page", "local"], freeRoots: ["local"] }, scopes: {} } };
	h.window.receiveFromJava({ mode: "picker", virtualPath: "nodes[0]",
		definition: { out: "local.probe", props: { requestable: ".LiveProbe" } }, info: { propertyDefinitions: { "$$out": definition } } });
	assert.equal(h.editor.state.value, "local.probe", "the Source Picker shows the current Output");
}
console.log("property-editor-host tests passed");
