const _meta = {
  sourceVersion: 2, version: 1, runtime: "rhino", icon: "mdi:format-list-bulleted",
  targets: ["backend", "frontend"], effects: ["state"],
  implementations: {backend: {runtime: "rhino"}, frontend: {runtime: "browser", file: "array.browser.js", capabilities: ["collections"]}},
  description: "Creates an empty array with a declared item type.",
  longDescription: "Choose a destination and describe one item's type. The array's shape is known even before any item is added. Use json.push to append values; incompatible values are rejected.",
  summary: "create array {{path}}",
  tags: ["array", "list", "create", "typed"],
  properties: {
    path: {label: "Destination", description: "Variable that receives the new typed array; an assignment (local.items = json.array({ itemType })) sets it.", kind: "path", mode: "write", declares: "out", default: "local.items", required: true},
    itemType: {label: "Item type", description: "JSON Schema describing each item; values appended with json.push must satisfy it. One type per field (string, number, integer, boolean, array, object, unknown); a field that may be null adds nullable: true ({ type: \"string\", nullable: true }, the nullable column of a row), never [\"string\", \"null\"].", kind: "schema", type: "object", default: {type: "string"}, required: true}
  },
  outputs: {out: {type: "array", items: {"x-flow-schema-from": "itemType"}, hidden: true}},
  hooks: {file: "array.hooks.js"}
};
(function () {
  return {run: function (ctx, node) {
    var props = ctx.props(node);
    return ctx.collections.declare(props.path, {type: "array", items: props.itemType}, []);
  },
		debug: {
			resolve: function (ctx, node) {
				return ctx.props(node);
			},
			run: function (ctx, node, args) {
				return ctx.collections.declare(args.path, { type: "array", items: args.itemType }, []);
			}
		}
	};
}())
