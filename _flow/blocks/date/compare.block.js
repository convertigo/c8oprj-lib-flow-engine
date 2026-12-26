const _meta = {
  "sourceVersion": 2,
  "version": 1,
  "longDescription": "date.compare({left:due,right:today}) -> -1 / 0 / 1, invalid -> null. Two offset timestamps compare absolute instants, including the repeated DST hour. Civil or mixed values compare wall-clock fields in timeZone.",
  "description": "Compare strict ISO values: -1 when left precedes right, 0 when equal, 1 when later; null for invalid values. Two offset timestamps compare instants, including a repeated DST hour. Civil/mixed values compare in timeZone.",
  "icon": "mdi:calendar-clock-outline",
  "private": false,
  "properties": {
    "left": {
      "kind": "value",
      "type": "string",
      "label": "Left",
      "description": "Strict ISO date or date-time; invalid calendar values are refused, never normalized.",
      "default": "",
    },
    "right": {
      "kind": "value",
      "type": "string",
      "label": "Right",
      "description": "Strict ISO date or date-time; invalid calendar values are refused, never normalized.",
      "default": "",
    },
    "timeZone": {
      "kind": "value",
      "type": "string",
      "label": "Time zone",
      "description": "IANA zone. Empty reads config.date.timeZone on the server, otherwise UTC; pass the same setting to a page.",
      "default": "",
      "suggestions": ["UTC", "Europe/Paris", "Europe/London", "America/New_York", "America/Los_Angeles", "Asia/Tokyo"],
    },
  },
  "outputs": {
    "out": {
      "type": "number",
      "nullable": true,
    },
  },
  "runtime": "rhino",
  "targets": [
    "backend",
    "frontend",
  ],
  "effects": [],
  "summary": "compare dates {{left}} and {{right}}",
  "tags": [
    "date",
    "time",
    "calendar",
    "portable",
  ],
  "implementations": {
    "backend": {
      "runtime": "rhino",
    },
    "frontend": {
      "runtime": "browser",
      "file": "compare.browser.js",
    },
  },
}

(function () { return { run: function(ctx,node) {
 var p=ctx.props(node),input={};
 Object.keys(p).forEach(function(k){ input[k]=ctx.template(p[k]); });
 return ctx.callBlock('date.calendar',{operation:"compare",input:input,defaults:{timeZone:ctx.read('config.date.timeZone'),locale:ctx.read('config.date.locale')}},{trace:false});
},
		debug: {
			resolve: function (ctx, node) {
				var p = ctx.props(node),
					input = {};
				Object.keys(p).forEach(function (k) {
					input[k] = ctx.template(p[k]);
				});
				return {
					input: input,
					defaults: { timeZone: ctx.read("config.date.timeZone"), locale: ctx.read("config.date.locale") }
				};
			},
			run: function (ctx, node, args) {
				return ctx.callBlock(
					"date.calendar",
					{ operation: "compare", input: args.input, defaults: args.defaults },
					{ trace: false }
				);
			}
		}
	}; })()
