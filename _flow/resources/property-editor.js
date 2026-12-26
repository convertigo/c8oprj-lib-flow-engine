(function () {
  var state = null,
    focusKey = null,
    draft = "",
    editorMode = "custom",
    pickerValue = "",
    pickerTarget = "",
    pickerOriginal = "",
    pickerLastTarget = "",
	pickerValid = true,
    updatingEditor = false;
  function applyTheme(value) {
    var theme = value === "light" || value === "dark" ? value : "";
    if (theme) {
      document.documentElement.setAttribute("data-flow-theme", theme);
    } else {
      document.documentElement.removeAttribute("data-flow-theme");
    }
    document.documentElement.style.colorScheme = theme || "light dark";
  }
  function esc(v) {
    return String(v == null ? "" : v).replace(/[&<>\"']/g, function (c) {
      return {
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '\"': "&quot;",
        "'": "&#39;",
      }[c];
    });
  }
  function send(m) {
    if (window.flowEditor && window.flowEditor.receive) {
      window.flowEditor.receive(JSON.stringify(m));
    }
  }
  function hostRequest(name, payload) {
    var requestPayload = enrichRequestPayload(name, payload);
    if (window.flowEditor && window.flowEditor.request) {
      try {
        return JSON.parse(
          window.flowEditor.request(
            JSON.stringify({
              type: "request",
              name: name,
              payload: requestPayload,
            }),
          ) || "{}",
        );
      } catch (e) {
        return { ok: false, error: String(e) };
      }
    }
    return { ok: false, error: "Flow editor bridge is unavailable." };
  }
  // A host bridge may answer later (flowEditor.requestAsync): an embedded editor
  // asks its server without blocking. Other hosts answer at once.
  function hostRequestAsync(name, payload, callback) {
    var bridge = window.flowEditor;
    if (!bridge || typeof bridge.requestAsync !== "function") {
      callback(hostRequest(name, payload));
      return;
    }
    var answered = false;
    function answer(text) {
      if (answered) return;
      answered = true;
      var response;
      try {
        response = typeof text === "string" ? JSON.parse(text || "{}") : text || {};
      } catch (e) {
        response = { ok: false, error: String(e) };
      }
      callback(response);
    }
    try {
      bridge.requestAsync(
        JSON.stringify({
          type: "request",
          name: name,
          payload: enrichRequestPayload(name, payload),
        }),
        answer,
      );
    } catch (e) {
      answer({ ok: false, error: String(e) });
    }
  }
  function enrichRequestPayload(name, payload) {
    var out = {};
    keys(payload).forEach(function (key) {
      out[key] = payload[key];
    });
    if (name === "context" && state) {
      var property = activeRequestProperty();
      if ((out.property === undefined || out.property === "") && property) {
        out.property = property;
      }
      if (
        out.node === undefined &&
        out.path === undefined &&
        out.nodePath === undefined
      ) {
        var nodePath = flowNodePath(state.virtualPath);
        if (nodePath) {
          out.path = nodePath;
        }
      }
    }
    return out;
  }
  function flowNodePath(value) {
    value = String(value || "");
    return /^nodes(?:\[|\.)/.test(value) ? value : "";
  }
  function activeRequestProperty() {
    if (state && state.property) {
      return state.property;
    }
    if (state && state.mode === "picker" && pickerTarget) {
      return pickerTarget;
    }
    return "";
  }
  function keys(o) {
    return Object.keys(o || {});
  }
  function objectValue(value) {
    if (!value) return {};
    if (typeof value === "string") {
      try {
        return JSON.parse(value);
      } catch (e) {
        return {};
      }
    }
    return typeof value === "object" ? value : {};
  }
  function stateDefinition() {
    return objectValue(state && state.definition);
  }
  // Every Flow node declares its editable properties; its other fields are structure.
  function propOrder(info, defs) {
    var out = [];
    (info.propertyOrder || []).forEach(function (k) {
      if (defs[k] && !defs[k].hidden && out.indexOf(k) < 0) out.push(k);
    });
    keys(defs)
      .sort()
      .forEach(function (k) {
        if (!defs[k].hidden && out.indexOf(k) < 0) out.push(k);
      });
    return out;
  }
  // A property is read where its definition says (definitionPath: "out" for $$out),
  // then as a node field or a business prop.
  function propValue(node, key, def) {
    var v;
    var path = def && typeof def.definitionPath === "string" ? def.definitionPath.split(".") : null;
    if (path) {
      v = node;
      path.forEach(function (part) { v = v != null && typeof v === "object" ? v[part] : undefined; });
    }
    if (v === undefined) v = node[key];
    if (v === undefined && node && node.props)
      v = node.props[key];
    if (v === undefined && key.indexOf("$$") === 0) v = node[key.substring(2)];
    if (v === undefined) return "";
    return typeof v === "object" ? JSON.stringify(v, null, 2) : String(v);
  }
  function templateLike(kind) {
    return kind === "template" || kind === "value";
  }
  // A value made of one ${expression} (or a former {{ expression }}) is shown in the expression field.
  function simpleParts(v) {
    var exact = window.FlowTemplateSyntax ? window.FlowTemplateSyntax.exactExpression(String(v || "")) : null;
    return { expression: exact || "" };
  }
  function simpleCandidate(v) {
    return String(v || "").trim() === "" || simpleParts(v).expression !== "";
  }
  function simpleValue() {
    var input = document.querySelector('[data-simple="expression"]');
    var expr = input ? input.value.trim() : "";
    return expr ? "${" + expr + "}" : "";
  }
  // What the person writes goes to the host; opening an editor sends nothing.
  function setDraft(v, valid, error) {
    draft = v == null ? "" : String(v);
    var current = state && state.value != null ? (typeof state.value === "string" ? state.value : JSON.stringify(state.value)) : "";
    // An unset value that stays unset is not a write to decode.
    var conversionError = draft === "" && current === "" ? "" : propertyValueError(draft, state && state.propertyDefinition);
    if (conversionError) { valid = false; error = conversionError; }
    send({ type: "value", value: sameContent(draft, current) ? current : draft, valid: valid !== false, error: error || "" });
  }
  // The value of the property written with other spaces or line breaks is no change.
  function sameContent(text, current) {
    var definition = state && state.propertyDefinition;
    if (!window.FlowPropertyValueCodec || !definition) return false;
    try { return JSON.stringify(decodedValue(text, definition)) === JSON.stringify(decodedValue(current, definition)); }
    catch (error) { return false; }
  }
  function decodedValue(value, definition) {
    var type = (window.FlowPropertyValueTypes || {})[definition.kind || definition.type] || {};
    return window.FlowPropertyValueCodec.decode(value, definition, type);
  }
  function propertyValueError(value, definition) {
    if (!window.FlowPropertyValueCodec || !definition) return "";
    try { decodedValue(value, definition); return ""; }
    catch (error) {
      // the engine reads an object as its author writes it: { id: input.id }
      if (definition.type === "object" && editsFields(definition.kind, definition) && window.FlowObjectFields.read(value)) return "";
      return error.message || String(error);
    }
  }
  function syncSimple() {
    var el = document.querySelector("[data-key]");
    if (el) {
      el.value = simpleValue();
      setDraft(el.value);
    }
  }
  function setEditorMode(mode) {
    editorMode = mode === "simple" ? "simple" : "custom";
    var simple = document.querySelector("[data-simple-box]");
    var custom = document.querySelector("[data-key]");
    if (simple) simple.classList.toggle("hidden", editorMode !== "simple");
    if (custom) custom.classList.toggle("hidden", editorMode === "simple");
    document.querySelectorAll("[data-editor-mode]").forEach(function (b) {
      b.classList.toggle(
        "active",
        b.getAttribute("data-editor-mode") === editorMode,
      );
    });
    if (editorMode === "simple") syncSimple();
    else if (custom) setDraft(custom.value);
  }
  function currentPropertyKind() {
    var def = (state && state.propertyDefinition) || {};
    return def.kind || def.editor || def.type || "text";
  }
  function typeEditorTag(kind) {
    return (
      "flow-" +
      String(kind || "text")
        .toLowerCase()
        .replace(/[^a-z0-9_-]+/g, "-") +
      "-editor"
    );
  }
  function wholeEditorTag(kind, definition) {
    var declared = definition && definition.editorClass;
    return declared || typeEditorTag(kind);
  }
  function editorTag(kind, definition) {
    return editsFields(kind, definition) ? "flow-fields-editor" : wholeEditorTag(kind, definition);
  }
  // An object is edited field by field while its text gives its fields; one still to write, when its fields are known
  // or when nothing else than an object is expected.
  function editsFields(kind, definition) {
    if (!state || state.mode !== "property" || !definition || definition.type !== "object") return false;
    if (!/^(expression|template|value)$/.test(kind) || !window.FlowObjectFields || !customElements.get("flow-fields-editor")) return false;
    var text = state.value == null ? "" : typeof state.value === "string" ? state.value : JSON.stringify(state.value);
    if (!text.trim()) return kind === "template" || keys(definition.properties).length > 0;
    return window.FlowObjectFields.read(text) !== null;
  }
  function hasTypeEditor(kind, definition) {
    return !!customElements.get(editorTag(kind, definition));
  }
  function itemKind(def) {
    var item = (def && def.items) || {};
    return item.kind || item.editor || item.type || "";
  }
  function propertyTypeLabel(def) {
    def = def || {};
    var kind = def.kind || def.editor || def.type || "text";
    if (kind === "array") {
      var item = itemKind(def);
      return item ? "array<" + item + ">" : "array";
    }
    var type = def.type || "";
    return kind + (type && type !== kind ? ":" + type : "");
  }
  function baseValueType(def) {
    var type = String(
      (def && (def.type || def.kind)) || "unknown",
    ).toLowerCase();
    if (type.indexOf("array") === 0) return "array";
    return type;
  }
  function pickedText(path) {
    if (state && state.mode === "picker") {
      var info = state.info || {};
      var props = pickerProps(
        info,
        info.propertyDefinitions || {},
        stateDefinition(),
      );
      var target = pickerProperty(props);
      var kind = pickerKind(target);
      // A destination, or a frontend property (no backend template syntax), takes the
      // path itself; backend properties other than paths and expressions embed it as ${}.
      var raw = kind === "path" || kind === "expression" || (target && target.def && target.def.mode === "write")
        || String(state.virtualKind || "").indexOf("frontend") === 0;
      return raw ? path : "${" + path + "}";
    }
    return path;
  }
  function pickerProps(info, defs, node) {
    return propOrder(info, defs)
      .filter(function (k) {
        var d = defs[k] || {};
        return !d.readOnly && ["id", "block", "comment"].indexOf(k) < 0;
      })
      .map(function (k) {
        return { key: k, def: defs[k] || {}, value: propValue(node, k, defs[k]) };
      });
  }
  function pickerKind(prop) {
    var d = (prop && prop.def) || {};
    return d.kind || d.editor || d.type || "text";
  }
  function pickerType(prop) {
    return propertyTypeLabel((prop && prop.def) || {});
  }
  function pickerLabel(prop) {
    return (prop.def && prop.def.label) || prop.key;
  }
  function pickerDescription(prop) {
    var def = (prop && prop.def) || {};
    return def.description || def.shortDescription || def.longDescription || "";
  }
  function pickerDefaultProperty(props) {
    var preferred = [
      "value",
      "template",
      "expression",
      "expr",
      "from",
      "items",
      "condition",
      "body",
      "request",
      "requestable",
      "path",
      "out",
    ];
    for (var i = 0; i < preferred.length; i++) {
      for (var j = 0; j < props.length; j++) {
        if (props[j].key === preferred[i]) return props[j].key;
      }
    }
    return props.length ? props[0].key : "";
  }
  function pickerProperty(props) {
    for (var i = 0; i < props.length; i++) {
      if (props[i].key === pickerTarget) return props[i];
    }
    return null;
  }
  function targetType(prop) {
    return baseValueType((prop && prop.def) || {});
  }
  function isScalarType(type) {
    return (
      type === "string" ||
      type === "number" ||
      type === "integer" ||
      type === "boolean"
    );
  }
  function entryType(entry) {
    return typeof entry === "string"
      ? "unknown"
      : String(entry.type || "unknown").toLowerCase();
  }
  function acceptsPath(prop, entry) {
	if (prop && prop.def && prop.def.mode === "write") {
		var path = typeof entry === "string" ? entry : entry.path;
		return !!window.FlowDestinationContract && window.FlowDestinationContract.validate(path,
			state && state.context && state.context.destinationPolicy || window.FlowDestinationContract.policy()).valid;
	}
    if (!prop || pickerKind(prop) === "path") return true;
    var wanted = targetType(prop);
    if (!wanted || wanted === "unknown") return true;
    var actual = entryType(entry);
    if (isScalarType(wanted) && (actual === "object" || actual === "array"))
      return false;
    if (wanted === "array" && actual === "object") return false;
    if (wanted === "object" && actual === "array") return false;
    return true;
  }
  function selectPickerTarget(key) {
    pickerTarget = key || "";
    pickerLastTarget = "";
    render();
  }
  function updatePickerValue(value, refreshEditor) {
    pickerValue = value == null ? "" : String(value);
    var input = document.querySelector("[data-picker-value]");
    if (input && input.value !== pickerValue) input.value = pickerValue;
    if (refreshEditor === false) return;
    var editor = document.querySelector("[data-picker-editor]");
    if (editor && editor.setState && editor.value !== pickerValue) {
      updatingEditor = true;
      editor.setState(
        typeEditorState(pickerEditorState(
          pickerProperty(
            pickerProps(
              (state && state.info) || {},
              (state && state.info && state.info.propertyDefinitions) || {},
              stateDefinition(),
            ),
          ),
        )),
      );
      updatingEditor = false;
	  updatePickerValidation(editor.valid);
    }
  }
	function updatePickerValidation(valid) {
		var definition = state && state.info && state.info.propertyDefinitions && state.info.propertyDefinitions[pickerTarget];
		var error = propertyValueError(pickerValue, definition);
		pickerValid = valid !== false && !error;
		var apply = document.querySelector("[data-apply-picked]");
		if (apply) apply.disabled = !pickerValid;
		var feedback = document.querySelector("[data-value-error]");
		if (!feedback && apply) {
			feedback = document.createElement("div");
			feedback.setAttribute("data-value-error", "");
			feedback.setAttribute("role", "alert");
			apply.parentNode.appendChild(feedback);
		}
		if (feedback) feedback.textContent = error;
	}
  function resetPickerValue() {
    updatePickerValue(pickerOriginal);
  }
  function pickerEditorState(prop) {
    var next = {};
    keys(state || {}).forEach(function (k) {
      next[k] = state[k];
    });
    next.mode = "property";
    next.property = prop.key;
    next.propertyDefinition = prop.def || {};
    next.value = pickerValue;
    return next;
  }
  function typeEditorState(source) {
    var next = {};
    keys(source || {}).forEach(function (key) {
      next[key] = source[key];
    });
    var suppliedContext = next.propertyDefinition && next.propertyDefinition.editorContext;
    var nodePath = suppliedContext ? "" : flowNodePath(next.virtualPath);
    if (suppliedContext) next.context = suppliedContext;
    if (nodePath && next.property) {
      var response = hostRequest("context", {
        path: nodePath,
        property: next.property,
      });
      if (response && response.ok && response.context) {
        next.context = response.context;
      }
    }
    next.context = readFirst(itemCurrentContext(next.context, next));
    if (next.propertyDefinition) next.fieldsOf = wholeEditorTag(currentPropertyKind(), next.propertyDefinition);
    return next;
  }
  // What a step reads most comes first: the item of a loop, the variables, the inputs. A host does not keep the order.
  function readFirst(context) {
    if (!context || !context.scopes) return context;
    var first = ["current", "local", "input"].filter(function (scope) {
      return context.scopes[scope];
    });
    var scopes = {};
    first.concat(keys(context.scopes)).forEach(function (scope) {
      scopes[scope] = context.scopes[scope];
    });
    return Object.assign({}, context, { scopes: scopes });
  }
  function contextScopePaths(context, scope) {
    var bucket = context && context.scopes && context.scopes[scope];
    if (!bucket) return [];
    return Array.isArray(bucket) ? bucket : bucket.paths || [];
  }
  function entryPath(entry) {
    return typeof entry === "string" ? entry : entry && entry.path;
  }
  function entryWithPath(entry, path) {
    if (typeof entry === "string") return path;
    var out = {};
    keys(entry || {}).forEach(function (key) {
      out[key] = entry[key];
    });
    out.path = path;
    return out;
  }
  function pathExists(entries, path) {
    return entries.some(function (entry) {
      return entryPath(entry) === path;
    });
  }
  function itemCurrentContext(context, editorState) {
    var def = (editorState && editorState.propertyDefinition) || {};
    if (String(def.current || "") !== "item") return context;
    var node = objectValue(editorState && editorState.definition);
    var sourceKey = String(def.sourceProperty || def.relativeTo || "items");
    var sourcePath = node[sourceKey];
    if ((sourcePath === undefined || sourcePath === null || sourcePath === "") && sourceKey === "items") {
      sourcePath = node["in"];
    }
    sourcePath = typeof sourcePath === "string" ? sourcePath : "";
    if (!sourcePath || !context || !context.scopes) return context;
    var itemPrefix = sourcePath + "[0]";
    var currentPaths = [];
    keys(context.scopes).forEach(function (scope) {
      contextScopePaths(context, scope).forEach(function (entry) {
        var path = entryPath(entry);
        if (path === itemPrefix) {
          currentPaths.push(entryWithPath(entry, "current"));
        } else if (path && path.indexOf(itemPrefix + ".") === 0) {
          currentPaths.push(entryWithPath(entry, "current" + path.substring(itemPrefix.length)));
        }
      });
    });
    if (!currentPaths.length) return context;
    var out = {};
    keys(context).forEach(function (key) {
      out[key] = context[key];
    });
    out.scopes = {};
    keys(context.scopes).forEach(function (scope) {
      var bucket = context.scopes[scope];
      out.scopes[scope] = Array.isArray(bucket)
        ? bucket.slice()
        : Object.assign({}, bucket);
    });
    var deduped = [];
    currentPaths.forEach(function (entry) {
      if (!pathExists(deduped, entryPath(entry))) deduped.push(entry);
    });
    out.scopes.current = Array.isArray(context.scopes.current)
      ? deduped
      : Object.assign({}, context.scopes.current || {}, { paths: deduped });
    return out;
  }
  function attachPickerEditor(prop) {
    if (!prop) return false;
    var editor = document.querySelector("[data-picker-editor]");
    if (editor && editor.setState) {
      window.flowHost = {
        request: hostRequest,
        requestAsync: hostRequestAsync,
        setValue: updatePickerValue,
      };
      editor.flowHost = window.flowHost;
      editor.setState(typeEditorState(pickerEditorState(prop)));
	  updatePickerValidation(editor.valid);
      editor.addEventListener("flow-value", function (e) {
        if (!updatingEditor) {
          updatePickerValue(e.detail && e.detail.value, false);
		  updatePickerValidation(e.detail && e.detail.valid !== undefined ? e.detail.valid : editor.valid);
		}
      });
      return true;
    }
    return false;
  }
  function field(key, def, node) {
    def = def || {};
    var kind = def.kind || "text";
    var value = propValue(node, key, def);
    var rows =
      kind === "template" ||
      kind === "expression" ||
      kind === "value" ||
      value.length > 80 ||
      value.indexOf("\n") >= 0
        ? "textarea"
        : "input";
    var ro = def.readOnly || key === "id" || key === "block";
    var html =
      '<div class="field"><label>' +
      esc(def.label || key) +
      ' <span class="kind">' +
      esc(propertyTypeLabel(def)) +
      "</span></label>";
    if (def.description || def.shortDescription)
      html +=
        '<div class="desc">' +
        esc(def.description || def.shortDescription) +
        "</div>";
    if (def.format)
      html += '<div class="desc format">Format: ' + esc(def.format) + "</div>";
    if (rows === "textarea")
      html +=
        '<textarea data-key="' +
        esc(key) +
        '" data-kind="' +
        esc(kind) +
        '" ' +
        (ro ? "readonly" : "") +
        ">" +
        esc(value) +
        "</textarea>";
    else
      html +=
        '<input data-key="' +
        esc(key) +
        '" data-kind="' +
        esc(kind) +
        '" value="' +
        esc(value) +
        '" ' +
        (ro ? "readonly" : "") +
        ">";
    if (!ro)
      html +=
        '<div class="actions"><button data-apply="' +
        esc(key) +
        '">Apply</button><button class="secondary" data-reset="' +
        esc(key) +
        '">Reset</button></div>';
    return html + "</div>";
  }
  function propertyField() {
    var def = state.propertyDefinition || {};
    var key = state.property || "";
    var kind = def.kind || def.editor || "text";
    var value = state.value == null ? "" : String(state.value);
    var label = def.label || key || "value";
    if (state.embedded && hasTypeEditor(kind, def)) {
      var embeddedTag = editorTag(kind, def);
      return (
        '<div class="field embedded"><' +
        embeddedTag +
        ' data-key="' +
        esc(key) +
        '" data-kind="' +
        esc(kind) +
        '"></' +
        embeddedTag +
        "></div>"
      );
    }
    var html =
      '<div class="field"><label>' +
      esc(label) +
      ' <span class="kind">' +
      esc(propertyTypeLabel(def)) +
      "</span></label>";
    if (def.description || def.shortDescription)
      html +=
        '<div class="desc">' +
        esc(def.description || def.shortDescription) +
        "</div>";
    if (def.format)
      html += '<div class="desc format">Format: ' + esc(def.format) + "</div>";
    if (hasTypeEditor(kind, def)) {
      var tag = editorTag(kind, def);
      return (
        html +
        "<" +
        tag +
        ' data-key="' +
        esc(key) +
        '" data-kind="' +
        esc(kind) +
        '"></' +
        tag +
        "></div>"
      );
    }
    var simple = templateLike(kind);
    if (simple) editorMode = simpleCandidate(value) ? "simple" : "custom";
    if (simple) {
      var p = simpleParts(value);
      html +=
        '<div class="modebar"><button data-editor-mode="simple" class="' +
        (editorMode === "simple" ? "active" : "") +
        '">Simple</button><button data-editor-mode="custom" class="secondary ' +
        (editorMode === "custom" ? "active" : "") +
        '">Custom</button></div>';
      html +=
        '<div data-simple-box class="simple ' +
        (editorMode === "simple" ? "" : "hidden") +
        '"><label><span class="simpleLabel">Expression</span><textarea data-simple="expression" placeholder="Select values below or type an expression">' +
        esc(p.expression) +
        '</textarea></label></div><div class="desc">Select one or more values below; each click inserts at the cursor so operators, fallbacks and wrappers remain explicit.</div>';
    }
    html +=
      '<textarea data-key="' +
      esc(key) +
      '" data-kind="' +
      esc(kind) +
      '" class="' +
      (simple && editorMode === "simple" ? "hidden" : "") +
      '">' +
      esc(value) +
      "</textarea>";
    return html + "</div>";
  }
  function pathList(ctx) {
    var out = [];
    var scopes = (ctx && ctx.scopes) || {};
    keys(scopes).forEach(function (scope) {
      var bucket = scopes[scope];
      var paths = Array.isArray(bucket) ? bucket : bucket.paths || [];
      out.push({ scope: scope, paths: paths });
    });
    return out;
  }
  function pathGroups(target) {
    var html = "";
    // Declared choices of the property (e.g. the page states a target may name).
    var choices = target && target.def && Array.isArray(target.def["enum"]) ? target.def["enum"] : [];
    if (choices.length) {
      html += '<details class="scopeGroup" open><summary>Choices <span class="type">' + choices.length + "</span></summary>";
      choices.forEach(function (choice) {
        html += '<button draggable="true" class="path" data-choice="true" data-path="' + esc(String(choice)) + '">' + esc(String(choice)) + "</button>";
      });
      html += "</details>";
    }
    var declaredContext = target && target.def && target.def.editorContext;
    pathList(declaredContext && declaredContext.scopes ? declaredContext : state.context).forEach(function (group) {
      var rows = (group.paths || []).filter(function (p) {
        return acceptsPath(target, p);
      });
      if (!rows.length) return;
      html +=
        '<details class="scopeGroup"><summary>' +
        esc(group.scope) +
        ' <span class="type">' +
        rows.length +
        "</span></summary>";
      rows.forEach(function (p) {
        var label = typeof p === "string" ? p : p.path;
        var type = typeof p === "string" ? "" : p.type || "";
        html +=
          '<button draggable="true" class="path" data-path="' +
          esc(label) +
          '">' +
          esc(label) +
          (type ? ' <span class="type">' + esc(type) + "</span>" : "") +
          "</button>";
      });
      html += "</details>";
    });
    return html || '<div class="empty">No compatible value known yet.</div>';
  }
  function side() {
    var html =
      '<div class="side"><h1>Scope picker</h1><div class="sub">Click to insert into the focused editor.</div>';
    pathList(state.context).forEach(function (group) {
      html += '<div class="scopeTitle">' + esc(group.scope) + "</div>";
      group.paths.forEach(function (p) {
        var label = typeof p === "string" ? p : p.path;
        var type = typeof p === "string" ? "" : p.type || "";
        html +=
          '<button draggable="true" class="path" data-path="' +
          esc(label) +
          '">' +
          esc(label) +
          (type ? ' <span class="type">' + esc(type) + "</span>" : "") +
          "</button>";
      });
    });
    return html + "</div>";
  }
  function attachTypeEditor() {
    var tag = editorTag(currentPropertyKind(), (state && state.propertyDefinition) || {});
    var editor = document.querySelector(tag + "[data-key]");
    if (editor && editor.setState) {
      window.flowHost = { request: hostRequest, requestAsync: hostRequestAsync, setValue: setDraft };
      editor.flowHost = window.flowHost;
      editor.setState(typeEditorState(state));
      focusKey = editor.getAttribute("data-key");
      editor.addEventListener("flow-value", function (e) {
        if (updatingEditor) return;
        var detail = e.detail || {};
        setDraft(detail.value, detail.valid, detail.error);
      });
      editor.addEventListener("flow-values", function (e) {
        if (updatingEditor) return;
        var d = e.detail || {};
        if (d.value !== undefined) setDraft(d.value);
        send({ type: "values", value: d.value, values: d.values || {} });
      });
      return true;
    }
    return false;
  }
  function renderProperty(app) {
    var node = stateDefinition();
    var title = state.summary || node.id || state.virtualPath || "Flow node";
    var custom = hasTypeEditor(currentPropertyKind(), (state && state.propertyDefinition) || {});
    if (state.embedded) {
      app.className = "";
      app.innerHTML =
        '<div class="wrap single embedded"><div class="main">' +
        propertyField() +
        "</div></div>";
      if (attachTypeEditor()) return;
      var embeddedInput = document.querySelector("[data-key]");
      if (embeddedInput) {
        focusKey = embeddedInput.getAttribute("data-key");
        draft = embeddedInput.value;
      }
      return;
    }
    var html =
      '<div class="wrap ' +
      (custom ? "single" : "") +
      '"><div class="main"><h1>' +
      esc(title) +
      '</h1><div class="sub">' +
      esc(
        (state.flowQName || "") +
          " " +
          (state.virtualPath || "") +
          " / " +
          (state.property || ""),
      ) +
      "</div>" +
      propertyField() +
      "</div>" +
      (custom ? "" : side()) +
      "</div>";
    app.className = "";
    app.innerHTML = html;
    if (attachTypeEditor()) return;
    var el = document.querySelector("[data-key]");
    if (el) {
      focusKey = el.getAttribute("data-key");
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
      draft = el.value;
    }
  }
  function renderPicker(app) {
	pickerValid = true;
    var node = stateDefinition();
    var info = state.info || {};
    var defs = info.propertyDefinitions || {};
    var props = pickerProps(info, defs, node);
    if (props.length && !pickerProperty(props))
      pickerTarget = pickerDefaultProperty(props);
    var target = pickerProperty(props);
    if (target && pickerLastTarget !== pickerTarget) {
      pickerValue = target.value;
      pickerOriginal = target.value;
      pickerLastTarget = pickerTarget;
    }
    var custom = target && hasTypeEditor(pickerKind(target), target.def);
    var html =
      '<div class="picker"><div class="pickerHeader"><h1>' +
      esc(state.summary || node.id || state.virtualPath || "Flow picker") +
      '</h1><div class="sub">' +
      esc((state.flowQName || "") + " " + (state.virtualPath || "")) +
      "</div>";
    if (props.length && !state.singleProperty) {
      html += '<div class="target"><div class="propList">';
      props.forEach(function (prop) {
        html +=
          '<button class="prop ' +
          (prop.key === pickerTarget ? "active" : "") +
          '" data-picker-property-button="' +
          esc(prop.key) +
          '"><span>' +
          esc(pickerLabel(prop)) +
          '</span><span class="type">' +
          esc(pickerType(prop)) +
          "</span></button>";
      });
      html +=
        "</div>" +
        (target
          ? '<div class="selectedPropertyDoc"><div><strong>' +
            esc(pickerLabel(target)) +
            '</strong> <span class="type">' +
            esc(pickerType(target)) +
            '</span></div><div class="desc">' +
            esc(pickerDescription(target) || "No description is available for this property.") +
            "</div></div>"
          : "") +
        (state.applied
          ? '<div class="applied">Applied ' +
            esc(state.applied.property || "") +
            "</div>"
          : "") +
        "</div>";
    }
    if (custom) {
      var tag = editorTag(pickerKind(target), target.def);
      html +=
        '<div class="pickerEditor"><' +
        tag +
        ' data-picker-editor="true"></' +
        tag +
        '></div><div class="pickerActions"><button data-apply-picked="true">Apply</button><button class="secondary" data-cancel-picked="true">Cancel</button></div>';
    } else {
      html +=
        '<div class="copybar"><input data-picker-value value="' +
        esc(pickerValue) +
        '" placeholder="pick a value"><button data-apply-picked="true">' +
        (pickerTarget ? "Apply" : "Copy") +
        "</button>" +
        (pickerTarget
          ? '<button class="secondary" data-cancel-picked="true">Cancel</button>'
          : "") +
        "</div>";
    }
    html += "</div>" + (custom ? "" : pathGroups(target));
    app.className = "";
    app.innerHTML = html + "</div>";
    if (custom) attachPickerEditor(target);
  }
  function renderObject(app) {
    var node = stateDefinition();
    var info = state.info || {};
    var defs = info.propertyDefinitions || {};
    var ordered = propOrder(info, defs);
    var html =
      '<div class="wrap"><div class="main"><h1>' +
      esc(state.summary || node.id || state.virtualPath || "Flow node") +
      '</h1><div class="sub">' +
      esc(state.flowQName || "") +
      " " +
      esc(state.virtualPath || "") +
      "</div>";
    html += field(
      "id",
      {
        label: "id",
        kind: "text",
        description: "Stable node identifier.",
      },
      node,
    );
    html += field(
      "block",
      {
        label: "block",
        kind: "text",
        description: "Block implementation.",
      },
      node,
    );
    if (node.comment !== undefined || state.virtualKind === "node")
      html += field(
        "comment",
        {
          label: "Comment",
          kind: "text",
          description: "Treeview comment.",
        },
        node,
      );
    ordered.forEach(function (k) {
      html += field(k, defs[k], node);
    });
    html += "</div>" + side() + "</div>";
    app.className = "";
    app.innerHTML = html;
  }
  function render() {
    var app = document.getElementById("app");
    if (!state) {
      app.className = "empty";
      app.textContent = "Select a Flow node.";
      return;
    }
    if (state.error) {
      app.className = "error";
      app.textContent = state.error;
      return;
    }
    if (state.mode === "property") {
      renderProperty(app);
    } else if (state.mode === "picker") {
      renderPicker(app);
    } else {
      renderObject(app);
    }
  }
  function input(key) {
    return document.querySelector(
      '[data-key="' + key.replace(/[^A-Za-z0-9_-]/g, "\\$&") + '"]',
    );
  }
  function changeValue(el) {
    if (state && state.mode === "property" && el) {
      // Composed native input events also reach the host through a custom
      // editor's shadow root. Preserve its validation on that second path.
      setDraft(el.value, el.valid, el.validationError);
    }
  }
  document.addEventListener("focusin", function (e) {
    var k =
      e.target && e.target.getAttribute && e.target.getAttribute("data-key");
    if (k) focusKey = k;
  });
  document.addEventListener("input", function (e) {
    var k =
      e.target && e.target.getAttribute && e.target.getAttribute("data-key");
    if (k) changeValue(e.target);
    if (
      e.target &&
      e.target.getAttribute &&
      e.target.getAttribute("data-simple") !== null
    )
      syncSimple();
    if (
      e.target &&
      e.target.getAttribute &&
      e.target.getAttribute("data-picker-value") !== null
    )
      pickerValue = e.target.value;
  });
  document.addEventListener("dragstart", function (e) {
    var path = e.target.getAttribute && e.target.getAttribute("data-path");
    if (path && e.dataTransfer) {
      e.dataTransfer.setData(
        "text/plain",
        state && state.mode === "picker" ? pickedText(path) : path,
      );
    }
  });
  document.addEventListener("click", function (e) {
    var mode =
      e.target.getAttribute && e.target.getAttribute("data-editor-mode");
    if (mode) {
      setEditorMode(mode);
      return;
    }
    var propertyButton =
      e.target.closest && e.target.closest("[data-picker-property-button]");
    if (propertyButton) {
      selectPickerTarget(
        propertyButton.getAttribute("data-picker-property-button") || "",
      );
      return;
    }
    if (e.target.getAttribute && e.target.getAttribute("data-cancel-picked")) {
      resetPickerValue();
      return;
    }
    if (e.target.getAttribute && e.target.getAttribute("data-apply-picked")) {
	  if (!pickerValid) return;
      var val = document.querySelector("[data-picker-value]");
      var value = val ? val.value : pickerValue;
      if (pickerTarget)
        send({
          type: "setProperty",
          property: pickerTarget,
          value: value,
        });
      else send({ type: "copy", value: value });
      return;
    }
    if (e.target.getAttribute && e.target.getAttribute("data-copy-picked")) {
      var val = document.querySelector("[data-picker-value]");
      send({ type: "copy", value: val ? val.value : pickerValue });
      return;
    }
    var apply = e.target.getAttribute && e.target.getAttribute("data-apply");
    if (apply) {
      var el = input(apply);
      send({
        type: "setProperty",
        property: apply,
        value: el ? el.value : "",
      });
      return;
    }
    var reset = e.target.getAttribute && e.target.getAttribute("data-reset");
    if (reset) {
      var el = input(reset);
      if (el) {
        el.value = propValue(stateDefinition(), reset);
        changeValue(el);
      }
      return;
    }
    var path = e.target.getAttribute && e.target.getAttribute("data-path");
    if (path) {
      if (state && state.mode === "picker") {
        updatePickerValue(e.target.getAttribute("data-choice") === "true" ? path : pickedText(path));
        return;
      }
      if (editorMode === "simple" && templateLike(currentPropertyKind())) {
        var expression = document.querySelector('[data-simple="expression"]');
        if (expression) {
          var start = expression.selectionStart == null ? expression.value.length : expression.selectionStart;
          var end = expression.selectionEnd == null ? start : expression.selectionEnd;
          expression.value = expression.value.slice(0, start) + path + expression.value.slice(end);
          expression.focus();
          expression.selectionStart = expression.selectionEnd = start + path.length;
          syncSimple();
          return;
        }
      }
      var el = focusKey && input(focusKey);
      if (el) {
        var kind = el.getAttribute("data-kind") || "";
        var text =
          kind === "template" || kind === "value" ? "${" + path + "}" : path;
        var s = el.selectionStart || 0;
        var epos = el.selectionEnd || s;
        el.value = el.value.slice(0, s) + text + el.value.slice(epos);
        el.focus();
        el.selectionStart = el.selectionEnd = s + text.length;
        changeValue(el);
      }
      return;
    }
  });
  window.flowSetTheme = applyTheme;
  function refreshCurrentTypeEditor() {
    var next = state;
    var picker = state.mode === "picker";
    if (picker) {
      var info = state.info || {};
      var prop = pickerProperty(pickerProps(info, info.propertyDefinitions || {}, stateDefinition()));
      if (!prop) return;
      next = pickerEditorState(prop);
    } else {
      next = Object.assign({}, state, { value: draft });
    }
    var editor = document.querySelector(picker ? "[data-picker-editor]" : "[data-key]");
    if (editor && editor.setState) {
      updatingEditor = true;
      try { editor.setState(typeEditorState(next)); }
      finally { updatingEditor = false; }
      if (picker) updatePickerValidation(editor.valid);
    }
  }
  window.flowSetContext = function (context) {
    if (!state) return;
    state.themeContext = objectValue(context);
    refreshCurrentTypeEditor();
  };
  window.receiveFromJava = function (message) {
    applyTheme(message && message.theme);
    if (!state || !message || state.virtualPath !== message.virtualPath) {
      pickerValue = "";
      pickerTarget = "";
      pickerOriginal = "";
      pickerLastTarget = "";
    }
    state = message || {};
    if (state.applied) {
      pickerTarget = state.applied.property || pickerTarget;
      pickerValue =
        state.applied.value == null ? "" : String(state.applied.value);
      pickerOriginal = pickerValue;
      pickerLastTarget = pickerTarget;
    }
    draft = state.value == null ? "" : String(state.value);
    render();
  };
  window.receiveFlowData = function (message) {
    if (!state || !message) return;
    keys(message).forEach(function (key) {
      state[key] = message[key];
    });
    refreshCurrentTypeEditor();
  };
})();
