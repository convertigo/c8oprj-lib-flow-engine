const _meta = {
  "sourceVersion": 2,
  "version": 1,
  "runtime": "rhino",
  "targets": [
    "backend",
    "frontend"
  ],
  "effects": [],
  "icon": "mdi:calendar-clock-outline",
  "longDescription": "date.format({value:'2026-03-15',pattern:'dd/MM/yyyy',locale:'fr-FR'}) -> '15/03/2026'; pattern:'long' -> 'dimanche 15 mars 2026'. Patterns support yyyy, M/MM/MMM/MMMM, d/dd, EEE/EEEE, H/HH, m/mm, s/ss, punctuation and single-quoted literals. Invalid text/pattern returns fallback. For exact portable text set pattern, locale and the same timeZone; without one, a page formats in the zone of the browser. Without pattern, existing browser Intl locale/options behavior is unchanged.",
  "description": "Formats ISO dates/date-times on both runtimes. pattern=dd/MM/yyyy or long gives deterministic text; the existing browser locale/options mode is unchanged.",
  "summary": "format {{value}}",
  "tags": [
    "date",
    "time",
    "calendar",
    "portable"
  ],
  "implementations": {
    "backend": {
      "runtime": "rhino"
    },
    "frontend": {
      "runtime": "browser",
      "file": "format.browser.js"
    }
  },
  "properties": {
    "value": {
      "label": "Value",
      "kind": "value",
      "type": "unknown",
      "description": "Date, ISO text or Unix timestamp to format."
    },
    "locale": {
      "label": "Locale",
      "category": "Expert",
      "kind": "value",
      "type": "string",
      "default": "",
      "description": "BCP 47 language. Pattern mode uses config.date.locale on the server or fr-FR; empty keeps the browser locale in legacy options mode.",
      "suggestions": ["en", "fr", "fr-FR", "en-GB", "en-US", "de-DE", "es-ES", "it-IT"]
    },
    "options": {
      "label": "Options",
      "category": "Expert",
      "kind": "value",
      "type": "object",
      "default": {},
      "description": "Legacy browser Intl options, including clock selectors. Use pattern for deterministic server/browser formatting."
    },
    "fallback": {
      "label": "Fallback",
      "category": "Expert",
      "kind": "value",
      "type": "string",
      "default": "",
      "description": "Text returned when the value is not a valid date."
    },
    "pattern": {
      "kind": "value",
      "type": "string",
      "label": "Pattern",
      "default": "",
      "description": "Portable pattern: yyyy MM dd HH mm ss, MMM/MMMM, EEE/EEEE and single-letter forms; quoted literals; long = EEEE d MMMM yyyy. Empty preserves browser Intl options.",
      "suggestions": ["dd/MM/yyyy", "yyyy-MM-dd", "d MMMM yyyy", "long", "dd/MM/yyyy HH:mm", "HH:mm"]
    },
    "timeZone": {
      "kind": "value",
      "type": "string",
      "label": "Time zone",
      "description": "IANA zone. Empty reads config.date.timeZone on the server, otherwise UTC; in a page, the zone of the browser.",
      "default": "",
      "suggestions": ["UTC", "Europe/Paris", "Europe/London", "America/New_York", "America/Los_Angeles", "Asia/Tokyo"]
    }
  },
  "outputs": {
    "out": {
      "type": "string"
    }
  }
};

(function () { return { run: function(ctx,node) {
 var p=ctx.props(node),input={};
 Object.keys(p).forEach(function(k){ input[k]=ctx.template(p[k]); });
 return ctx.callBlock('date.calendar',{operation:"format",input:input,defaults:{timeZone:ctx.read('config.date.timeZone'),locale:ctx.read('config.date.locale')}},{trace:false});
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
					{ operation: "format", input: args.input, defaults: args.defaults },
					{ trace: false }
				);
			}
		}
	}; })()
