const _meta = {
  "sourceVersion": 2,
  "version": 1,
  "icon": "mdi:web",
  "tags": [
    "http",
    "network",
    "get",
    "shortcut",
  ],
  "description": "Shortcut for http.request with method GET.",
  "summary": "GET {{url}}",
  "outputs": {
    "out": {
      "type": "object",
      "properties": {
        "status": {
          "type": "integer",
        },
        "contentType": {
          "type": "string",
        },
        "headers": {
          "type": "object",
        },
        "body": {
          "type": "unknown",
        },
        "text": {
          "type": "string",
        },
      },
    },
  },
  "properties": {
    "allowFileUrl": {"label": "Allow file URLs", "kind":"value","type":"boolean","default":false,"description":"Explicit local file URL access for an authorized author or internal caller."},
    "url": {
      "label": "URL",
      "kind": "template",
      "type": "string",
      "required": true,
      "default": "",
      "description": "HTTP URL template to call.",
    },
    "headers": {
      "label": "Headers",
      "category": "Expert",
      "kind": "template",
      "type": "object",
      "description": "Optional HTTP headers object.",
    },
    "query": {
      "label": "Query parameters",
      "kind": "template",
      "type": "object",
      "description": "Optional query parameters object.",
    },
    "username": {
      "label": "User name",
      "category": "Expert",
      "kind": "template",
      "type": "string",
      "description": "Optional user name sent with HTTP Basic authentication (preemptive).",
    },
    "password": {
      "label": "Password",
      "category": "Expert",
      "kind": "template",
      "type": "string",
      "description": "Password of the HTTP Basic authentication. Read it from config, never write it in the Flow.",
    },
  },
  "runtime": "rhino",
  "hooks": {
    "file": "get.hooks.js",
  },
}

(function () {
	return {
		// no state: every value of a call goes to http.request
		stateless: true,
		run: function (ctx, node) {
			var props = ctx.props(node);
			return ctx.callBlock("http.request", {
				method: "GET",
				allowFileUrl: props.allowFileUrl === true,
				url: ctx.template(props.url),
				query: ctx.template(props.query),
				headers: ctx.template(props.headers),
				username: props.username === undefined ? undefined : ctx.template(props.username),
				password: props.password === undefined ? undefined : ctx.template(props.password)
			}, {
				out: ctx.outputPath(node),
				id: node.id || "request"
			});
		},
		debug: {
			resolve: function (ctx, node) {
				var props = ctx.props(node),
					args = {
						allowFileUrl: props.allowFileUrl === true,
						method: "GET",
						url: ctx.template(props.url),
						query: ctx.template(props.query),
						headers: ctx.template(props.headers),
						username: props.username === undefined ? undefined : ctx.template(props.username),
						password: props.password === undefined ? undefined : ctx.template(props.password)
					};
				Object.defineProperty(args, "__options", {
					value: { out: ctx.outputPath(node), id: node.id || "request" }
				});
				return args;
			},
			run: function (ctx, node, args) {
				return ctx.callBlock("http.request", args, args.__options);
			}
		}
	};
}())
