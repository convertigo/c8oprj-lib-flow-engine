const _meta = {
  "sourceVersion": 2,
  "version": 1,
  "private": true,
  "icon": "mdi:play-circle-outline",
  "description": "Runs one dynamic authoring action through the same engine contract used by the Studio context menu.",
  "traits": [
    "flow.projectScoped",
  ],
  "properties": {
    "actionId": {
      "label": "Action id",
      "kind": "text",
      "type": "string",
      "suggestions": ["generate", "build", "openBuilt", "dev.start", "dev.stop", "dev.open", "dev.sync"],
      "description": "Action id or shortcut: generate, build, openBuilt, dev.ensure, dev.start, dev.stop, dev.open, dev.sync.",
    },
    "action": {
      "label": "Action",
      "kind": "literal",
      "type": "object",
      "description": "Optional complete context action object.",
    },
    "targetObject": {
      "label": "Target object",
      "kind": "literal",
      "type": "object",
      "description": "Focused virtual tree node. Defaults to the Svelte frontend builder.",
    },
    "builder": {
      "label": "Builder",
      "kind": "text",
      "type": "string",
      "default": "svelte",
      "description": "Frontend builder name.",
    },
    "wait": {
      "label": "Wait",
      "kind": "literal",
      "type": "boolean",
      "default": true,
      "description": "For dev.start, set false to generate the starter app and install its dependencies while authoring continues.",
    },
    "browserDebugPort": {
      "label": "Browser debug port",
      "kind": "literal",
      "type": "integer",
      "description": "Managed Studio viewer CDP port injected by the MCP transport.",
    },
  },
  "outputs": {
    "out": {
      "type": "object",
    },
  },
  "runtime": "rhino",
}

(function () {
	var SHORT_ACTIONS = {
		generate: "frontbuilder.svelte.generate",
		build: "frontbuilder.svelte.build",
		openBuilt: "frontbuilder.svelte.openBuilt",
		"open-built": "frontbuilder.svelte.openBuilt",
		dev: "frontbuilder.svelte.dev.start",
		"dev.ensure": "frontbuilder.svelte.dev.start",
		"dev-ensure": "frontbuilder.svelte.dev.start",
		"dev.start": "frontbuilder.svelte.dev.start",
		"dev-start": "frontbuilder.svelte.dev.start",
		"dev.stop": "frontbuilder.svelte.dev.stop",
		"dev-stop": "frontbuilder.svelte.dev.stop",
		"dev.open": "frontbuilder.svelte.dev.open",
		"dev-open": "frontbuilder.svelte.dev.open",
		"dev.sync": "frontbuilder.svelte.dev.sync",
		"dev-sync": "frontbuilder.svelte.dev.sync"
	};

	function argsFrom(props) {
		var args = {};
		Object.keys(props || {}).forEach(function (key) {
			if (key !== "out") {
				args[key] = props[key];
			}
		});
		return args;
	}

	function actionId(value) {
		value = String(value || "").trim();
		return SHORT_ACTIONS[value] || value;
	}

	function frontendTarget(args) {
		var builder = String(args.builder || "svelte");
		if (args.targetObject && typeof args.targetObject === "object") {
			return args.targetObject;
		}
		return {
			kind: "frontendBuilder",
			type: builder,
			path: "frontends." + builder,
			summary: builder + " builder"
		};
	}

	return {
		run: function (ctx, node) {
			var props = ctx.props(node);
			var args = argsFrom(props);
			args.targetObject = frontendTarget(args);
			args.action = args.action && typeof args.action === "object" ? args.action : {};
			args.action.id = actionId(args.action.id || args.actionId);
			if (!args.action.id) {
				throw new Error("authoring.action requires actionId or action.id.");
			}
			var response = ctx.contextActionSource(args);
			if (response && response.details && response.details.status === "failed") {
				var cause = response.details.error || {code: "FRONTEND_DEV_START_FAILED", message: "Inspect the dev setup log."};
				response = Object.assign({}, response, {ok: false, pending: false, error: cause,
					message: "Frontend action failed: " + String(cause.message || cause)});
			}
			ctx.write(ctx.outputPath(node) || "local.action", response);
			return response;
		},
		debug: {
			resolve: function (ctx, node) {
				var props = ctx.props(node);
				var args = argsFrom(props);
				args.targetObject = frontendTarget(args);
				args.action = args.action && typeof args.action === "object" ? args.action : {};
				args.action.id = actionId(args.action.id || args.actionId);
				if (!args.action.id) {
					throw new Error("authoring.action requires actionId or action.id.");
				}
				var capturedArguments = Object.assign({}, args);
				Object.defineProperty(capturedArguments, "__state", { value: { args: args } });
				return capturedArguments;
			},
			run: function (ctx, node, args) {
				var capturedState = args.__state;
				var args = capturedState.args;
				var response = ctx.contextActionSource(args);
				if (response && response.details && response.details.status === "failed") {
					var cause = response.details.error || {
						code: "FRONTEND_DEV_START_FAILED",
						message: "Inspect the dev setup log."
					};
					response = Object.assign({}, response, {
						ok: false,
						pending: false,
						error: cause,
						message: "Frontend action failed: " + String(cause.message || cause)
					});
				}
				ctx.write(ctx.outputPath(node) || "local.action", response);
				return response;
			}
		}
	};
}())
