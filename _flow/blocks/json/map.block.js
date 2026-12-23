const _meta = {
  sourceVersion: 2, version: 1, runtime: "rhino", icon: "mdi:book-alphabet",
  targets: ["backend", "frontend"], effects: ["state"],
  implementations: {backend: {runtime: "rhino"}, frontend: {runtime: "browser", file: "map.browser.js", capabilities: ["collections"]}},
  description: "Creates an empty map with string keys and a declared value type.",
  longDescription: "Describe the value stored under each key. Use json.put to insert or replace a key, which may come from a picker expression. The destination itself stays a static name.",
  summary: "create map {{path}}",
  tags: ["map", "dictionary", "create", "typed"],
  properties: {
    path: {label: "Destination", description: "Variable that receives the new typed map; an assignment (local.entries = json.map({ valueType })) sets it.", kind: "path", mode: "write", declares: "out", default: "local.entries", required: true},
    valueType: {label: "Value type", description: "JSON Schema describing each value; values inserted with json.put must satisfy it.", kind: "schema", type: "object", default: {type: "string"}, required: true}
  },
  outputs: {out: {type: "object", additionalProperties: {"x-flow-schema-from": "valueType"}, hidden: true}},
  hooks: {file: "map.hooks.js"}
};
(function () {
  return {run: function (ctx, node) {
    var props = ctx.props(node);
    return ctx.collections.declare(props.path, {type: "object", additionalProperties: props.valueType}, {});
  },
		debug: {
			resolve: function (ctx, node) {
				return ctx.props(node);
			},
			run: function (ctx, node, args) {
				return ctx.collections.declare(
					args.path,
					{ type: "object", additionalProperties: args.valueType },
					{}
				);
			}
		}
	};
}())
