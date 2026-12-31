(function () {
	// Slot helpers depend only on the block catalog: the exports below call them without
	// creating the whole service, which a tree walk or a validation did for every node.
	function normalizeSlotDefinition(slot) {
		if (typeof slot === "string") {
			return { name: slot, label: slot, aliases: [], inline: false };
		}
		slot = slot || {};
		var out = {
			name: String(slot.name || "nodes"),
			label: String(slot.label || slot.name || "nodes"),
			aliases: slot.aliases || [],
			inline: slot.inline === true
		};
		["scope", "input", "local", "current", "error", "description", "accepts", "acceptsFrom", "params", "optional"].forEach(function (key) {
			if (slot[key] !== undefined && slot[key] !== null) {
				out[key] = slot[key];
			}
		});
		return out;
	}

	function slotDefinitions(catalog) {
		var slots = catalog && catalog.slots;
		if (slots && Object.prototype.toString.call(slots) === "[object Array]") {
			return slots.map(normalizeSlotDefinition);
		}
		var children = catalog && catalog.children;
		if (children && Object.prototype.toString.call(children) === "[object Array]") {
			return children.map(normalizeSlotDefinition);
		}
		return ["nodes", "do", "then", "else", "catch", "finally"].map(normalizeSlotDefinition);
	}

	// The branches of a step: those that hold steps, and the empty ones that accept some (the Then and the Else of a new
	// if), without which nothing could be added to them.
	function activeSlots(node, catalog) {
		var active = [];
		slotDefinitions(catalog).forEach(function (definition) {
			var names = [definition.name].concat(definition.aliases || []);
			for (var i = 0; i < names.length; i++) {
				var name = String(names[i]);
				var nodes = node && node[name];
				if (nodes && Object.prototype.toString.call(nodes) === "[object Array]" && nodes.length > 0) {
					active.push(Object.assign({}, definition, {
						id: definition.name,
						name: name,
						nodes: nodes
					}));
					return;
				}
			}
			if (!definition.inline && (definition.accepts !== undefined || definition.acceptsFrom !== undefined)) {
				active.push(Object.assign({}, definition, { id: definition.name, nodes: [] }));
			}
		});
		return active;
	}

	function childSlotNames(blocks, node, blockName, blockCatalog) {
		var names = {};
		var block = blocks && blocks[blockName(node)];
		slotDefinitions(blockCatalog(block)).forEach(function (definition) {
			names[String(definition.name)] = true;
			(definition.aliases || []).forEach(function (alias) {
				names[String(alias)] = true;
			});
		});
		return Object.keys(names);
	}

	function callTargetKey(requestable, projectName) {
		var text = String(requestable || "").trim();
		return projectName && text.charAt(0) === "." ? String(projectName) + text : text;
	}

	function create(env) {
		var File = env.File;
		var FileUtils = env.FileUtils;
		var Arrays = env.Arrays;
		var jsonMapper = env.jsonMapper;
		var yamlMapper = env.yamlMapper;
		var engineDir = env.engineDir;
		var projectDir = env.projectDir;
		var resourceRelativePath = env.resourceRelativePath;
		var resolveBlockIcon = env.resolveBlockIcon;
		var normalizeTree = env.normalizeTree;
		var compact = env.compact;
		var compactPlain = env.compactPlain || compact;
		var summaryText = env.summaryText;
		var blockCatalog = env.blockCatalog;
		var blockDescriptor = env.blockDescriptor;
		var typeDescriptor = env.typeDescriptor;
		var loadTypes = env.loadTypes || function () { return {}; };
		var catalogDefinition = env.catalogDefinition;
		var listFlowLibraries = env.listFlowLibraries;
		var normalizeGraphBlockUses = env.normalizeGraphBlockUses;
		var listProjectFragments = env.listProjectFragments;
		var listProjectFlows = env.listProjectFlows || function () { return { flows: [] }; };
		var readFragment = env.readFragment;
		var expandFragmentNodes = env.expandFragmentNodes;
		var blockName = env.blockName;
		var nodePath = env.nodePath;
		var sourceFromDefinition = env.sourceFromDefinition;
		var renderFlowScript = env.renderFlowScript;
		var parseYamlSource = env.parseYamlSource;
		var canonicalFlowDefinition = env.canonicalFlowDefinition;
		var parseSource = env.parseSource;
		var sourceForFlowRequest = env.sourceForFlowRequest;
		var sourceForFlowDescription = env.sourceForFlowDescription || sourceForFlowRequest;
		var expandFlowDefinition = env.expandFlowDefinition;
		var blocksWithFlowHelpers = env.blocksWithFlowHelpers;
		var analyzeFlowDefinition = env.analyzeFlowDefinition;
		var analyzeFlowSource = env.analyzeFlowSource;
		var analysisByNodeId = env.analysisByNodeId;
		var currentProjectName = env.currentProjectName;
		var visibleSearchFlows = env.visibleSearchFlows;
			var projectSchemasDir = env.projectSchemasDir;
			var readResultSchema = env.readResultSchema;
			var readOutputSchema = env.readOutputSchema;
			var writeOutputSchema = env.writeOutputSchema;
			var deleteOutputSchema = env.deleteOutputSchema;
			var declaredOutputSchema = env.declaredOutputSchema;
		var declaredPropertyOutputSchema = env.declaredPropertyOutputSchema;
		var resultSchemaFromAnalysis = env.resultSchemaFromAnalysis;
		var schemaScore = env.schemaScore;
		var schemaPaths = env.schemaPaths;
		var schemaAtPath = env.schemaAtPath;
		var schemaSimpleType = env.schemaSimpleType;
		var schemaSummary = env.schemaSummary;
		var objectSchema = env.objectSchema;
		var requestableInputContract = env.requestableInputContract || function () { return null; };
		var requestableTargetUnknown = env.requestableTargetUnknown || function () { return false; };
		var requestableResultSchema = env.requestableResultSchema || function () { return null; };
		var frontendBlocksForSettings = env.frontendBlocksForSettings || function () { return []; };
		var frontendCreateDescriptorsForSettings = env.frontendCreateDescriptorsForSettings || function () { return []; };
		var frontendCreateDescriptorsForConfig = env.frontendCreateDescriptorsForConfig || function () { return []; };
		var describeFrontendDocument = env.describeFrontendDocument || function () { return null; };
		var performanceMark = env.performanceMark || function () {};
		var performanceDuration = env.performanceDuration || function () {};
		var nanoTime = env.nanoTime || function () { return 0; };
		var raise = env.raise;
		var intOption = env.intOption;
		var resolvedTypes;
		var frontendBaseDefinitions;
		var frontendVisualBaseDefinitions;
		var frontendAuthoringPropertyDefinitionsCache = {};
		var frontendSourceInfoCache = {};
		// A provider tree commonly assigns the same source path to hundreds of
		// projected descendants. Keep filesystem existence checks local to this
		// service invocation so one authoring response performs at most one NFS
		// lookup per distinct path without retaining stale state across requests.
		var frontendNodeSourceFiles = {};
		var frontendFlowSvelteRoots = {};
		var virtualIcons = {};
		var frontendAuthoringDurations = {};
		var frontendAuthoringDepth = 0;
		var semanticOwnerTree;
		var semanticOwnerIndex;

	function measureFrontendAuthoring(phase, callback) {
		// Nested phase timings intentionally share the request accumulator so cold
		// projection profiles can distinguish cache-key, resolution and I/O costs.
		var startedAt = nanoTime();
		try {
			return callback();
		} finally {
			if (startedAt) {
				frontendAuthoringDurations[phase] = (frontendAuthoringDurations[phase] || 0)
					+ Number(nanoTime() - startedAt);
			}
		}
	}

	function flushFrontendAuthoringDurations() {
		Object.keys(frontendAuthoringDurations).forEach(function (phase) {
			performanceDuration("frontend.model.authoring." + phase, frontendAuthoringDurations[phase]);
		});
		frontendAuthoringDurations = {};
	}

	function flowTypes() {
		if (!resolvedTypes) {
			resolvedTypes = loadTypes();
		}
		return resolvedTypes;
	}

	function applyResolvedPropertyEditor(definition) {
		normalizePropertyPresentation(definition);
		var typeName = String(definition.kind || definition.type || "");
		var type = flowTypes()[typeName];
		if (type) {
			var descriptor = typeDescriptor(type);
			var editor = descriptor && descriptor.editor;
			// The type documents how to write the value; the property says what it is for.
			if (descriptor.format && !definition.format) {
				definition.format = String(descriptor.format);
			}
			if (definition.enum === undefined && descriptor.enum !== undefined) {
				definition.enum = normalizeTree(descriptor.enum);
			}
			// Hosts consume the resolved editor contract, never a private list of kinds.
			if (!definition.editorMode) {
				definition.editorMode = definition.editorClass || definition.editorResource || definition.editor
					? "custom" : editor && editor.native || "custom";
				if (definition.editorMode === "text" && definition.enum) definition.editorMode = "choice";
			}
			if (editor && editor.component && !definition.editorClass) {
				definition.editorClass = String(editor.component);
			}
			if (editor && editor.file && !definition.editorResource) {
				definition.editorResource = String(editor.file);
			}
		}
		var literalTypeName = String(definition.literalType || "");
		if (!definition.editorMode) {
			definition.editorMode = definition.editorClass || definition.editorResource || definition.editor
				? "custom" : definition.enum ? "choice" : "text";
		}
		var literalType = flowTypes()[literalTypeName];
		if (literalType) {
			var literalDescriptor = typeDescriptor(literalType);
			var literalEditor = literalDescriptor && literalDescriptor.editor;
			if (literalDescriptor.format && !definition.format) {
				definition.format = String(literalDescriptor.format);
			}
			if (literalEditor && literalEditor.component && !definition.literalEditorClass) {
				definition.literalEditorClass = String(literalEditor.component);
			}
			if (literalEditor && literalEditor.file && !definition.literalEditorResource) {
				definition.literalEditorResource = String(literalEditor.file);
			}
		}
		return definition;
	}

	function resolvedPropertyDefinition(value) {
		return applyResolvedPropertyEditor(normalizeTree(value || {}));
	}

	function resolvedPlainPropertyDefinition(value) {
		return applyResolvedPropertyEditor(value || {});
	}

	// Presentation follows editability, never the object's family or a field name.
	function normalizePropertyPresentation(definition) {
		if (definition.readOnly === true || definition.category === "Information") {
			definition.readOnly = true;
			definition.category = "Information";
		} else {
			definition.category = definition.expert === true || definition.category === "Expert"
				? "Expert" : "Base properties";
		}
		return definition;
	}

	// A project reads the defaults of the definer version it recorded (_flow/dependencies.json):
	// the catalog of its blocks carries the historical ones, if any.
	function catalogWithHistory(catalog, blocks, name) {
		var history = blocks && blocks.__flowDefaultsHistory && blocks.__flowDefaultsHistory[name];
		if (!history || !catalog || !catalog.props) {
			return catalog;
		}
		var props = Object.assign({}, catalog.props);
		Object.keys(history).forEach(function (key) {
			if (props[key]) props[key] = Object.assign({}, props[key], { "default": history[key] });
		});
		return Object.assign({}, catalog, { props: props });
	}

	// A property that names an object of the project (choices: "flows", "fragments", "entities" or "fullsync") gets the list of these
	// objects as its choice editor, in both Studios: a human picks a Flow, a fragment or an entity instead of typing its
	// exact name. The value stays the bare name, so sources do not change, and a value missing from the list (a removed
	// Flow) is kept in it. The Pages of an application ("pages") are listed by its frontend provider, which knows them.
	// "config.sql.queries" lists the names declared under this branch of the project configuration, never their values.
	var choiceLists = {};
	function choiceValues(source) {
		if (Object.prototype.hasOwnProperty.call(choiceLists, source)) return choiceLists[source];
		var values = null;
		try {
			if (source === "flows") {
				// the Flows of the source view (drafts included) and the new ones still only in memory
				var listed = listProjectFlows();
				values = (listed.flows || []).map(function (flow) { return String(flow.name); })
					.concat((listed.unsavedSources && listed.unsavedSources.items || []).map(function (item) {
						return String(item.qname || "").substring(String(item.qname || "").lastIndexOf(".") + 1);
					}));
			}
			else if (source === "fragments") values = (listProjectFragments().fragments || []).map(function (fragment) { return String(fragment.name); });
			else if (source === "entities") values = projectEntityNames();
			else if (source === "fullsync") values = env.fullSyncDatabases && env.fullSyncDatabases();
			else if (source.indexOf("config.") === 0 && env.configNames) values = env.configNames(source.substring(7));
		} catch (unreadable) {
			values = null;
		}
		return choiceLists[source] = values ? values.filter(function (value, index, all) { return value && all.indexOf(value) === index; })
			.sort(function (a, b) { var x = a.toLowerCase(), y = b.toLowerCase(); return x < y ? -1 : x > y ? 1 : a < b ? -1 : a > b ? 1 : 0; }) : null;
	}

	function projectDirFile() {
		var dir = projectDir && projectDir();
		return dir ? new File(String(dir)) : null;
	}

	// The entity model (_flow/data/model.yaml): null when the project has none; too large, it is not read
	var ENTITY_MODEL_MAX_BYTES = 262144;
	function entityModelRelativePath() {
		return env.sourcePaths ? env.sourcePaths.path("data/model.yaml") : "_flow/data/model.yaml";
	}
	function entityModelFile() {
		var root = projectDirFile();
		var file = root && new File(root, entityModelRelativePath());
		return file && file.isFile() ? file : null;
	}
	function readEntityModelDocument(file) {
		if (file.length() > ENTITY_MODEL_MAX_BYTES) {
			raise("ENTITY_MODEL_TOO_LARGE", entityModelRelativePath() + " is larger than " + ENTITY_MODEL_MAX_BYTES + " bytes: it is not read here.");
		}
		return parseYamlSource(String(FileUtils.readFileToString(file, "UTF-8")), "{}");
	}
	function entitiesOfModel(model) {
		return model && model.entities && typeof model.entities === "object" && !Array.isArray(model.entities) ? model.entities : {};
	}
	function readEntityModel(file) {
		return entitiesOfModel(readEntityModelDocument(file));
	}

	// Entity names are the keys of entities in the entity model
	function projectEntityNames() {
		var file = entityModelFile();
		if (!file) return [];
		try {
			return Object.keys(readEntityModel(file));
		} catch (e) {
			return [];
		}
	}

	// The fields of an entity of the model, [{ path, type }]; null when it is unknown
	function entityFieldPaths(name) {
		var key = "entity " + name;
		if (Object.prototype.hasOwnProperty.call(choiceLists, key)) return choiceLists[key];
		var paths = null;
		try {
			var file = entityModelFile(), entity = file && readEntityModel(file)[name], fields = entity && !Array.isArray(entity.fields) && entity.fields || {};
			paths = Object.keys(fields).map(function (field) { return { path: field, type: String(fields[field] && fields[field].type || fields[field] || ""),
				relation: !!(fields[field] && fields[field].relation), computed: !!(fields[field] && fields[field].computed) }; });
			// the identity sorts and names a record too, declared among the fields or not
			(paths.length && entity.identity || []).forEach(function (name) {
				if (!Object.prototype.hasOwnProperty.call(fields, name)) paths.identity = (paths.identity || []).concat(name);
			});
		} catch (unreadable) {
			paths = null;
		}
		return choiceLists[key] = paths && paths.length ? paths : null;
	}

	// The items of a list may name a field of the entity a sibling property names (items.properties.<field>: current "item",
	// sourceProperty: a property whose choices are the entities): that field lists the fields of this entity,
	// without the computed ones when it says computed: false.
	function withEntityFields(definitions, values) {
		var out = definitions;
		Object.keys(definitions || {}).forEach(function (key) {
			var items = definitions[key] && definitions[key].items, fields = items && items.properties;
			function described(changes) {
				if (out === definitions) out = Object.assign({}, definitions);
				if (out[key].items === items) out[key] = Object.assign({}, out[key], { items: Object.assign({}, items, fields ? { properties: Object.assign({}, fields) } : {}) });
				return Object.assign(out[key].items, changes);
			}
			// a list of names (the fields a search reads) proposes them; a closed choice of an item lists what the project declares
			if (items && !fields && items.current === "item" && items.sourceProperty) {
				var names = itemFieldNames(definitionNamed(definitions, items.sourceProperty), values && values[items.sourceProperty], items.fieldTypes);
				if (names.length) described({ "enum": names });
			}
			Object.keys(fields || {}).forEach(function (name) {
				var listed = fields[name] && fields[name].choices && choiceValues(String(fields[name].choices));
				if (listed && listed.length) described().properties[name] = Object.assign({}, fields[name], { "enum": listed });
				var field = fields[name], source = field && field.current === "item" && definitions[field.sourceProperty];
				var entity = source && source.choices === "entities" && values && values[field.sourceProperty];
				var paths = typeof entity === "string" && entity ? entityFieldPaths(entity) : null;
				if (!paths) return;
				paths = paths.filter(function (entry) { return field.computed !== false || !entry.computed; }).map(function (entry) { return { path: entry.path, type: entry.type }; });
				described().properties[name] = Object.assign({}, field, { paths: paths });
			});
		});
		return out;
	}

	// The fields a property that names one chooses among: those of the entity, or of the items, its sibling property gives.
	// types keeps the fields of an entity of these types ("relation" for a relation, whatever its type).
	function itemFieldNames(sibling, value, types) {
		if (sibling && sibling.choices === "entities") {
			var paths = typeof value === "string" && entityFieldPaths(value) || [];
			return (!types && paths.identity || []).concat(paths.filter(function (entry) {
				return !types || types.indexOf(entry.relation ? "relation" : entry.type) >= 0;
			}).map(function (entry) { return entry.path; }));
		}
		var source = value && value.mode === "source" && value.source || {};
		if (!env.resultItemFields) return [];
		// a State or an iteration: the actions of the page being projected tell what it holds
		if (source.category === "local" || source.category === "iteration") return pageItemFields(value);
		if (source.category !== "requestable" || !source.actionId) return [];
		var key = "items:" + JSON.stringify([source.actionId, value.path || []]);
		if (Object.prototype.hasOwnProperty.call(choiceLists, key)) return choiceLists[key];
		var names = [];
		try { names = env.resultItemFields(value, null, projectedPage && projectedPage.shared.results); } catch (unreadable) {}
		return choiceLists[key] = names;
	}

	// The described page whose nodes are projected, with the fields already read of the lists it binds.
	var projectedPage = null;
	function projectingPage(document, request, project) {
		var previous = projectedPage;
		projectedPage = document && document.model ? { document: document, request: request, root: null, fields: {}, own: {}, shared: { results: {} } } : null;
		try {
			return project();
		} finally {
			projectedPage = previous;
		}
	}

	// The iterations of a page are its own: its nodes read them, not those of another page of the application. What a
	// component reads (its source) is told to those it holds: the columns of a table name its fields.
	function projectingInside(node, project) {
		var outer = projectedPage, page = ["frontendPage", "frontendRouteLayout"].indexOf(String(node && node.kind || "")) >= 0;
		var source = node && node.props && node.props.source, table = node && node.kind !== "frontendColumns" && node.slots && node.slots.columns;
		// (a table without a source has no fields to name, whatever the list around it)
		if (!outer || !page && !source && !table) return project();
		projectedPage = page ? Object.assign({}, outer, { root: node, fields: {}, own: {} }) : Object.assign({}, outer);
		projectedPage.rows = source;
		try {
			return project();
		} finally {
			projectedPage = outer;
		}
	}

	function pageItemFields(value) {
		var page = projectedPage;
		if (!page || !env.bindingItemContext) return [];
		var key = JSON.stringify([value.source, value.path || []]);
		if (Object.prototype.hasOwnProperty.call(page.fields, key)) return page.fields[key];
		var names = [];
		try {
			// (one for the page, whatever the component which asks first)
			page.own.context = page.own.context || env.bindingItemContext(page.document, page.root, page.request, page.shared);
			names = env.resultItemFields(value, page.own.context);
		} catch (unreadable) {}
		return page.fields[key] = names;
	}

	// The fields of an object a sibling property gives (sourceProperty): the record (current: "item") or the identity
	// (current: "key") of the entity it names, the inputs of the requestable or the parameters of the configured query it
	// names. As the properties of a schema: the editor of the object offers them.
	function objectFieldsOf(definition, sibling, value) {
		if (!sibling || typeof value !== "string" || !value || env.templateSyntax.hasExpression(value)) return null;
		var key = "fields:" + JSON.stringify([sibling.choices || sibling.kind, definition.current || "", value]);
		if (Object.prototype.hasOwnProperty.call(choiceLists, key)) return choiceLists[key];
		var fields = null;
		function add(name, type, description, values) {
			var field = (fields = fields || {})[name] = {};
			if (type) field.type = String(type);
			if (description) field.description = String(description);
			if (values) field["enum"] = values;
		}
		try {
			if (sibling.choices === "entities") {
				var file = entityModelFile(), entity = file && readEntityModel(file)[value], declared = entity && entity.fields || {};
				var names = definition.current === "key" ? entity && entity.identity || [] : Object.keys(declared);
				names.forEach(function (name) {
					var field = declared[name] || {};
					if (field.computed && definition.current !== "key") return;
					add(name, typeof field === "string" ? field : field.type, field.description || field.label, Array.isArray(field.values)
						? field.values.map(function (entry) { return entry && typeof entry === "object" ? entry.value : entry; }) : undefined);
				});
			} else if (String(sibling.choices || "").indexOf("config.") === 0) {
				(env.configEntry && env.configEntry(sibling.choices.substring(7), value) || {}).parameters.forEach(function (parameter) {
					add(parameter.name, parameter.type, parameter.description);
				});
			} else if (sibling.kind === "requestable" || sibling.choices === "flows") {
				var contract = requestableInputContract(value.indexOf(".") < 0 ? "." + value : value, {});
				var inputs = contract && (contract.inputs || contract.schema && contract.schema.properties) || {};
				if (contract) fields = {}; // known to declare none
				Object.keys(inputs).forEach(function (name) { add(name, inputs[name].type, inputs[name].description, inputs[name]["enum"]); });
			}
		} catch (unreadable) {
			fields = null;
		}
		return choiceLists[key] = fields;
	}

	// A field of an object that names a field of the entity a property gives (orderBy) is chosen among them
	function namedFields(fields, definitions, values) {
		var out = fields;
		Object.keys(fields).forEach(function (name) {
			var field = fields[name], from = field && field.current === "item" && field.sourceProperty;
			var names = from ? itemFieldNames(definitionNamed(definitions, from), values && values[from], field.fieldTypes) : [];
			if (!names.length) return;
			if (out === fields) out = Object.assign({}, fields);
			out[name] = Object.assign({}, field, { "enum": names });
		});
		return out;
	}

	function definitionNamed(definitions, name) {
		return definitions[Object.keys(definitions).filter(function (key) { return key === name || definitions[key].definitionPath === "props." + name; })[0]];
	}

	// definitions: the resolved property definitions of one object; values: its business properties (props)
	function withChoices(definitions, values) {
		definitions = withEntityFields(definitions, values);
		var out = definitions;
		function valueOf(definition, key) {
			var name = String(definition.definitionPath || "").replace(/^props\./, "") || key;
			return values && Object.prototype.hasOwnProperty.call(values, name) ? values[name] : undefined;
		}
		Object.keys(definitions || {}).forEach(function (key) {
			var definition = definitions[key];
			if (!definition || definition.readOnly === true) return;
			// A field of a row of the enclosing table: the path editor lists what the actions of the page tell of it
			if (definition.current === "row") {
				var fields = !definition.editorContext && projectedPage ? itemFieldNames(null, projectedPage.rows) : [];
				if (!fields.length) return;
				if (out === definitions) out = Object.assign({}, definitions);
				out[key] = Object.assign({}, definition, { editorContext: { scopes: { row: { paths: fields } } } });
				return;
			}
			if (Array.isArray(definition["enum"])) {
				// A closed list which is not set, without a default, shows it: the Studio would take a typed text for it.
				var held = valueOf(definition, key);
				// The list stays closed, with the value the Flow already holds: the editor shows it and does not replace it.
				if (definition.keepOtherValues === true && typeof held === "string" && definition["enum"].indexOf(held) < 0 && !env.templateSyntax.hasExpression(held)) {
					if (out === definitions) out = Object.assign({}, definitions);
					out[key] = Object.assign({}, definition, { "enum": definition["enum"].concat([held]) });
					return;
				}
				if (definition.editorMode !== "choice" || definition.type === "boolean" || definition.freeText === true || definition["default"]
						|| held !== undefined && held !== null && held !== "" || definition["enum"].indexOf("") >= 0) return;
				if (out === definitions) out = Object.assign({}, definitions);
				out[key] = Object.assign({}, definition, { "enum": [""].concat(definition["enum"]) });
				return;
			}
			if (definition.type === "object" && (definition.sourceProperty || definition.properties)) {
				var described = definition.properties ? namedFields(definition.properties, definitions, values)
					: objectFieldsOf(definition, definitionNamed(definitions, definition.sourceProperty), values && values[definition.sourceProperty]);
				if (!described || described === definition.properties) return;
				if (out === definitions) out = Object.assign({}, definitions);
				out[key] = Object.assign({}, definition, { properties: described });
				return;
			}
			// Usual values the descriptor proposes (a time zone, a size): picked in a list, and any other text typed. A color
			// has its own editor, which shows them.
			if (Array.isArray(definition.suggestions) && definition.literalType !== "color") {
				if (out === definitions) out = Object.assign({}, definitions);
				out[key] = Object.assign({}, definition, { "enum": definition.suggestions.map(String), freeText: true });
				if (String(definition.editorMode || "text") === "text") out[key].editorMode = "choice";
				return;
			}
			// A field of the items or of the entity a sibling property gives; the provider knows the items of a State.
			var ofItem = !definition.choices && definition.current === "item" && definition.sourceProperty;
			if (!definition.choices && !ofItem) return;
			var list = ofItem ? itemFieldNames(definitionNamed(definitions, ofItem), values && values[ofItem], definition.fieldTypes) : choiceValues(String(definition.choices));
			if (!list || ofItem && !list.length) return;
			var current = valueOf(definition, key);
			// a template or a value keeps its own editor while it holds an expression
			var mode = String(definition.editorMode || "text");
			if (mode !== "text" && mode !== "choice" && (["template", "value"].indexOf(definition.kind) < 0 || env.templateSyntax.hasExpression(current))) return;
			// no value is a choice where the property has no default of its own
			var choices = (definition["default"] ? [] : [""]).concat(list);
			if (typeof current === "string" && choices.indexOf(current) < 0) choices.push(current);
			if (out === definitions) out = Object.assign({}, definitions);
			// A proposed list, not a closed vocabulary: an expression, a name written later, a value outside the list stay typed.
			out[key] = Object.assign({}, definition, { "enum": choices, editorMode: "choice", freeText: true });
		});
		return out;
	}

	function nodeInfo(nodeAnalysis, catalog) {
		var info = nodeAnalysis ? normalizeTree(nodeAnalysis) : {};
		var props = catalog && catalog.props || {};
		var propertyDefinitions = {};
		var propertyOrder = [];
		var defaults = {};
		function information(name, label, description, value) {
			// Information must not overwrite an identically named business property.
			while (Object.prototype.hasOwnProperty.call(propertyDefinitions, name)) name = "_" + name;
			info[name] = value;
			propertyDefinitions[name] = propertyDefinition(label, "Information", description, { readOnly: true });
			propertyOrder.push(name);
		}
		Object.keys(props).forEach(function (key) {
			var descriptor = props[key];
			propertyOrder.push(key);
			propertyDefinitions[key] = resolvedPropertyDefinition(descriptor);
			if (descriptor && descriptor["default"] !== undefined) {
				defaults[key] = descriptor["default"];
			}
		});
		if (Object.keys(defaults).length > 0) {
			info.propertyDefaults = defaults;
		}
		if (catalog) {
			information("blockType", "Block type", "Public identifier of the block contract.",
				String(catalog.blockId || catalog.name || ""));
			["icon", "iconify", "iconUrl", "iconSvg", "iconFile", "iconFile16", "iconFile32"].forEach(function (key) {
				if (catalog[key] !== undefined && catalog[key] !== null && String(catalog[key]) !== "") {
					info[key] = String(catalog[key]);
				}
			});
			if (catalog.file) {
				var source = sourceDefinitionForFile(catalog.file, catalog.implementation || "");
				info.implementationKind = source.implementationKind;
				info.sourcePath = source.sourcePath;
				info.sourceRelativePath = source.sourceRelativePath;
				info.sourceOrigin = source.sourceOrigin;
				info.sourceWritable = source.sourceWritable;
				if (source.implementationKind === "flow") {
					info.flowImplementation = true;
					info.readOnlyReference = true;
				}
			}
			if (catalog.provider) {
				information("blockProvider", "Block provider", "Project or library providing this block.", String(catalog.provider));
			}
			if (catalog.file) {
				var blockSource = sourceDefinitionForFile(catalog.file, catalog.implementation || "");
				if (blockSource.sourceRelativePath) {
					information("blockSource", "Block source", "Descriptor source for this block.", blockSource.sourceRelativePath);
				}
			}
		}
		if (propertyOrder.length > 0) {
			info.propertyDefinitions = propertyDefinitions;
			info.propertyOrder = propertyOrder;
		}
		return info;
	}

	// A step may set more than its block declares (throw { ..., field: "amount", errors: [...] }): what its source writes
	// is a property of this step as any other, seen and changed in the panel.
	function withWrittenProperties(catalog, node) {
		if (!catalog || !catalog.additionalProperties && catalog.dynamicProperties !== true) return catalog;
		var declared = catalog.props || {};
		var written = Object.keys(node.props || {}).filter(function (name) {
			return name.indexOf("__") !== 0 && !Object.prototype.hasOwnProperty.call(declared, name);
		});
		if (!written.length) return catalog;
		var props = Object.assign({}, declared);
		written.forEach(function (name) {
			var value = node.props[name];
			props[name] = Object.assign({ kind: "template", type: "unknown" }, catalog.additionalProperties || {}, { label: name });
			// a number, a yes or no, or null is typed as such: "3" and "false" would be texts
			if (value === null || /^(number|boolean)$/.test(typeof value)) props[name].valueEncoding = "typed";
		});
		return Object.assign({}, catalog, { props: props });
	}

	function bindNodePropertyPaths(info, node, catalog) {
		if (!node.props) return info;
		var codec = env.sourceAttributeNameCodec();
		var definitions = info.propertyDefinitions || (info.propertyDefinitions = {});
		var order = info.propertyOrder || (info.propertyOrder = []);
		var business = catalog && catalog.props || {};
		var originalDefinitions = Object.assign({}, definitions);
		var originalDefaults = Object.assign({}, info.propertyDefaults || {});
		// Rename as a batch: $$id -> $$$id must not overwrite an existing $$$id.
		Object.keys(business).forEach(function (name) {
			delete definitions[name];
			if (info.propertyDefaults) delete info.propertyDefaults[name];
		});
		info.propertyOrder = order = order.map(function (name) {
			return Object.prototype.hasOwnProperty.call(business, name) ? codec.encode("property", name) : name;
		});
		Object.keys(business).forEach(function (name) {
			var key = codec.encode("property", name);
			var descriptor = definitions[key] = originalDefinitions[name];
			if (info.propertyDefaults && Object.prototype.hasOwnProperty.call(originalDefaults, name)) info.propertyDefaults[key] = originalDefaults[name];
			descriptor.definitionPath = "props." + name;
		});
		var engineFields = env.nodeEngineProperties(node, catalog && catalog.outputs);
		Object.keys(engineFields).forEach(function (name) {
			var key = codec.encode("engine", name);
			definitions[key] = resolvedPropertyDefinition(engineFields[name]);
			definitions[key].definitionPath = name;
			// Business property names never determine engine-field semantics.
			// Capture visibility is declared by outputs.out, independently of props.out.
			order.push(key);
		});
		return info;
	}

	function safeVirtualName(prefix, value) {
		var name = String(value === undefined || value === null || value === "" ? prefix : value)
			.replace(/[^A-Za-z0-9_]/g, "_")
			.replace(/_+/g, "_");
		if (!name) {
			name = prefix || "item";
		}
		if (!name.charAt(0).match(/[A-Za-z_]/)) {
			name = "_" + name;
		}
		return name;
	}

	function virtualIcon(icon) {
		var key = String(icon || "");
		if (Object.prototype.hasOwnProperty.call(virtualIcons, key)) {
			return virtualIcons[key];
		}
		var descriptor = measureFrontendAuthoring("icon.resolve", function () {
			var resolved = {
				icon: icon
			};
			resolveBlockIcon({
				__flowFile: new File(engineDir(), "virtual-icons.js").getAbsolutePath(),
				// Tree icons belong to lib_flow_engine, which carries them.
				__flowIconSaved: true
			}, resolved);
			return resolved;
		});
		virtualIcons[key] = descriptor;
		return descriptor;
	}

	function virtualNode(name, kind, type, path, summary, definition, info, icon) {
		var nodeInfo = info === undefined || info === null ? "" : String(info);
		// Mutation capabilities belong to the projection, not to Studio Java classes.
		var capabilities = {};
		try { capabilities = nodeInfo ? JSON.parse(nodeInfo) : {}; } catch (e) {}
		if (capabilities.deletable === undefined) {
			capabilities.deletable = kind === "node" || kind === "field" || kind === "binding";
		}
		if (icon) {
			var iconInfo = virtualIcon(icon);
			Object.keys(iconInfo).forEach(function (key) {
				capabilities[key] = iconInfo[key];
			});
		}
		detachDefinitions(capabilities);
		nodeInfo = compactPlain(capabilities);
		return {
			name: safeVirtualName(kind || "item", name),
			kind: String(kind || ""),
			type: String(type || ""),
			path: String(path || ""),
			summary: String(summary || name || ""),
			definition: definition === undefined || definition === null ? "" : String(definition),
			info: nodeInfo,
			children: []
		};
	}

	function virtualNodeFromPlain(name, kind, type, path, summary, definition, info, icon) {
		info = info || {};
		if (icon) {
			measureFrontendAuthoring("serialize.icon", function () {
				var iconInfo = virtualIcon(icon);
				Object.keys(iconInfo).forEach(function (key) {
					info[key] = iconInfo[key];
				});
			});
		}
		var compactDefinition = measureFrontendAuthoring("serialize.definition", function () {
			return compactPlain(definition === undefined || definition === null ? {} : definition);
		});
		var compactInfo = measureFrontendAuthoring("serialize.info", function () {
			return compactFrontendAuthoringInfo(info);
		});
		var node = measureFrontendAuthoring("serialize.node", function () {
			return virtualNode(name, kind, type, path, summary, compactDefinition, compactInfo, null);
		});
		return node;
	}

	function detachDefinitions(info, definitionsJson) {
		return env.detachVirtualDefinitions ? env.detachVirtualDefinitions(info, definitionsJson) : info;
	}

	function resolveDefinitions(info) {
		return env.resolveVirtualDefinitions ? env.resolveVirtualDefinitions(info) : info;
	}

	function compactFrontendAuthoringInfo(info) {
		var definitions = info && info.propertyDefinitions;
		var compactDefinitions = definitions && definitions.__flowCompactJson;
		detachDefinitions(info, typeof compactDefinitions === "string" ? compactDefinitions : undefined);
		if (info && info.definitionRef) {
			return compactPlain(info);
		}
		if (typeof compactDefinitions !== "string") {
			return compactPlain(info);
		}
		try {
			var parts = [];
			Object.keys(info).forEach(function (key) {
				var value = key === "propertyDefinitions"
					? compactDefinitions
					: JSON.stringify(info[key]);
				if (value !== undefined) {
					parts.push(JSON.stringify(key) + ":" + value);
				}
			});
			return "{" + parts.join(",") + "}";
		} catch (e) {
			return compactPlain(info);
		}
	}

	function ownedValueInfo(path, writable) {
		return writable === undefined ? null : compact({ sourceMutationPath: path, sourceWritable: writable !== false });
	}

	function addSchemaFields(parent, schema, path, name, writable) {
		if (!schema || typeof schema !== "object" || Object.prototype.toString.call(schema) === "[object Array]") {
			return;
		}
		var folder = virtualNode(name, "schema", name, path, name, compact(schema), ownedValueInfo(path, writable), "mdi:code-json");
		parent.children.push(folder);
		addObjectFields(folder, schema, path, null, writable);
	}

	function addFlowSchema(out, schema, path, name, label, writable) {
		if (!schema || typeof schema !== "object" || Object.keys(schema).length === 0) {
			return;
		}
		var folder = virtualNode(name, "schema", name, path, label, compact(schema),
			ownedValueInfo(path, writable), "mdi:code-json");
		out.push(folder);
		addObjectFields(folder, schema, path, null, writable);
	}

	// The types offered for an input: those a header accepts (native-property-contract.js), less unknown, which any
	// says, and null, which declares nothing a caller can send.
	function flowInputTypes() {
		return env.flowInputTypes().filter(function (type) { return type !== "unknown" && type !== "null"; });
	}

	function flowInputCreationDescriptors() {
		return [{ id: "flow.input.create", label: "Add input", name: "input", kind: "input", type: "string",
			traits: ["flow.input"], value: { type: "string" }, icon: "mdi:variable", category: "Flow inputs",
			description: "Adds an input to this Flow. Its name, type, default value and whether it is required are set in its properties." }];
	}

	// The properties of an input are those of its declaration in the header: the Properties of its node write them
	// (setInputProperty), and the keys they do not show (items, properties, enum...) stay below as they are written.
	var FLOW_INPUT_PROPERTIES = ["name", "type", "default", "required", "description"];

	function flowInputNode(name, declaration, path, writable) {
		var input = declaration && typeof declaration === "object" && !Array.isArray(declaration) ? declaration : {};
		var type = typeof input.type === "string" ? input.type : "", types = flowInputTypes();
		if (type && types.indexOf(type) < 0) types.push(type);
		// the default value is typed as the input: a text as it is typed, true or false, else a JSON value
		var defaultValue = type === "string" ? { kind: "text", type: "string" }
			: type === "boolean" ? { kind: "boolean", type: "boolean", defaultValue: false } : { kind: "literal" };
		var definitions = {
			name: propertyDefinition("Name", "", "Name of the input: the Flow reads it as input." + name
				+ " and callers send it under this name.", { kind: "text", type: "string", defaultValue: name }),
			type: propertyDefinition("Type", "", "Type of the input: the value received is converted to it, and refused when it cannot be.",
				{ kind: "text", type: "string", "enum": types }),
			"default": propertyDefinition("Default value", "", "Value of the input when the caller sends none. Empty: no default value.",
				defaultValue),
			required: propertyDefinition("Required", "", "A required input without a default value must be sent by the caller.",
				{ kind: "boolean", type: "boolean", defaultValue: false }),
			description: propertyDefinition("Description", "", "What the input is for, shown to the callers of the Flow.",
				{ kind: "text", type: "string" })
		};
		Object.keys(definitions).forEach(function (key) { definitions[key] = resolvedPropertyDefinition(definitions[key]); });
		var summary = name + ": " + (type || "any")
			+ (input["default"] === undefined ? "" : " = " + summaryText(JSON.stringify(input["default"]), 40))
			+ (input.required === true ? ", required" : "");
		var node = virtualNodeFromPlain(name, "input", type || "any", path, summary, input, {
			sourceMutationPath: path, sourceWritable: writable !== false, sourceMutationOp: "setInputProperty",
			deletable: true, renameValue: String(name), renameMutation: { op: "setInputProperty", path: path + ".name" },
			traits: ["flow.input"], slots: {},
			propertyDefinitions: definitions, propertyOrder: FLOW_INPUT_PROPERTIES
		}, "mdi:variable");
		addObjectFields(node, input, path, function (fieldPath, key) {
			return fieldPath !== path + "." + key || FLOW_INPUT_PROPERTIES.indexOf(key) < 0;
		}, writable);
		return node;
	}

	// The inputs of a Flow in the order of its header, under a node that takes a new one.
	function addFlowInputs(out, inputs, path, writable) {
		inputs = inputs && typeof inputs === "object" && !Array.isArray(inputs) ? inputs : {};
		var folder = virtualNodeFromPlain("inputs", "schema", "inputs", path, "Inputs", inputs, {
			sourceMutationPath: path, sourceWritable: writable !== false,
			traits: ["flow.inputs"],
			slots: { entries: { label: "Inputs", accepts: ["flow.input"], sourceMutationPath: path, sourceWritable: writable !== false } },
			creationDescriptors: flowInputCreationDescriptors()
		}, "mdi:code-json");
		out.push(folder);
		Object.keys(inputs).forEach(function (name) {
			folder.children.push(flowInputNode(name, inputs[name], path + "." + name, writable));
		});
	}

	function addObjectFields(parent, object, path, filter, writable) {
		Object.keys(object || {}).sort().forEach(function (key) {
			var value = object[key];
			var fieldPath = path + "." + key;
			if (filter && filter(fieldPath, key, value) === false) {
				return;
			}
			if (value && typeof value === "object" && Object.prototype.toString.call(value) !== "[object Array]") {
				var folder = virtualNode(key, "object", key, fieldPath, key, compact(value), ownedValueInfo(fieldPath, writable), "mdi:cube-outline");
				parent.children.push(folder);
				addObjectFields(folder, value, fieldPath, filter, writable);
			} else {
				parent.children.push(virtualNode(key, "field", value, fieldPath, key + ": " + String(value), compact(value), ownedValueInfo(fieldPath, writable), "mdi:variable"));
			}
		});
	}

	function addContracts(out, contracts, path, writable) {
		if (!contracts || typeof contracts !== "object" || Object.keys(contracts).length === 0) {
			return;
		}
		var folder = virtualNode("contracts", "folder", "contracts", path, "Contracts", compact(contracts),
				ownedValueInfo(path, writable), "mdi:file-sign");
		out.push(folder);
		Object.keys(contracts).sort().forEach(function (name) {
			var contract = contracts[name] || {};
			var contractObject = virtualNode("contract_" + name, "contract", name, path + "." + name, name, compact(contract), ownedValueInfo(path + "." + name, writable), "mdi:file-sign");
			folder.children.push(contractObject);
			addSchemaFields(contractObject, contract.input, path + "." + name + ".input", "input", writable);
			addSchemaFields(contractObject, contract.output, path + "." + name + ".output", "output", writable);
			if (contract.defaultImplementation !== undefined && contract.defaultImplementation !== null) {
				var implementation = String(contract.defaultImplementation);
				contractObject.children.push(virtualNode("defaultImplementation", "binding", implementation,
					path + "." + name + ".defaultImplementation", "default -> " + implementation, implementation,
					ownedValueInfo(path + "." + name + ".defaultImplementation", writable), "mdi:link-variant"));
			}
		});
	}

	function addBindings(out, bindings, path, writable) {
		if (!bindings || typeof bindings !== "object" || Object.keys(bindings).length === 0) {
			return;
		}
		var folder = virtualNode("bindings", "folder", "bindings", path, "Bindings", compact(bindings),
			ownedValueInfo(path, writable), "mdi:link-variant");
		out.push(folder);
		Object.keys(bindings).sort().forEach(function (contract) {
			var implementation = bindings[contract];
			folder.children.push(virtualNode("binding_" + contract, "binding", contract, path + "." + contract,
				contract + " -> " + String(implementation), compact(implementation), ownedValueInfo(path + "." + contract, writable), "mdi:link-variant"));
		});
	}

	function flattenConfigVisibility(value, prefix, out) {
		out = out || {};
		if (!value || typeof value !== "object") {
			return out;
		}
		Object.keys(value).forEach(function (key) {
			var child = value[key];
			var childPath = prefix ? prefix + "." + key : key;
			if (typeof child === "string") {
				out[childPath] = String(child).toLowerCase();
			} else if (child && typeof child === "object") {
				if (typeof child.visibility === "string") {
					out[childPath] = String(child.visibility).toLowerCase();
				}
				flattenConfigVisibility(child, childPath, out);
			}
		});
		return out;
	}

	function configVisibility(visibilityMap, fieldPath) {
		// The visibility of a key applies to the common config and to every named configuration alike.
		var relative = String(fieldPath || "");
		var named = /^configs(?:\.[^.]+)?(?:\.|$)/.exec(relative);
		relative = named ? relative.substring(named[0].length) : relative.replace(/^config(?:\.|$)/, "");
		if (!relative) {
			return "public";
		}
		var parts = relative.split(".");
		for (var i = parts.length; i > 0; i--) {
			var key = parts.slice(0, i).join(".");
			if (Object.prototype.hasOwnProperty.call(visibilityMap, key)) {
				return visibilityMap[key] || "public";
			}
		}
		if (relative === "frontbuilder" || relative.indexOf("frontbuilder.") === 0) {
			return "private";
		}
		return "public";
	}

	function configPathVisible(visibilityMap, fieldPath, request) {
		if (request && request.includePrivateConfig === true) {
			return true;
		}
		var visibility = configVisibility(visibilityMap, fieldPath);
		return visibility !== "private" && visibility !== "internal" && visibility !== "hidden";
	}

	function visibleConfigObject(value, path, visibilityMap, request) {
		if (!value || typeof value !== "object" || Object.prototype.toString.call(value) === "[object Array]") {
			return value;
		}
		var out = {};
		Object.keys(value).sort().forEach(function (key) {
			var fieldPath = path + "." + key;
			if (!configPathVisible(visibilityMap, fieldPath, request)) {
				return;
			}
			var visibleValue = visibleConfigObject(value[key], fieldPath, visibilityMap, request);
			if (visibleValue && typeof visibleValue === "object" && Object.prototype.toString.call(visibleValue) !== "[object Array]" &&
					Object.keys(visibleValue).length === 0 && Object.keys(value[key]).length > 0) {
				// Hide containers emptied by visibility filtering, not newly created empty objects.
				return;
			}
			out[key] = visibleValue;
		});
		return out;
	}

	function replaceVisibleConfigObject(current, replacement, path, visibilityMap) {
		current = current && typeof current === "object" && Object.prototype.toString.call(current) !== "[object Array]"
			? current : {};
		replacement = replacement && typeof replacement === "object"
			&& Object.prototype.toString.call(replacement) !== "[object Array]" ? replacement : {};
		Object.keys(current).forEach(function (key) {
			var fieldPath = path + "." + key;
			if (configPathVisible(visibilityMap, fieldPath, {})
					&& !Object.prototype.hasOwnProperty.call(replacement, key)) {
				delete current[key];
			}
		});
		Object.keys(replacement).forEach(function (key) {
			var fieldPath = path + "." + key;
			if (!configPathVisible(visibilityMap, fieldPath, {})) {
				return;
			}
			var replacementValue = replacement[key];
			if (replacementValue && typeof replacementValue === "object"
					&& Object.prototype.toString.call(replacementValue) !== "[object Array]") {
				current[key] = replaceVisibleConfigObject(current[key], replacementValue, fieldPath, visibilityMap);
			} else {
				current[key] = cloneMutationValue(replacementValue);
			}
		});
		return current;
	}

	function configScalarDefinition(name, value) {
		var type = typeof value;
		var label = /(?:url|uri|endpoint)$/i.test(String(name || "")) ? "Service URL" : "Value";
		var description = label === "Service URL"
			? "Project service endpoint. Use this configuration from Flow expressions as config.*."
			: "Project configuration value. It is available to backend Flow editors and source pickers as config.*.";
		if (type === "boolean") {
			return propertyDefinition(label, "Configuration", description, { kind: "boolean", type: "boolean" });
		}
		if (type === "number") {
			return propertyDefinition(label, "Configuration", description, { kind: "literal", type: "number" });
		}
		if (value === null) {
			return propertyDefinition(label, "Configuration", description, { kind: "literal", type: "null" });
		}
		if (Object.prototype.toString.call(value) === "[object Array]") {
			return propertyDefinition(label, "Configuration", description, { kind: "literal", type: "array" });
		}
		return propertyDefinition(label, "Configuration", description, { kind: "text", type: "string" });
	}

	function configCreationDescriptors() {
		return [
			{ id: "config.create.group", label: "Add configuration group", name: "group", kind: "object", type: "config",
				traits: ["config.group"], value: {}, icon: "mdi:cube-outline", category: "Flow configuration",
				description: "Adds a named configuration group. Groups can contain other groups and settings." },
			{ id: "config.create.value", label: "Add setting", name: "setting", kind: "field", type: "config",
				traits: ["config.value"], value: "", icon: "mdi:variable", category: "Flow configuration",
				description: "Adds an editable setting to this configuration group." }
		];
	}

	function configContainerInfo(path, root, writable) {
		return {
			traits: [root ? "config.root" : "config.group"],
			slots: { entries: { label: "Configuration", accepts: root ? ["config.group"] : ["config.group", "config.value"],
				sourceMutationPath: path, sourceWritable: writable !== false } },
			creationDescriptors: configCreationDescriptors()
		};
	}

	function configNodeInfo(name, value, path, writable) {
		var info = {
			sourceMutationPath: path,
			sourceWritable: writable !== false,
			deletable: true,
			renameValue: String(name),
			renameMutation: { op: "renameKey", path: path }
		};
		if (!value || typeof value !== "object" || Object.prototype.toString.call(value) === "[object Array]") {
			info.traits = ["config.value"];
			info.slots = {};
			info.propertyDefinitions = {
				"#flow_value": resolvedPropertyDefinition(configScalarDefinition(name, value))
			};
			info.propertyOrder = ["#flow_value"];
		} else {
			Object.assign(info, configContainerInfo(path, false, writable));
		}
		return info;
	}

	function addConfigFields(parent, object, path, writable) {
		Object.keys(object || {}).sort().forEach(function (key) {
			var value = object[key];
			var fieldPath = path + "." + key;
			if (value && typeof value === "object" && Object.prototype.toString.call(value) !== "[object Array]") {
				var folder = virtualNodeFromPlain(key, "object", "config", fieldPath, key, value,
					configNodeInfo(key, value, fieldPath, writable), "mdi:cube-outline");
				parent.children.push(folder);
				addConfigFields(folder, value, fieldPath, writable);
			} else {
				parent.children.push(virtualNodeFromPlain(key, "field", "config", fieldPath,
					key + ": " + (Array.isArray(value) ? JSON.stringify(value) : String(value)), value, configNodeInfo(key, value, fieldPath, writable), "mdi:variable"));
			}
		});
	}

	function addConfig(out, config, path, visibility, request, presentation) {
		presentation = presentation || {};
		config = config && typeof config === "object" ? config : {};
		var visibilityMap = flattenConfigVisibility(visibility || {});
		var visibleConfig = visibleConfigObject(config, path, visibilityMap, request);
		var writable = !request || request.sourceWritable !== false && request.readOnly !== true && request.readOnlyReference !== true;
		var info = Object.assign(configContainerInfo(path, presentation.collection !== false, writable), {
			sourceMutationPath: path,
			sourceWritable: writable,
			sourceMutationOp: presentation.mutationOp || "replaceVisibleConfig"
		});
		if (presentation.creationDescriptors) info.creationDescriptors = presentation.creationDescriptors;
		if (presentation.description) info.description = presentation.description;
		var folder = virtualNodeFromPlain(presentation.name || "config", "scope", "config", path,
			presentation.label || "Config", visibleConfig, info, "mdi:cog-outline");
		out.push(folder);
		addConfigFields(folder, visibleConfig, path, writable);
	}

	function configurationNameSet(definition) {
		var names = Object.create(null), configs = definition && definition.configs;
		if (configs && typeof configs === "object") Object.keys(configs).forEach(function (name) { names[name] = true; });
		return names;
	}

	// Read-only: the configuration the runtime gives this Flow, with the origin of each value.
	function addEffectiveConfig(out, trace, request, definition) {
		var description = "Read-only: what this Flow receives at run time, merged value by value: its Flow defaults, the configuration "
			+ "inherited from lib_flow_engine and the referenced projects (in reference order), the project default with the named "
			+ "configurations of its tags (the last one wins), then the call config. Inherited branches the Flow does not read are not listed.";
		var result;
		try { result = trace(request, definition); }
		catch (e) { description = "The effective configuration cannot be computed: " + String(e && e.message || e); }
		if (result) {
			// Inherited branches matter only when the Flow reads them: a library may ship hundreds of settings.
			var used = Object.create(null);
			(result.used || []).forEach(function (key) { used[key] = true; });
			var shownConfig = {};
			Object.keys(result.config || {}).forEach(function (key) {
				var inheritedOnly = Object.keys(result.sources || {}).every(function (path) {
					return !(path === key || path.indexOf(key + ".") === 0) || String(result.sources[path]).indexOf("parent ") === 0;
				});
				if (!inheritedOnly || used[key]) shownConfig[key] = result.config[key];
			});
			result = Object.assign({}, result, { config: shownConfig });
		}
		// A Flow without any configuration keeps its tree unchanged; an error stays visible.
		if (result && !Object.keys(result.config || {}).some(function (key) { return key !== "bindings" && key !== "binding"; })) return;
		var folder = virtualNodeFromPlain("effectiveConfig", "scope", "config", "effectiveConfig", "Effective configuration", {},
			{ sourceWritable: false, deletable: false, readOnly: true, traits: [], slots: {}, description: description }, "mdi:cog-sync-outline");
		out.push(folder);
		if (!result) return;
		var visibilityMap = flattenConfigVisibility(result.visibility || {});
		(function add(parent, value, path) {
			Object.keys(value || {}).sort().forEach(function (key) {
				if (!path && (key === "bindings" || key === "binding")) return;
				var fieldPath = path ? path + "." + key : key, item = value[key];
				var hidden = !configPathVisible(visibilityMap, "config." + fieldPath, request);
				if (!hidden && item && typeof item === "object" && Object.prototype.toString.call(item) !== "[object Array]" && Object.keys(item).length) {
					var group = virtualNodeFromPlain(key, "object", "config", "effectiveConfig." + fieldPath, key, {},
						{ sourceWritable: false, deletable: false, readOnly: true, traits: [], slots: {} }, "mdi:cube-outline");
					parent.children.push(group);
					add(group, item, fieldPath);
					return;
				}
				var origin = result.sources[fieldPath] || "global";
				var shown = hidden ? "(private)" : typeof item === "string" ? item : JSON.stringify(item);
				var plain = { value: shown, origin: origin };
				var info = sourceObjectInfo(Object.assign({ sourceWritable: false, deletable: false, readOnly: true, traits: [], slots: {},
					description: "From " + origin }, plain), {
					value: propertyDefinition("Value", "Information", "Effective value at run time.", { readOnly: true, kind: "text", type: "string" }),
					origin: propertyDefinition("Origin", "Information", "Flow default, default, the named configuration and its tag, or the call config.",
						{ readOnly: true, kind: "text", type: "string" })
				}, ["value", "origin"]);
				parent.children.push(virtualNodeFromPlain(key, "field", "config", "effectiveConfig." + fieldPath,
					key + ": " + shown + " (" + origin + ")", plain, info, "mdi:variable"));
			});
		})(folder, result.config, "");
	}

	function addEngineMetadata(out, engine, path) {
		engine = engine || {};
		var definition = {
			version: engine.version || 1,
			engineQName: String(engine.engineQName || "")
		};
		var info = sourceObjectInfo(definition, {
			version: propertyDefinition("Version", "Information", "Flow engine config version.", {
				readOnly: true,
				kind: "number",
				type: "number"
			}),
			engineQName: propertyDefinition("Engine QName", "Information", "Convertigo FlowEngine object used by this project.", {
				readOnly: true,
				kind: "text",
				type: "string"
			})
		}, ["version", "engineQName"]);
		out.push(virtualNode("engine", "engine", "engine", path,
			definition.engineQName || "Flow engine", compact(definition), compact(info), "mdi:state-machine"));
	}

	function frontbuilderSettings(config) {
		var root = config && config.frontbuilder;
		if (!root || typeof root !== "object") {
			return [];
		}
		return Object.keys(root).sort().map(function (key) {
			var settings = root[key];
			if (!settings || typeof settings !== "object") {
				settings = {};
			}
			return {
				name: key,
				settings: settings
			};
		});
	}

	function frontendModelFile(modelPath) {
		var root = projectDir();
		var path = String(modelPath || "").trim();
		if (!root || !path) {
			return null;
		}
		var rootPath = root.toPath().toAbsolutePath().normalize();
		var file = new File(path);
		var filePath = (file.isAbsolute() ? file.toPath() : rootPath.resolve(path))
				.toAbsolutePath().normalize();
		if (!filePath.startsWith(rootPath)) {
			return null;
		}
		return filePath.toFile();
	}

	function frontendDraftForFile(request, file) {
		if (!file) {
			return null;
		}
		if (env.sourceView) return env.sourceView(request).draft(file);
		var drafts = request && request.frontendSourceDrafts || {};
		if (!drafts || typeof drafts !== "object") {
			return null;
		}
		var keys = Object.keys(drafts);
		if (!keys.length) {
			return null;
		}
		var absoluteKey = String(file.toPath().toAbsolutePath().normalize());
		if (Object.prototype.hasOwnProperty.call(drafts, absoluteKey)) {
			return String(drafts[absoluteKey]);
		}
		return null;
	}

	function frontendModelSource(request, file) {
		if (env.sourceView) return env.sourceView(request).read(file);
		var draft = frontendDraftForFile(request, file);
		return draft === null ? String(FileUtils.readFileToString(file, "UTF-8")) : draft;
	}

	function frontendModelDirty(request, file) {
		return frontendDraftForFile(request, file) !== null;
	}

	function isFlowSvelteModel(file) {
		return file && String(file.getName()).endsWith(".flow.svelte");
	}

	// The document of a .flow.svelte model as its provider describes it. Read without its bindings, it is the one its
	// cache holds: to be read only.
	function frontendDescribedModel(request, file, source, settings) {
		var documentRequest = {
			sourceFile: String(file.getAbsolutePath()),
			source: source,
			projectDir: projectDir() ? String(projectDir().getAbsolutePath()) : "",
			resourceRoot: settings && settings.resourceRoot || "",
			engineSource: request && request.engineSource || "",
			drafts: request && request.frontendSourceDrafts || {},
			sourceRemovals: request && request.sourceRemovals || [],
			property: request && request.property || "",
			sourceId: request && request.sourceId || "",
			bindingTargetPath: request && request.bindingTargetPath || "",
			bindingTargetSource: request && request.bindingTargetSource || "",
			sourceTree: request && request.sourceTree === true,
			includeBindings: request && request.includeBindings !== false
		};
		performanceMark("frontend.model.documentRequest");
		var described = describeFrontendDocument(documentRequest);
		if (!described || !described.model) {
			throw new Error("Frontend document service did not return a model for " + String(file.getAbsolutePath()));
		}
		return described;
	}

	// What the targets of the calls of a described model say now: their accessibility, their existence, their inputs.
	// Each target is looked up once (contractOf), however many pages call it.
	function frontendCallDiagnostics(described, request, file, contractOf) {
		contractOf = contractOf || callContracts(request);
		var diagnostics = [];
		(described.tree && described.tree.children || []).forEach(function (root) {
			flowSvelteCallContractDiagnostics(root, request, contractOf).forEach(function (diagnostic) {
				diagnostics.push(diagnostic);
			});
		});
		var reportedCalls = {};
		diagnostics.forEach(function (diagnostic) {
			if (diagnostic.code === "FRONTEND_CALLSEQUENCE_PRIVATE") {
				reportedCalls[contractOf.targetKey(diagnostic.requestable)] = true;
			}
		});
		return diagnostics.concat(frontendPrivateCallDiagnostics(described.model.backendCalls, request,
			String(file.getAbsolutePath()), reportedCalls, contractOf));
	}

	function frontendModelDocument(request, file, settings) {
		performanceMark("frontend.model.beforeSource");
		var source = frontendModelSource(request, file);
		performanceMark("frontend.model.source");
		if (isFlowSvelteModel(file)) {
			var described = frontendDescribedModel(request, file, source, settings);
			// What the requestables say now (their accessibility, the inputs of a Flow, the schema of its result) is told
			// on this description only. Without binding sources the document is the one the caches keep: it is copied
			// first, or a diagnostic or a proposal written on it would outlive the header it was read from, and a call
			// would stay private after its target is opened.
			if (request && request.includeBindings === false) {
				described = Object.assign({}, described, {
					tree: JSON.parse(JSON.stringify(described.tree || {})),
					diagnostics: (described.diagnostics || []).slice(0)
				});
			}
			var diagnostics = mergeFrontendDiagnostics(described.diagnostics, frontendCallDiagnostics(described, request, file));
			tellFrontendNodeDiagnostics(described.tree && described.tree.children, diagnostics);
			return normalizeTree(Object.assign({}, described, {
				diagnostics: diagnostics
			}));
		}
		return {
			model: normalizeTree(JSON.parse(source))
		};
	}

	function frontendModelObject(request, file, settings) {
		return normalizeTree(frontendModelDocument(request, file, settings).model);
	}

	function lowerFirst(value) {
		value = String(value || "");
		return value ? value.charAt(0).toLowerCase() + value.substring(1) : value;
	}

	function titleFromCamel(value) {
		value = String(value || "").replace(/[_-]+/g, " ");
		value = value.replace(/([a-z0-9])([A-Z])/g, "$1 $2");
		return value ? value.charAt(0).toUpperCase() + value.substring(1) : "Node";
	}

	function frontendSourceInfo(file, kind, mutationPath, request) {
		var sourcePath = file ? String(file.getAbsolutePath()) : "";
		var sourceDirty = frontendModelDirty(request, file);
		var cacheKey = sourcePath + "|" + String(kind || "frontend-model") + "|" + sourceDirty;
		var cached = frontendSourceInfoCache[cacheKey];
		if (!cached) {
			cached = sourceDefinitionForFile(sourcePath, kind || "frontend-model");
			cached.frontendModel = true;
			cached.sourceDirty = sourceDirty;
			frontendSourceInfoCache[cacheKey] = cached;
		}
		var source = {};
		Object.keys(cached).forEach(function (key) {
			source[key] = cached[key];
		});
		source.sourceMutationPath = mutationPath || "";
		if (request && (request.sourceWritable === false || request.readOnly === true || request.readOnlyReference === true)) {
			source.sourceWritable = false;
			source.readOnly = true;
			source.readOnlyReference = request.readOnlyReference === true;
		}
		return source;
	}

	// How a project tree shows a category: under its project, with a label, an icon and whether it opens at first there.
	// A node that holds such a category says it with "holds". Paths and parents do not change.
	function displayed(node, display) {
		node.info = compact(Object.assign(JSON.parse(node.info || "{}"), { display: display }));
		return node;
	}

	function addFrontendModels(out, config, path, request, blocks) {
		var builders = frontbuilderSettings(config);
		var folder = virtualNode("frontends", "folder", "frontends", path,
			"Frontends", compact({ count: builders.length }), null, "mdi:monitor-dashboard");
		out.push(folder);
		builders.forEach(function (entry) {
			addFrontendBuilder(folder, entry.name, entry.settings, path + "." + safeVirtualName("builder", entry.name), request, blocks);
			var builder = folder.children[folder.children.length - 1];
			// pages that cannot be read are told where they are looked for
			builder.children.filter(function (node) { return node.kind === "frontendRoutes" || node.kind === "error"; }).forEach(function (pages) {
				var unread = pages.kind === "error";
				displayed(pages, { under: "project", label: (builders.length > 1 ? "Pages of " + entry.name : "Pages") + (unread ? " (cannot be read)" : ""),
					icon: unread ? "mdi:alert-outline" : "mdi:routes", open: false });
				displayed(builder, { holds: true });
				displayed(folder, { holds: true });
			});
		});
	}

	function addFrontendBuilder(parent, name, settings, path, request, blocks) {
		settings = settings || {};
		performanceMark("frontend.model.beforeResolve");
		var modelFile = frontendModelFile(settings.modelPath);
		performanceMark("frontend.model.resolve");
		var definition = {
			id: name,
			target: settings.target || "",
			modelPath: settings.modelPath || "",
			privateDir: settings.privateDir || "",
			buildOutput: settings.buildOutput || "",
			resourceRoot: settings.resourceRoot || ""
		};
		var sourceInfo = frontendSourceInfo(modelFile, "frontend-model", "", request);
		performanceMark("frontend.model.sourceInfo");
		var builder = virtualNode("builder_" + name, "frontendBuilder", name, path,
			name === "svelte" ? "Svelte builder" : name + " builder", compact(definition),
			compact(sourceObjectInfo(sourceInfo, frontendBuilderPropertyDefinitions(),
				["id", "target", "modelPath", "privateDir", "buildOutput", "resourceRoot", "sourceRelativePath", "sourceWritable", "sourceDirty"])),
			"mdi:application-braces-outline");
		parent.children.push(builder);
		if (settings.modelPath) {
			builder.children.push(virtualNode("sourceModel", "frontendSource", "model", path + ".source",
				"Source model", compact({
					path: settings.modelPath,
					dirty: frontendModelDirty(request, modelFile)
				}), compact(sourceObjectInfo(sourceInfo, frontendSourcePropertyDefinitions(),
					["sourceRelativePath", "sourceWritable", "sourceDirty"])), "mdi:file-code-outline"));
		}
		var librarySummary = request.includeFrontendCatalog === false && !settings.modelPath;
		var catalogNode = request.includeFrontendCatalog === false && !librarySummary
			? null
			: addFrontendBlockCatalog(builder, name, settings, path, request, blocks, librarySummary);
		performanceMark("frontend.model.catalog");
		if (!settings.modelPath) {
			return;
		}
		if (!modelFile || !(env.sourceView ? env.sourceView(request).isFile(modelFile) : modelFile.isFile())) {
			builder.children.push(virtualNode("missingModel", "error", "frontendModel", path + ".model",
				"Missing model: " + String(settings.modelPath || ""), compact(definition), null, "mdi:alert-outline"));
			return;
		}
		try {
			var document = frontendModelDocument(request, modelFile, settings);
			performanceMark("frontend.model.document");
			var model = normalizeTree(document.model);
			performanceMark("frontend.model.normalize");
			builder.__authoringDescriptors = document.descriptors || [];
			builder.diagnostics = document.diagnostics || [];
			builder.definition = compact(Object.assign(definition, {
				appId: model.app && model.app.id || "",
				title: model.app && model.app.title || "",
				modelVersion: model.version || "",
				dirty: frontendModelDirty(request, modelFile)
			}));
			if (document.tree && document.tree.children) {
				projectingPage(document, request, function () {
					addFrontendAuthoringTree(builder, document.tree, path, modelFile, request);
					performanceMark("frontend.model.authoringTree");
					if (catalogNode) {
						addFrontendAuthoringCatalogMirror(catalogNode, document.tree, path + ".catalog.authoring", modelFile, request);
						performanceMark("frontend.model.catalogMirror");
					}
				});
			} else {
				addFrontendModelTree(builder, model, path + ".model", modelFile);
				performanceMark("frontend.model.modelTree");
			}
		} catch (e) {
			var told = String(e && e.message || e), failed = virtualNode("modelError", "error", "frontendModel", path + ".model",
				"Invalid model: " + told, compact({ error: told }), null, "mdi:alert-outline");
			failed.diagnostics = [{ severity: "error", code: "FRONTEND_MODEL_INVALID", path: path + ".model", message: "The pages cannot be read: " + told,
				hint: "Correct the file it names, then refresh the project." }];
			builder.children.push(failed);
		}
	}

	function frontendBuilderPropertyDefinitions() {
		return {
			id: propertyDefinition("Builder", "Base properties", "Frontend builder family.", { readOnly: true }),
			target: propertyDefinition("Target", "Base properties", "Frontend target runtime.", { readOnly: true }),
			modelPath: propertyDefinition("Model path", "Base properties", "Project-relative frontend model source.", { readOnly: true, hidden: true }),
			privateDir: propertyDefinition("Private dir", "Build", "Generated source directory.", { readOnly: true }),
			buildOutput: propertyDefinition("Build output", "Build", "Production output directory.", { readOnly: true }),
			resourceRoot: propertyDefinition("Resource root", "Build", "Builder resource directory.", { readOnly: true }),
			sourceRelativePath: propertyDefinition("Relative path", "Information", "Project-relative model source.", { readOnly: true }),
			sourceWritable: propertyDefinition("Writable", "Information", "Whether this model can be edited from this project.", { readOnly: true }),
			sourceDirty: propertyDefinition("Dirty", "Information", "Whether this source has a live draft.", { readOnly: true })
		};
	}

	function frontendSourcePropertyDefinitions() {
		return {
			sourceRelativePath: propertyDefinition("Relative path", "Information", "Project-relative model source.", { readOnly: true }),
			sourceWritable: propertyDefinition("Writable", "Information", "Whether this model can be edited from this project.", { readOnly: true }),
			sourceDirty: propertyDefinition("Dirty", "Information", "Whether this source has a live draft.", { readOnly: true })
		};
	}

	function addFrontendBlockCatalog(parent, name, settings, path, request, flowBlocks, summaryOnly) {
		var blocks = (frontendBlocksForSettings(name, settings) || [])
			.concat(frontendPortableBlockDescriptors(flowBlocks));
		var createDescriptors = frontendCreateDescriptorsForSettings(name, settings) || [];
		if (blocks.length === 0 && createDescriptors.length === 0) {
			return null;
		}
		var catalog = virtualNode("catalog", "folder", "frontendBlockCatalog", path + ".catalog",
			summaryOnly ? "Library" : "Catalog", compact({
				count: blocks.length
			}), null, "mdi:library-shelves");
		parent.children.push(catalog);
		var providers = {};
		blocks.forEach(function (block) {
			var provider = frontendCatalogProvider(block);
			if (!providers[provider]) {
				providers[provider] = [];
			}
			providers[provider].push(block);
		});
		var projectProvider = currentFrontendProjectProvider();
		if (!providers[projectProvider]) {
			providers[projectProvider] = [];
		}
		Object.keys(providers).sort(function (a, b) {
			if (a === projectProvider) {
				return -1;
			}
			if (b === projectProvider) {
				return 1;
			}
			return a.localeCompare(b);
		}).forEach(function (provider) {
			addFrontendProviderCatalog(catalog, name, projectProvider, provider, providers[provider],
				path + ".catalog." + safeVirtualName("provider", provider), settings, request, summaryOnly);
		});
		return catalog;
	}

	function currentFrontendProjectProvider() {
		var dir = projectDir ? projectDir() : null;
		return dir && typeof env.projectNameForRoot === "function"
			? String(env.projectNameForRoot(dir) || "project")
			: dir ? String(dir.getName()) : "project";
	}

	function frontendCatalogProvider(block) {
		return String(block && block.provider || "project") || "project";
	}

	function frontendCatalogNamespace(block) {
		return String(block && block.namespace || "_root") || "_root";
	}

	// The frontend blocks among the loaded ones, described once per loaded block set and kept
	// with it (not enumerable) instead of describing every block on each palette or tree. The
	// signature follows the names and the placeholders a loader materializes.
	function frontendPortableBlockDescriptors(blocks) {
		var names = Object.keys(blocks || {}).sort();
		var signature = names.map(function (name) {
			return blocks[name] && blocks[name].__flowScriptPlaceholder === true ? name + "?" : name;
		}).join("\n");
		var memo = blocks && blocks.__frontendPortableDescriptors;
		if (memo && memo.signature === signature) {
			return JSON.parse(memo.json);
		}
		var out = describeFrontendPortableBlocks(blocks, names);
		if (blocks && Object.isExtensible(blocks)) {
			try {
				Object.defineProperty(blocks, "__frontendPortableDescriptors", {
					value: { signature: signature, json: JSON.stringify(out) },
					configurable: true,
					writable: true,
					enumerable: false
				});
			} catch (ignored) {
			}
		}
		return out;
	}

	function describeFrontendPortableBlocks(blocks, names) {
		var out = [];
		var seen = {};
		names.forEach(function (name) {
			var block = blocks[name];
			if (!block) {
				return;
			}
			var descriptor;
			try {
				descriptor = normalizeTree(blockDescriptor(block) || {});
			} catch (e) {
				return;
			}
			var targets = frontendArray(descriptor.targets);
			var frontend = descriptor.implementations && descriptor.implementations.frontend || {};
			var blockId = String(descriptor.blockId || name || "");
			if (!blockId || targets.indexOf("frontend") < 0 || !frontend.file ||
					descriptor.visibility === "private" || seen[blockId]) {
				return;
			}
			seen[blockId] = true;
			var properties = {};
			var insert = {
				id: String(descriptor.localName || blockId.split(".").pop() || "result"),
				kind: "portableBlock",
				tag: frontendPortableBlockTag(blockId),
				block: blockId,
				target: String(descriptor.localName || blockId.split(".").pop() || "result") + "Result"
			};
			Object.keys(descriptor.props || {}).forEach(function (propertyName) {
				var definition = normalizeTree(descriptor.props[propertyName] || {});
				if (frontendArray(frontend.capabilities).indexOf("collections") < 0 && (definition.mode === "write" ||
						definition.kind === "path" && definition.mode !== "read")) {
					return;
				}
				properties[propertyName] = Object.assign({}, definition, {
					kind: definition.mode === "write" || definition.kind === "schema" ? definition.kind : "binding",
					type: String(definition.type || (definition.kind === "path" ? "string" : "unknown"))
				});
				// local.items is a variable of a Flow: in a page it would be a text, refused where a list is expected
				if (definition.mode !== "write" && /^(local|input|config)\./.test(String(definition["default"]))) {
					delete properties[propertyName]["default"];
					return;
				}
				if (definition["default"] !== undefined) {
					insert[propertyName] = definition.mode === "write" || definition.kind === "schema" ? definition["default"] : {
						mode: "literal",
						value: definition["default"]
					};
				}
			});
			var implementationFile = frontendPortableImplementationFile(descriptor);
			out.push({
				id: "flow.block." + blockId,
				name: descriptor.localName || titleFromCamel(blockId.split(".").pop()),
				localName: descriptor.localName || blockId.split(".").pop(),
				namespace: descriptor.namespace || blockId.split(".").slice(0, -1).join("."),
				label: descriptor.label || titleFromCamel(descriptor.localName || blockId.split(".").pop()),
				category: "Flow / " + titleFromCamel(descriptor.namespace || blockId.split(".")[0] || "Blocks"),
				kind: "frontendActionBlockDefinition",
				tag: insert.tag,
				targetKinds: ["frontendEventBlock"],
				acceptedPositions: ["inside"],
				traits: ["ui.action"],
				slots: {},
				description: descriptor.description || "",
				icon: descriptor.icon || "mdi:puzzle-plus-outline",
				insert: insert,
				defaults: insert,
				// The result of the block goes to its Output ($$out), an engine attribute: no target property.
				properties: Object.assign({
					id: { label: "Id", type: "string" }
				}, properties),
				implementation: {
					block: blockId,
					file: implementationFile
				},
				implementations: {
					frontend: {
						runtime: String(frontend.runtime || "browser"),
						kind: "flow-svelte-authoring",
						block: blockId,
						file: implementationFile
					}
				},
				provider: descriptor.provider || descriptor.origin || "project",
				visibility: descriptor.visibility || "public",
				file: implementationFile,
				sourcePath: implementationFile,
				targets: targets,
				effects: descriptor.effects || [],
				resultSchema: frontendPortableResultSchema(descriptor.outputs || descriptor.output || {})
			});
		});
		return out;
	}

	function frontendPortableBlockTag(blockId) {
		return String(blockId || "").split(/[^A-Za-z0-9]+/).filter(function (part) {
			return !!part;
		}).map(function (part) {
			return part.charAt(0).toUpperCase() + part.substring(1);
		}).join("") || "FlowBlock";
	}

	function frontendPortableImplementationFile(descriptor) {
		var frontend = descriptor && descriptor.implementations && descriptor.implementations.frontend || {};
		if (!descriptor || !descriptor.file || !frontend.file) {
			return "";
		}
		try {
			return String(new File(new File(String(descriptor.file)).getParentFile(), String(frontend.file))
				.getCanonicalPath());
		} catch (e) {
			return "";
		}
	}

	function frontendPortableResultSchema(outputs) {
		outputs = normalizeTree(outputs || {});
		var names = Object.keys(outputs);
		if (names.length === 1 && names[0] === "out") {
			return normalizeTree(outputs.out || {});
		}
		var properties = {};
		names.forEach(function (name) {
			properties[name] = normalizeTree(outputs[name] || {});
		});
		return {
			type: "object",
			properties: properties
		};
	}

	function addFrontendProviderCatalog(parent, name, projectProvider, provider, blocks, path, settings, request, summaryOnly) {
		var writable = provider === projectProvider;
		var definition = {
			provider: provider,
			count: blocks.length,
			sourceWritable: writable
		};
		var info = sourceObjectInfo(definition, frontendCatalogProviderPropertyDefinitions(), ["provider", "count", "sourceWritable"]);
		var providerNode = virtualNode("provider_" + safeVirtualName("provider", provider), "folder", "frontendBlockProvider",
			path, provider, compact(definition), compact(info), writable ? "mdi:folder-account-outline" : "mdi:package-variant-closed");
		parent.children.push(providerNode);
		var namespaces = {};
		blocks.forEach(function (block) {
			var namespace = frontendCatalogNamespace(block);
			if (!namespaces[namespace]) {
				namespaces[namespace] = [];
			}
			namespaces[namespace].push(block);
		});
		Object.keys(namespaces).sort(function (a, b) {
			if (a === "project") {
				return -1;
			}
			if (b === "project") {
				return 1;
			}
			return a.localeCompare(b);
		}).forEach(function (namespace) {
			addFrontendNamespaceCatalog(providerNode, name, namespace, namespaces[namespace],
				path + "." + safeVirtualName("namespace", namespace), settings, writable, request, summaryOnly);
		});
	}

	function addFrontendNamespaceCatalog(parent, name, namespace, blocks, path, settings, writable, request, summaryOnly) {
		var definition = {
			namespace: namespace === "_root" ? "" : namespace,
			count: blocks.length,
			sourceWritable: writable === true
		};
		var info = sourceObjectInfo(definition, frontendCatalogNamespacePropertyDefinitions(), ["namespace", "count", "sourceWritable"]);
		var label = namespace === "_root" ? "(root)" : namespace;
		var namespaceNode = virtualNode("namespace_" + safeVirtualName("namespace", namespace), "folder", "frontendBlockNamespace",
			path, label, compact(definition), compact(info), writable ? "mdi:folder-pound-outline" : "mdi:folder-outline");
		parent.children.push(namespaceNode);
		addFrontendBlocksFolder(namespaceNode, name, blocks.filter(frontendStructureBlock), path + ".structureBlocks",
			"structureBlocks", "frontendStructureBlocks", "Structure blocks", "mdi:shape-outline", settings, writable, request, summaryOnly);
		addFrontendBlocksFolder(namespaceNode, name, blocks.filter(frontendActionBlock), path + ".actionBlocks",
			"actionBlocks", "frontendActionBlocks", "Action blocks", "mdi:gesture-tap", settings, writable, request, summaryOnly);
		addFrontendBlocksFolder(namespaceNode, name, blocks.filter(frontendUiBlock), path + ".uiBlocks",
			"uiBlocks", "frontendBlocks", "UI blocks", "mdi:widgets-outline", settings, writable, request, summaryOnly);
	}

	function frontendStructureBlock(block) {
		var kind = String(block && block.kind || "");
		return kind.indexOf("frontend") === 0
			&& kind.endsWith("Definition")
			&& kind !== "frontendUiBlockDefinition"
			&& !frontendActionBlock(block);
	}

	function frontendActionBlock(block) {
		var kind = String(block && block.kind || "");
		return kind === "frontendActionBlockDefinition"
			|| kind === "frontendClientActionDefinition"
			|| kind === "frontendBackendCallDefinition"
			|| kind === "frontendSharedActionDefinition"
			|| kind === "frontendClientActionSourceDefinition";
	}

	function frontendUiBlock(block) {
		return String(block && block.kind || "") === "frontendUiBlockDefinition"
			|| !frontendStructureBlock(block) && !frontendActionBlock(block);
	}

	function addFrontendBlocksFolder(parent, name, blocks, path, nodeName, nodeType, summary, icon, settings, showWhenEmpty, request, summaryOnly) {
		if (!blocks.length && !showWhenEmpty) {
			return;
		}
		var folderDefinition = {
			count: blocks.length,
			sourceWritable: showWhenEmpty === true
		};
		var folder = virtualNode(nodeName, "folder", nodeType, path,
			summary, compact(folderDefinition),
			compact(sourceObjectInfo(folderDefinition, frontendCatalogProviderPropertyDefinitions(), ["count", "sourceWritable"])), icon);
		parent.children.push(folder);
		blocks.slice().sort(function (a, b) {
			var left = a.localName || a.label || a.name || a.id || "";
			var right = b.localName || b.label || b.name || b.id || "";
			return String(left).localeCompare(String(right));
		}).forEach(function (block) {
			var blockSource = sourceDefinitionForFile(block.file || block.sourcePath || "", "frontend-block");
			var blockInfo = sourceObjectInfo(blockSource,
				frontendBlockPropertyDefinitions(),
				["id", "namespace", "localName", "name", "label", "kind", "tag", "category", "icon", "description",
					"longDescription", "runtime", "target", "provider", "sourceRelativePath", "sourceWritable"]);
			blockInfo.frontendBlock = true;
			blockInfo.frontendBuilder = name;
			if (!blockSource.sourceWritable) {
				blockInfo.readOnlyReference = true;
			}
			if (blockSource.sourceWritable && String(blockSource.sourcePath || "").endsWith(".flow.svelte")) {
				// General information lives in the component header (_flow or _meta): each
				// editable key is a header mutation of the component source.
				blockInfo.sourcePropertyMutationPaths = {};
				FRONTEND_BLOCK_HEADER_KEYS.forEach(function (key) {
					blockInfo.sourcePropertyMutationPaths[key] = key;
				});
			}
			if (blockSource.sourceWritable && isFlowSvelteFrontendBlock(block)) {
				blockInfo.frontendInsertSourcePath = blockSource.sourcePath;
				blockInfo.frontendInsertMutationPath = "nodes";
			}
			["icon", "iconify", "iconUrl", "iconSvg", "iconFile", "iconFile16", "iconFile32"].forEach(function (key) {
				if (block[key] !== undefined && block[key] !== null && String(block[key]) !== "") {
					blockInfo[key] = String(block[key]);
				}
			});
			var blockDefinition = compact(block);
			["sourcePath", "sourceRelativePath", "sourceOrigin", "sourceWritable", "readOnly"].forEach(function (key) {
				if (blockSource[key] !== undefined) {
					blockDefinition[key] = blockSource[key];
				}
			});
			var blockPath = path + "." + safeVirtualName("block", block.id || block.name);
			var blockNode = virtualNode("block_" + (block.id || block.name), "frontendBlock", block.id || block.name,
				blockPath, block.label || block.name || block.id,
				blockDefinition, compact(blockInfo), null);
			folder.children.push(blockNode);
			if (summaryOnly) {
				// Provider libraries keep their catalog cheap to project while still
				// exposing where and how a block is implemented. This child only
				// carries source metadata; it never parses the implementation AST.
				addFrontendBlockImplementation(blockNode, block, blockPath, settings);
			} else {
				addFrontendBlockDetails(blockNode, block, blockPath, settings, request);
			}
		});
	}

	function frontendCatalogProviderPropertyDefinitions() {
		return {
			provider: propertyDefinition("Provider", "Information", "Project or referenced library providing these frontend catalog entries.", { readOnly: true }),
			count: propertyDefinition("Count", "Information", "Number of catalog entries in this provider.", { readOnly: true }),
			sourceWritable: propertyDefinition("Writable", "Information", "Whether this provider is the current project.", { readOnly: true })
		};
	}

	function frontendCatalogNamespacePropertyDefinitions() {
		return {
			namespace: propertyDefinition("Namespace", "Information", "Frontend catalog namespace.", { readOnly: true }),
			count: propertyDefinition("Count", "Information", "Number of catalog entries in this namespace.", { readOnly: true }),
			sourceWritable: propertyDefinition("Writable", "Information", "Whether this namespace belongs to the current project.", { readOnly: true })
		};
	}

	var FRONTEND_BLOCK_HEADER_KEYS = ["label", "category", "icon", "description", "longDescription"];

	function frontendBlockPropertyDefinitions() {
		return {
			id: propertyDefinition("Id", "Base properties", "Reusable UI block id.", { readOnly: true }),
			namespace: propertyDefinition("Namespace", "Base properties", "Path-derived frontend block namespace.", { readOnly: true }),
			localName: propertyDefinition("Local name", "Base properties", "Frontend block local name inside its namespace.", { readOnly: true }),
			label: propertyDefinition("Label", "Base properties", "Visible palette label.", { kind: "text", type: "string" }),
			name: propertyDefinition("Name", "Base properties", "Reusable UI block name.", { readOnly: true }),
			kind: propertyDefinition("Kind", "Base properties", "Frontend object kind inserted by this block.", { readOnly: true }),
			tag: propertyDefinition("Tag", "Base properties", "Svelte component tag inserted by this block.", { readOnly: true }),
			target: propertyDefinition("Target", "Base properties", "Frontend target runtime.", { readOnly: true }),
			provider: propertyDefinition("Provider", "Information", "Library providing this UI block.", { readOnly: true }),
			category: propertyDefinition("Category", "Base properties", "Palette category.", { kind: "text", type: "string" }),
			icon: propertyDefinition("Icon", "Base properties", "Icon id, relative icon file, or URL.", { kind: "icon", type: "string" }),
			description: propertyDefinition("Description", "Documentation", "Short UI block documentation.", { kind: "text", type: "string" }),
			longDescription: propertyDefinition("Long description", "Documentation", "Detailed UI block documentation.", { kind: "markdown", type: "string" }),
			runtime: propertyDefinition("Runtime", "Implementation", "Frontend UI block runtime kind.", { readOnly: true }),
			sourceRelativePath: propertyDefinition("Relative path", "Information", "UI block descriptor source.", { readOnly: true }),
			sourceWritable: propertyDefinition("Writable", "Information", "Whether this descriptor can be edited from this project.", { readOnly: true })
		};
	}

	function addFrontendBlockDetails(parent, block, path, settings, request) {
		addFrontendBlockProperties(parent, block, path);
		addFrontendBlockSnippets(parent, block, path);
		if (!addFrontendFlowSvelteBlockTree(parent, block, path, settings, request)) {
			addFrontendBlockImplementation(parent, block, path, settings);
		}
	}

	function addFrontendBlockProperties(parent, block, path) {
		var props = normalizeTree(block && (block.properties || block.props) || {});
		// The Catalog lists what the component declares, not the properties common to all UI blocks.
		var keys = Object.keys(props).filter(function (key) {
			return !(props[key] && props[key].common === true);
		});
		var propsSource = sourceDefinitionForFile(block.file || block.sourcePath || "", "frontend-properties");
		propsSource.sourceMutationPath = "props";
		if (propsSource.sourceWritable) {
			// A property added here is a new entry of the component header props.
			propsSource.frontendInsertSourcePath = propsSource.sourcePath;
			propsSource.frontendInsertMutationPath = "props";
		}
		var folderInfo = sourceObjectInfo(propsSource, blockPropertiesFolderDefinitions(), ["count", "sourceRelativePath", "sourceWritable"]);
		var folder = virtualNode("properties", "folder", "frontendBlockProperties",
			path + ".properties", "Properties", compact({ count: keys.length }), compact(folderInfo), "mdi:form-textbox");
		parent.children.push(folder);
		keys.forEach(function (key) {
			var propDefinition = normalizeTree(props[key] || {});
			propDefinition.name = key;
			var propSource = sourceDefinitionForFile(block.file || block.sourcePath || "", "frontend-property");
			propSource.sourceMutationPath = "props." + key;
			var propInfo = sourceObjectInfo(propSource,
				blockPropertyDefinitionDefinitions(),
				["name", "label", "kind", "type", "mode", "description", "default", "items", "component",
					"sourceRelativePath", "sourceOrigin", "sourceWritable"]);
			folder.children.push(virtualNode("property_" + safeVirtualName("property", key), "frontendBlockProperty", key,
				path + ".properties." + safeVirtualName("property", key),
				propertyDefinitionSummary(key, propDefinition), compact(propDefinition), compact(propInfo),
				propertyDefinitionIcon(propDefinition)));
		});
	}

	function addFrontendBlockSnippets(parent, block, path) {
		var snippets = normalizeTree(block && block.snippets || {});
		var keys = Object.keys(snippets);
		if (!keys.length) {
			return;
		}
		var folder = virtualNode("snippets", "folder", "frontendBlockSnippets",
			path + ".snippets", "Snippets", compact({ count: keys.length }), null, "mdi:code-braces");
		parent.children.push(folder);
		keys.forEach(function (key) {
			var definition = normalizeTree(snippets[key] || {});
			definition.name = key;
			folder.children.push(virtualNode("snippet_" + safeVirtualName("snippet", key), "frontendBlockSnippet", key,
				path + ".snippets." + safeVirtualName("snippet", key),
				key, compact(definition), null, "mdi:code-braces"));
		});
	}

	function isFlowSvelteFrontendBlock(block) {
		var sourcePath = String(block && (block.file || block.sourcePath) || "");
		return String(block && block.runtime || "") === "flow-svelte" || sourcePath.endsWith(".flow.svelte");
	}

	function flowSvelteLiteSlotSpec(name) {
		var specs = {
			structure: { label: "Structure", kind: "frontendStructure", type: "structure", accepts: ["ui.block", "ui.directive"] },
			events: { label: "Events", kind: "frontendEvents", type: "events", accepts: ["ui.event"] },
			actions: { label: "Actions", kind: "frontendSlot", type: "actions", accepts: ["ui.action"] },
			variables: { label: "Variables", kind: "frontendActionVariables", type: "variables", accepts: ["ui.action.variable"] },
			"default": { label: "Each", kind: "frontendSlot", type: "default", accepts: ["ui.block", "ui.directive"] },
			then: { label: "Then", kind: "frontendSlot", type: "then", accepts: ["ui.block", "ui.directive"] },
			"else": { label: "Else", kind: "frontendSlot", type: "else", accepts: ["ui.block", "ui.directive"] },
			pending: { label: "Pending", kind: "frontendSlot", type: "pending", accepts: ["ui.block", "ui.directive"] },
			"catch": { label: "Catch", kind: "frontendSlot", type: "catch", accepts: ["ui.block", "ui.directive"] },
			columns: { label: "Columns", kind: "frontendColumns", type: "columns", accepts: ["ui.table.column"] },
			data: { label: "Data", kind: "frontendDataBindings", type: "data", accepts: ["ui.data.binding"] }
		};
		return specs[name] || { label: titleFromCamel(name), kind: "frontendSlot", type: name, accepts: ["ui.block"] };
	}

	function flowSvelteLiteSlotName(tag) {
		var slots = {
			Structure: "structure",
			Children: "children",
			Events: "events",
			Actions: "actions",
			Variables: "variables",
			Default: "default",
			Then: "then",
			Else: "else",
			Pending: "pending",
			Catch: "catch",
			Columns: "columns",
			Data: "data"
		};
		return slots[String(tag || "")] || "";
	}

	function flowSvelteLiteTagKind(tag, props) {
		tag = String(tag || "");
		var explicit = String(props && props.kind || "");
		if (explicit) {
			return explicit;
		}
		if (tag === "JSON") {
			return "json";
		}
		if (tag === "ForEach") {
			return "each";
		}
		if (/^On[A-Z]/.test(tag)) {
			return lowerFirst(tag);
		}
		return lowerFirst(tag);
	}

	function flowSvelteLiteTreeKind(kind) {
		if (kind === "if" || kind === "each" || kind === "await") {
			return "frontendDirectiveBlock";
		}
		if (/^on[A-Z]/.test(kind)) {
			return "frontendEventBlock";
		}
		if (flowSvelteLiteActionKind(kind)) {
			return "frontendActionBlock";
		}
		if (kind === "variable") {
			return "frontendActionVariable";
		}
		if (kind === "column" || kind === "dataBinding") {
			return "frontendDataBlock";
		}
		return kind;
	}

	function flowSvelteLiteActionKind(kind) {
		return [
			"callSequence", "portableBlock", "runAxiom",
			"fullSyncGet", "fullSyncView", "fullSyncPost", "fullSyncPutAttachment", "fullSyncGetAttachment", "fullSyncSync", "fullSyncReset",
			"setValue", "updateList", "updateNumber", "navigate", "goBack"
		].indexOf(String(kind || "")) !== -1;
	}

	function flowSvelteLiteTraits(kind) {
		if (kind === "if" || kind === "each" || kind === "await") {
			return ["ui.directive", "ui.container"];
		}
		if (/^on[A-Z]/.test(kind)) {
			return ["ui.event", "ui.container"];
		}
		if (flowSvelteLiteActionKind(kind)) {
			return ["ui.action"];
		}
		if (kind === "variable") {
			return ["ui.action.variable"];
		}
		if (kind === "column") {
			return ["ui.table.column"];
		}
		if (kind === "dataBinding") {
			return ["ui.data.binding"];
		}
		if (kind === "button") {
			return ["ui.block", "ui.interactive", "ui.events.owner"];
		}
		return ["ui.block"];
	}

	// States are named by their owner, as in NGX: page.x, layout.x, comp.x.
	function flowSvelteLiteStateOwner(sourcePath) {
		var name = String(sourcePath || "").replace(/\\/g, "/").split("/").pop() || "";
		return name.indexOf("+layout") === 0 ? "layout" : name.indexOf("+page") === 0 || !name ? "page" : "comp";
	}

	function flowSvelteLiteValueLabel(value, owner) {
		if (value === undefined || value === null) {
			return "";
		}
		if (typeof value !== "object") {
			return String(value);
		}
		if (value.mode === "literal") {
			return value.value !== null && typeof value.value !== "object" ? String(value.value) : "";
		}
		if (value.mode === "expression") {
			return String(value.expression || "");
		}
		if (value.mode === "source" && value.source) {
			var source = value.source;
			var base = source.name || source.actionId || source.scopeId || source.value || source.category || "source";
			var path = (value.path || []).map(function (segment) {
				return segment && segment.kind === "index" ? "[" + segment.index + "]" : "." + String(segment && segment.name || "");
			}).join("");
			var root = source.category === "local" ? owner || "page" : String(source.category || "source");
			return "@" + root + "." + String(base) + path;
		}
		return "";
	}

	function flowSvelteLiteLabel(kind, tag, props, owner) {
		if (kind === "text") {
			return flowSvelteLiteValueLabel(props.text, owner) || "Text";
		}
		if (kind === "button") {
			return flowSvelteLiteValueLabel(props.label, owner) || "Button";
		}
		if (kind === "callSequence") {
			return String(props.requestable || "CallSequence");
		}
		if (kind === "setValue") {
			return String(props.target || props.id || "Set value");
		}
		if (kind === "variable") {
			return String(props.name || "Variable");
		}
		if (kind === "column") {
			return String(props.label || "Column");
		}
		if (kind === "if") {
			return "If";
		}
		return String(props.label || props.title || props.id || titleFromCamel(tag || kind));
	}

	function flowSvelteLiteSlot(name, parentPath, children, sourcePath) {
		var spec = flowSvelteLiteSlotSpec(name);
		var path = parentPath + ".slots." + name + ".children";
		return {
			id: name,
			kind: spec.kind,
			type: spec.type,
			label: spec.label,
			sourcePath: sourcePath,
			sourceMutationPath: path,
			sourceWritable: true,
			props: { count: children.length },
			traits: ["ui.container"],
			slots: {
				[name]: frontendSlot(spec.label, spec.accepts, path, true)
			},
			children: children
		};
	}

	function flowSvelteLiteSlotDefinition(name, path) {
		var spec = flowSvelteLiteSlotSpec(name);
		return frontendSlot(spec.label, spec.accepts, path, true);
	}

	function flowSvelteLiteDefaultSlotNames(kind) {
		if (kind === "button") {
			return ["events"];
		}
		if (/^on[A-Z]/.test(kind)) {
			return ["actions"];
		}
		if (kind === "callSequence" || /^fullSync(?:Get|View|Sync)$/.test(kind)) {
			return ["variables"];
		}
		if (kind === "if") {
			return ["then", "else"];
		}
		if (kind === "each") {
			return ["default", "else"];
		}
		if (kind === "await") {
			return ["pending", "then", "catch"];
		}
		if (kind === "table") {
			return ["columns", "data"];
		}
		return [];
	}

	function flowSvelteLiteParseAttributes(raw) {
		var props = {};
		var text = String(raw || "");
		var i = 0;
		while (i < text.length) {
			while (i < text.length && /\s/.test(text.charAt(i))) i++;
			var nameStart = i;
			while (i < text.length && /[A-Za-z0-9_:-]/.test(text.charAt(i))) i++;
			var name = text.substring(nameStart, i);
			if (!name || !/^[A-Za-z_]/.test(name)) {
				i++;
				continue;
			}
			while (i < text.length && /\s/.test(text.charAt(i))) i++;
			if (text.charAt(i) !== "=") {
				props[name] = true;
				continue;
			}
			i++;
			while (i < text.length && /\s/.test(text.charAt(i))) i++;
			var start = i;
			var quote = text.charAt(i);
			if (quote === "\"" || quote === "'") {
				i++;
				start = i;
				while (i < text.length && text.charAt(i) !== quote) {
					if (text.charAt(i) === "\\") i++;
					i++;
				}
				props[name] = text.substring(start, i);
				i++;
				continue;
			}
			if (text.charAt(i) === "{") {
				var end = flowSvelteLiteBalancedEnd(text, i);
				var expression = text.substring(i + 1, end < 0 ? text.length : end);
				props[name] = flowSvelteLiteExpressionValue(expression);
				i = end < 0 ? text.length : end + 1;
				continue;
			}
			while (i < text.length && !/\s/.test(text.charAt(i))) i++;
			props[name] = text.substring(start, i);
		}
		return props;
	}

	function flowSvelteLiteBalancedEnd(text, start) {
		var depth = 0;
		var quote = "";
		for (var i = start; i < text.length; i++) {
			var ch = text.charAt(i);
			if (quote) {
				if (ch === "\\") i++;
				else if (ch === quote) quote = "";
				continue;
			}
			if (ch === "\"" || ch === "'") quote = ch;
			else if (ch === "{") depth++;
			else if (ch === "}" && --depth === 0) return i;
		}
		return -1;
	}

	function flowSvelteLiteExpressionValue(expression) {
		var value = String(expression || "").trim();
		if (value === "true") return true;
		if (value === "false") return false;
		if (value === "null") return null;
		if (/^-?\d+(?:\.\d+)?$/.test(value)) return Number(value);
		if (value.charAt(0) === "{" || value.charAt(0) === "[") {
			try {
				return JSON.parse(value);
			} catch (e) {
				try {
					var json = value
						.replace(/([{,]\s*)([A-Za-z_$][A-Za-z0-9_$]*)(\s*:)/g, '$1"$2"$3')
						.replace(/'([^'\\]*(?:\\.[^'\\]*)*)'/g, function (_, content) {
							return JSON.stringify(content.replace(/\\'/g, "'") );
						});
					return JSON.parse(json);
				} catch (ignored) {}
			}
		}
		return { __flowSvelteExpression: value };
	}

	function flowSvelteLiteNormalizeAttributeModes(props, definitions) {
		Object.keys(props || {}).forEach(function (name) {
			var raw = props[name];
			var definition = definitions && definitions[name] || {};
			var binding = definition.kind === "binding" || definition.type === "binding";
			var expression = raw && typeof raw === "object" && typeof raw.__flowSvelteExpression === "string";
			if (expression) {
				props[name] = binding
					? { mode: "expression", expression: raw.__flowSvelteExpression }
					: name === "marker" ? raw : raw.__flowSvelteExpression;
				return;
			}
			if (!binding || raw === "" || raw === null || raw === undefined || flowSvelteLiteIsBinding(raw) || flowSvelteLiteIsBindingReference(raw)) return;
			if (raw && typeof raw === "object" && (raw.mode === "action" || raw.mode === "context")) return;
			props[name] = { mode: "literal", value: raw };
		});
	}

	function flowSvelteLitePropertyDefinitions(kind) {
		var binding = { label: "Source", kind: "binding", type: "object" };
		var legacyBinding = { label: "Source", kind: "binding", type: "object", hidden: true };
		if (kind === "text") {
			return {
				text: { label: "Text", kind: "binding", type: "binding" },
				source: legacyBinding
			};
		}
		if (kind === "image") {
			return {
				src: { label: "Source URL", kind: "binding", type: "binding" },
				source: legacyBinding
			};
		}
		if (kind === "button") {
			return {
				label: { label: "Label", kind: "binding", type: "binding" },
				source: legacyBinding
			};
		}
		if (kind === "table" || kind === "json" || kind === "each") {
			return { source: binding };
		}
		if (kind === "if") return { test: { label: "Condition", kind: "binding", type: "object" } };
		if (kind === "setValue") return { value: { label: "Value", kind: "binding", type: "object" } };
		if (kind === "variable") return {
			name: { label: "Name", kind: "text", type: "string" },
			value: { label: "Value", kind: "binding", type: "object" }
		};
		if (kind === "callSequence") return {
			id: { label: "Id", kind: "text", type: "string" },
			target: { label: "Result target", kind: "text", type: "string" },
			requestable: { label: "Requestable", kind: "requestable", type: "requestable" },
			marker: { label: "Marker", kind: "text", type: "string" }
		};
		return {};
	}

	function flowSvelteLiteBindingPath(path) {
		if (path === undefined) return true;
		if (Object.prototype.toString.call(path) !== "[object Array]") return false;
		return path.every(function (step) {
			return step && typeof step === "object" &&
				((step.kind === "property" && typeof step.name === "string" && step.name !== "") ||
				 (step.kind === "index" && typeof step.index === "number"));
		});
	}

	function flowSvelteLiteBindingTransforms(transforms) {
		if (transforms === undefined) return true;
		if (Object.prototype.toString.call(transforms) !== "[object Array]") return false;
		return transforms.every(function (transform) {
			return !!transform && typeof transform === "object" && transform.kind === "default"
				&& Object.prototype.hasOwnProperty.call(transform, "value");
		});
	}

	function flowSvelteLiteExpressionPart(part) {
		if (!part || typeof part !== "object" || part.splice) return false;
		if (part.kind === "literal") return Object.prototype.hasOwnProperty.call(part, "value");
		if (part.kind === "expression") return typeof part.expression === "string";
		if (part.kind === "source") return flowSvelteLiteIsBinding({ mode: "source", source: part.source, path: part.path });
		return false;
	}

	function flowSvelteLiteIsBinding(value) {
		if (!value || typeof value !== "object" || value.splice) return false;
		if (value.mode === "literal") return Object.prototype.hasOwnProperty.call(value, "value");
		if (value.mode === "expression") return typeof value.expression === "string" ||
			(Object.prototype.toString.call(value.parts) === "[object Array]" && value.parts.length > 0 && value.parts.every(flowSvelteLiteExpressionPart));
		if (value.mode !== "source" || !value.source || typeof value.source !== "object" ||
			!flowSvelteLiteBindingPath(value.path) || !flowSvelteLiteBindingTransforms(value.transform)) return false;
		var source = value.source;
		if (source.category === "requestable" || source.category === "action") return typeof source.actionId === "string" && source.actionId !== "";
		if (source.category === "fullsync") return typeof source.actionId === "string" && source.actionId !== "" && typeof source.operation === "string" && source.operation !== "";
		if (source.category === "local") return typeof source.name === "string" && source.name !== ""
			&& typeof source.scopeId === "string" && source.scopeId !== "";
		if (source.category === "iteration") return typeof source.scopeId === "string" && source.scopeId !== "" && (source.value === "item" || source.value === "index" || source.value === "iterable");
		if (source.category === "event") return source.value === "event";
		if (source.category === "theme") return source.value === "theme";
		if (source.category === "props") return source.value === "props";
		return source.category === "route" && source.value === "route";
	}

	function flowSvelteLiteIsBindingReference(value) {
		return typeof value === "string" && /^@[A-Za-z_$][A-Za-z0-9_$]*(?:(?:\.[A-Za-z_$][A-Za-z0-9_$]*)|(?:\[\d+\]))*$/.test(value.trim());
	}

	function flowSvelteLiteBindingSuggestion(value) {
		if (!value || value.mode !== "action" || typeof value.actionId !== "string") return null;
		var path = typeof value.path === "string" && value.path !== "" ? value.path.split(".").map(function (name) {
			return { kind: "property", name: name };
		}) : [];
		return { mode: "source", source: { category: "requestable", actionId: value.actionId }, path: path };
	}

	function flowSvelteLiteBindingReferenceSuggestion(value) {
		if (!value || typeof value !== "object") return null;
		var root = value.mode === "action" ? value.actionId : value.mode === "context" ? value.context : "";
		if (typeof root !== "string" || !root) return null;
		var suffix = typeof value.path === "string" && value.path ? "." + value.path : "";
		return "@" + root + suffix;
	}

	function editDistance(left, right) {
		left = String(left || "").toLowerCase();
		right = String(right || "").toLowerCase();
		var previous = [];
		for (var j = 0; j <= right.length; j++) {
			previous[j] = j;
		}
		for (var i = 1; i <= left.length; i++) {
			var current = [i];
			for (j = 1; j <= right.length; j++) {
				current[j] = Math.min(
					current[j - 1] + 1,
					previous[j] + 1,
					previous[j - 1] + (left.charAt(i - 1) === right.charAt(j - 1) ? 0 : 1)
				);
			}
			previous = current;
		}
		return previous[right.length];
	}

	function nearestNames(name, validNames) {
		return (validNames || []).map(function (candidate) {
			return { name: candidate, distance: editDistance(name, candidate) };
		}).sort(function (left, right) {
			return left.distance - right.distance || left.name.localeCompare(right.name);
		});
	}

	function flowSvelteCallVariables(node) {
		var variables = [];
		(node && node.children || []).forEach(function (child) {
			if (String(child && child.kind || "") !== "frontendActionVariables" &&
					String(child && child.type || "") !== "variables" && String(child && child.id || "") !== "variables") {
				return;
			}
			(child.children || []).forEach(function (variable) {
				var kind = String(variable && variable.props && variable.props.kind || "");
				if (kind === "variable" || String(variable && variable.type || "") === "Variable" ||
						String(variable && variable.tag || "") === "Variable") {
					variables.push(variable);
				}
			});
		});
		return variables;
	}

	// A parameter a Flow does not declare is sent all the same, and the Flow may read it (input.name): the page says
	// it, with the declared inputs, and its write goes on. A sequence takes its declared variables only: an error.
	function flowSvelteUndeclaredCallInputDiagnostic(variable, requestable, validNames) {
		var diagnostic = flowSvelteUnknownCallVariableDiagnostic(variable, requestable, validNames);
		var name = diagnostic.variable;
		diagnostic.level = diagnostic.severity = "warning";
		diagnostic.message = "CallSequence variable " + JSON.stringify(name) + " is not an input declared by " + requestable +
			(validNames.length ? " (declared inputs: " + validNames.join(", ") + ")" : " (it declares no input)") +
			": the Flow receives it as input." + name + " all the same.";
		if (!diagnostic.suggestedName) {
			delete diagnostic.fix;
		}
		diagnostic.next = (diagnostic.suggestedName ? "Rename it " + JSON.stringify(diagnostic.suggestedName) : "Choose a declared input") +
			", or declare " + JSON.stringify(name) + " in the _flow.inputs of the Flow if it reads it.";
		return diagnostic;
	}

	// What a call proposes for a parameter: the type of a declared input, its default, whether it is required.
	function flowSvelteCallInputLabel(input) {
		input = input && typeof input === "object" ? input : {};
		var label = String(input.type || "any");
		if (input["default"] !== undefined && input["default"] !== null) {
			label += ", default " + (typeof input["default"] === "string" ? input["default"] : JSON.stringify(input["default"]));
		}
		return label + (input.required === true ? ", required" : "");
	}

	// The parameters of a call are the inputs of what it calls: the name of a Variable proposes them (a list that
	// takes a typed name as well: a Flow may read an input it does not declare), each with its type and its default,
	// and the value of a parameter named after a number or boolean input is edited and stored as such.
	function flowSvelteProposeCallParameters(node, requestable, inputs) {
		var names = Object.keys(inputs);
		var labels = {};
		names.forEach(function (name) { labels[name] = flowSvelteCallInputLabel(inputs[name]); });
		var declared = names.length ? "Declared inputs: " + names.map(function (name) { return name + " (" + labels[name] + ")"; }).join(", ") + "."
			: requestable + " declares no input.";
		flowSvelteCallVariables(node).forEach(function (variable) {
			var definitions = variable.propertyDefinitions;
			if (!definitions || typeof definitions !== "object" || !definitions.name) {
				return;
			}
			var current = String(variable.props && variable.props.name || "");
			var choices = names.slice();
			if (current && choices.indexOf(current) < 0) {
				choices.push(current);
			}
			var out = Object.assign({}, definitions);
			out.name = Object.assign({}, definitions.name, {
				"enum": choices,
				enumLabels: labels,
				freeText: true,
				description: "Name of the parameter sent to " + requestable + ". " + declared + " Another name is sent as it is typed."
			});
			var input = Object.prototype.hasOwnProperty.call(inputs, current) ? inputs[current] : null;
			if (input && definitions.value) {
				var type = String(input && input.type || "");
				out.value = Object.assign({}, definitions.value, { description: "Value sent for " + current + " (" + labels[current] + ")." },
					["number", "integer", "boolean"].indexOf(type) >= 0 ? { type: type } : {});
			}
			variable.propertyDefinitions = out;
		});
	}

	// The "Output schema" of a call to a Flow shows the schema of its result, as the pickers read it under the State
	// the call writes to: the default of the property, nothing is written in the page. A schema written in the page
	// (outputSchema={...}) stays the one shown.
	function flowSvelteShowCallResultSchema(node, requestable, contractOf) {
		var definitions = node.propertyDefinitions;
		if (!definitions || typeof definitions !== "object" || !definitions.outputSchema || node.props && node.props.outputSchema !== undefined) {
			return;
		}
		var result = contractOf.resultOf(requestable);
		if (!result || !result.flow) {
			return;
		}
		var pickers = "the data pickers list its paths under the State this call writes to.";
		var out = Object.assign({}, definitions);
		out.outputSchema = Object.assign({}, definitions.outputSchema, !result.known ? {
			description: "Not known yet: run the Flow " + result.flow + " once in the Execution tab to learn the schema of its result; " +
				"the data pickers then list its paths under the State this call writes to."
		} : {
			"default": result.schema,
			description: "Schema of the result of the Flow " + result.flow + (result.origin === "declared"
				? ", declared by the outputs of its header: " + pickers
				: result.origin === "learned"
					? ", learned from its runs in the Studio: " + pickers + " Run the Flow again in the Execution tab to complete it: " +
						"a later run adds what it sees and removes nothing, so the fields of an older version of the Flow stay until the file " +
						"_flow/schemas/" + result.flow + "/result.out.schema.json is removed. An object whose keys are data is listed as itself, without its keys."
					: ", read from its code only: run the Flow once in the Execution tab to learn its real result. Until then " + pickers)
		});
		node.propertyDefinitions = out;
	}

	function flowSvelteUnknownCallVariableDiagnostic(variable, requestable, validNames) {
		var name = String(variable && variable.props && variable.props.name || "");
		var ranked = nearestNames(name, validNames);
		var nearest = ranked.slice(0, 3).map(function (entry) { return entry.name; });
		var correction = "";
		if (validNames.length === 1) {
			correction = validNames[0];
		} else if (ranked.length && ranked[0].distance <= Math.max(1, Math.floor(Math.max(name.length, ranked[0].name.length) / 3)) &&
				(!ranked[1] || ranked[0].distance < ranked[1].distance)) {
			correction = ranked[0].name;
		}
		var variablePath = String(variable && variable.sourceMutationPath || "");
		var namePath = variablePath + ".props.name";
		var accepted = validNames.length ? validNames.join(", ") : "none";
		var diagnostic = {
			level: "error",
			severity: "error",
			code: "FRONTEND_CALLSEQUENCE_VARIABLE_UNKNOWN",
			message: "Unknown CallSequence variable " + JSON.stringify(name) + " for " + requestable + ". Accepted inputs: " + accepted + ".",
			path: namePath,
			sourcePath: variable && variable.sourcePath,
			requestable: requestable,
			variable: name,
			validVariables: validNames,
			nearestValidNames: nearest
		};
		if (correction) {
			diagnostic.suggestedName = correction;
			diagnostic.fix = { op: "replace", path: namePath, value: correction };
			diagnostic.next = "Replace <Variable name=" + JSON.stringify(name) + "> with <Variable name=" +
				JSON.stringify(correction) + "> and rerun frontend code-check.";
		} else if (!validNames.length) {
			diagnostic.fix = { op: "remove", path: variablePath };
			diagnostic.next = "Remove <Variable name=" + JSON.stringify(name) + "> and rerun frontend code-check.";
		} else {
			diagnostic.next = "Rename <Variable name=" + JSON.stringify(name) + "> to one of: " + nearest.join(", ") +
				"; then rerun frontend code-check.";
		}
		return diagnostic;
	}

	// Browser calls use HTTP: Private requestables are internal implementation details.
	function flowSvelteCallTargetUnknown(requestable, request) {
		try {
			return requestableTargetUnknown(requestable, request || {}) === true;
		} catch (_cannotTell) {
			return false;
		}
	}

	// A CallSequence to a Flow that does not exist: accepted, as a link to a Page not written yet (the Flow may come
	// after its Page, flow://guide/plan), but said; the call answered an error and the page showed nothing, silently
	// (scripted scenario of the plan, 24/11).
	function flowSvelteCallUnknownDiagnostic(node, requestable) {
		return {
			level: "warning",
			severity: "warning",
			code: "FRONTEND_CALLS_UNKNOWN_FLOW",
			message: "CallSequence calls " + requestable + ", which does not exist: until a Flow of that name is written, the call answers " +
				"an error and the page shows nothing from it.",
			path: String(node && node.sourceMutationPath || "") + ".props.requestable",
			property: "requestable",
			sourcePath: node.sourcePath,
			line: node.sourceLine,
			column: node.sourceColumn,
			requestable: requestable,
			hint: "Write the Flow with this name (\".name\" calls a Flow of this project), or correct the name: flow-list lists the Flows."
		};
	}

	function flowSvelteCallPrivateDiagnostic(node, requestable, contract) {
		var path = String(node && node.sourceMutationPath || "") + ".props.requestable";
		var target = contract.target && contract.target.qname ? contract.target.qname : requestable;
		var flow = !contract.target || contract.target.kind === "flow";
		var authentication = contract.authenticatedContextRequired === true ? "." : flow
			? ", and _flow.authenticatedContextRequired to true if it serves a signed-in user only."
			: ", and its authenticatedContextRequired property to true if it serves a signed-in user only.";
		return {
			level: "error",
			severity: "error",
			code: "FRONTEND_CALLSEQUENCE_PRIVATE",
			message: "CallSequence calls " + target + ", which is Private: the frontend calls over HTTP and cannot use this internal target " +
				"(\"Unable to execute the requested requestable\").",
			path: path,
			property: "requestable",
			sourcePath: node.sourcePath,
			line: node.sourceLine,
			column: node.sourceColumn,
			requestable: requestable,
			accessibility: String(contract.accessibility),
			authenticatedContextRequired: contract.authenticatedContextRequired === true,
			hint: "Use a Hidden or Public HTTP entry Flow with authentication and role checks inside that Flow; keep private helper Flows internal. Do not make a helper public without its authorization checks.",
			next: "A Flow called by the frontend must be Hidden (with authenticatedContextRequired when it needs a logged-in user): " +
				(flow ? "set _flow.accessibility to \"hidden\" in " + target : "set the accessibility property of " + target + " to Hidden") +
				authentication
		};
	}

	// The contract of the targets of one check, each looked up once: the pages of an application call the same few.
	// The schema of the result of a Flow (resultOf) too: it reads the whole code of the Flow.
	function callContracts(request) {
		var known = {};
		var results = {}, notices = Object.create(null);
		var project;
		function targetKey(requestable) {
			if (project === undefined) {
				project = typeof currentProjectName === "function" ? currentProjectName(request || {}) : request && request.project;
				var dir = !project && typeof projectDir === "function" ? projectDir() : null;
				project = project || (dir && typeof env.projectNameForRoot === "function" ? env.projectNameForRoot(dir) : "") || "";
			}
			return callTargetKey(requestable, project);
		}
		function contractOf(requestable) {
			var key = "=" + targetKey(requestable);
			if (!Object.prototype.hasOwnProperty.call(known, key)) {
				known[key] = null;
				try {
					known[key] = requestableInputContract(requestable, request || {}) || null;
				} catch (_unavailableContract) {
				}
			}
			return known[key];
		}
		contractOf.targetKey = targetKey;
		contractOf.resultOf = function (requestable) {
			var key = "=" + targetKey(requestable);
			if (!Object.prototype.hasOwnProperty.call(results, key)) {
				results[key] = null;
				try {
					results[key] = requestableResultSchema(requestable, request || {}) || null;
				} catch (_unavailableSchema) {
				}
			}
			return results[key];
		};
		contractOf.diagnosticsOf = function (requestable, target) {
			var key = target.qname || targetKey(requestable);
			if (!Object.prototype.hasOwnProperty.call(notices, key)) {
				try { notices[key] = env.requestableFlowDiagnostics ? env.requestableFlowDiagnostics(target, request || {}) : []; }
				catch (_unreadableFlow) { notices[key] = []; }
			}
			return notices[key];
		};
		return contractOf;
	}

	// A request with privateCallsOnly asks the private calls alone, as the state of a builder does: nothing else is
	// computed on the described tree for it.
	function flowSvelteCallContractDiagnostics(root, request, contractOf) {
		contractOf = contractOf || callContracts(request);
		var privateOnly = !!request && request.privateCallsOnly === true;
		var diagnostics = [];
		function visit(node) {
			var kind = String(node && node.sourceKind || node && node.props && node.props.kind || "");
			if (kind === "callSequence" && typeof node.props.requestable === "string" && node.props.requestable.trim()) {
				var requestable = node.props.requestable.trim();
				var contract = contractOf(requestable);
				if (contract && String(contract.accessibility || "").toLowerCase() === "private") {
					diagnostics.push(flowSvelteCallPrivateDiagnostic(node, requestable, contract));
				}
				if (privateOnly) {
					(node.children || []).forEach(visit);
					return;
				}
				if (!contract && flowSvelteCallTargetUnknown(requestable, request)) {
					diagnostics.push(flowSvelteCallUnknownDiagnostic(node, requestable));
				}
				var schema = contract && contract.schema ? contract.schema : contract;
				var flow = !!contract && !!contract.target && contract.target.kind === "flow";
				// The inputs of a Flow are those of its header as it is written now; of a sequence, its variables.
				var inputs = flow && contract.inputs && typeof contract.inputs === "object" ? contract.inputs : schema && schema.properties;
				if (inputs && typeof inputs === "object" && Object.prototype.toString.call(inputs) !== "[object Array]") {
					var validNames = Object.keys(inputs).sort();
					flowSvelteCallVariables(node).forEach(function (variable) {
						var name = String(variable && variable.props && variable.props.name || "");
						// SDK transport flag, consumed by the client before requestable inputs.
						// Do not allow arbitrary reserved __ parameters here.
						if (name && name !== "__disableAutologin" && !Object.prototype.hasOwnProperty.call(inputs, name)) {
							diagnostics.push(flow ? flowSvelteUndeclaredCallInputDiagnostic(variable, requestable, validNames)
								: flowSvelteUnknownCallVariableDiagnostic(variable, requestable, validNames));
						}
					});
					flowSvelteProposeCallParameters(node, requestable, inputs);
				}
				if (flow) {
					flowSvelteShowCallResultSchema(node, requestable, contractOf);
					contractOf.diagnosticsOf(requestable, contract.target).forEach(function (item) {
						diagnostics.push({ severity: "info", code: item.code, message: item.message,
							hint: "In " + contract.target.name + ": " + item.hint, requestable: requestable,
							path: node.sourceMutationPath, sourcePath: node.sourcePath, line: node.sourceLine, column: node.sourceColumn });
					});
				}
			}
			(node && node.children || []).forEach(visit);
		}
		visit(root);
		return diagnostics;
	}

	// The other calls of a front document (actions, data blocks, _meta.backendCalls) reach a private Flow the same way:
	// a browser is refused, while the MCP and an administrator run it. A warning; a CallSequence already reported keeps
	// its error alone. URL Mapper paths (/api/...) and FullSync (fs://) are out of scope.
	function frontendPrivateCallDiagnostics(calls, request, sourcePath, reported, contractOf) {
		contractOf = contractOf || callContracts(request);
		var diagnostics = [];
		var seen = {};
		(calls || []).forEach(function (call) {
			var requestable = String(call && call.requestable || "").trim();
			var key = contractOf.targetKey(requestable);
			if (!requestable || seen[key] || reported && reported[key]
					|| requestable.indexOf("fs://") === 0 || requestable.charAt(0) === "/") {
				return;
			}
			seen[key] = true;
			var contract = contractOf(requestable);
			if (!contract || String(contract.accessibility || "").toLowerCase() !== "private") {
				return;
			}
			var target = contract.target && contract.target.qname ? contract.target.qname : requestable;
			var diagnostic = {
				level: "warning",
				severity: "warning",
				code: "FRONTEND_CALLS_PRIVATE_FLOW",
				message: "The frontend calls " + target + ", which is private: a browser is refused (\"Unable to execute the requested " +
					"requestable\"), only an administrator and the MCP run it.",
				requestable: requestable,
				accessibility: String(contract.accessibility),
				hint: "Declare accessibility: \"public\" (listed) or \"hidden\" (not listed) in the _flow header of " + target +
					", with the authorization checks it needs inside."
			};
			if (sourcePath) {
				diagnostic.sourcePath = sourcePath;
			}
			diagnostics.push(diagnostic);
		});
		return diagnostics;
	}

	// The private requestables the application of a builder calls, as the check of its model says them
	// (FRONTEND_CALLSEQUENCE_PRIVATE, FRONTEND_CALLS_PRIVATE_FLOW): one entry per target, with the sources whose
	// CallSequence names it. The state of the builder gives them to the Studio, whose preview answers with the session
	// of the Studio where a browser is refused. A target the check does not resolve (an unknown name, an expression,
	// FullSync, a URL Mapper path) is not there. null while the model cannot be read. Only these calls are asked
	// (privateCallsOnly): the described document is neither copied nor completed, and each target is looked up once.
	function frontendPrivateCalls(request, settings) {
		settings = settings || {};
		request = Object.assign({}, request || {}, { includeBindings: false, privateCallsOnly: true });
		var file = frontendModelFile(settings.modelPath);
		if (!isFlowSvelteModel(file)) {
			return null;
		}
		var described = frontendDescribedModel(request, file, frontendModelSource(request, file), settings);
		if (!described.tree || !(described.tree.children || []).length) {
			// a source that does not parse leaves the model without its tree: its calls are not known
			return null;
		}
		var contractOf = callContracts(request);
		var calls = [];
		var byTarget = {};
		frontendCallDiagnostics(described, request, file, contractOf).forEach(function (diagnostic) {
			if (diagnostic.code !== "FRONTEND_CALLSEQUENCE_PRIVATE" && diagnostic.code !== "FRONTEND_CALLS_PRIVATE_FLOW") {
				return;
			}
			// its names, as the tree of the Studio needs them to select it
			var contract = contractOf(String(diagnostic.requestable));
			var target = contract && contract.target || {};
			var qname = String(target.qname || diagnostic.requestable);
			var call = byTarget[qname];
			if (!call) {
				call = byTarget[qname] = { requestable: qname };
				["project", "connector", "name"].forEach(function (key) {
					if (target[key]) {
						call[key] = String(target[key]);
					}
				});
				call.sources = [];
				calls.push(call);
			}
			// the warning of the other calls is said for the whole application, on its model
			if (diagnostic.code === "FRONTEND_CALLSEQUENCE_PRIVATE" && diagnostic.sourcePath) {
				var source = String(diagnostic.sourcePath);
				source = projectDir() && resourceRelativePath(projectDir(), new File(source)) || source;
				if (call.sources.indexOf(source) < 0) {
					call.sources.push(source);
				}
			}
		});
		return calls;
	}

	function mergeFrontendDiagnostics(existing, additions) {
		var out = (existing || []).slice(0);
		(additions || []).forEach(function (diagnostic) {
			// a path belongs to its source: two pages hold a node at the same path; and the calls told for the whole
			// application have no path: each names its target
			var duplicate = out.some(function (item) {
				return item && diagnostic && item.code === diagnostic.code && item.path === diagnostic.path
					&& String(item.sourcePath || "") === String(diagnostic.sourcePath || "")
					&& String(item.requestable || "") === String(diagnostic.requestable || "")
					&& (diagnostic.severity !== "info" || item.message === diagnostic.message);
			});
			if (!duplicate) {
				out.push(diagnostic);
			}
		});
		return out.sort(function (a, b) { return Number(a && a.severity === "info") - Number(b && b.severity === "info"); });
	}

	function frontendNodeDiagnosticHint(diagnostic) {
		var target = diagnostic.requestable;
		switch (diagnostic.code) {
		case "FRONTEND_CALLSEQUENCE_PRIVATE":
			return "In the Properties of " + target + ", set Accessibility to Hidden or Public if browsers should call it. " +
				"Enable Authenticated context required if it is for signed-in users and check their permissions in the requestable. " +
				"Private requestables are for internal calls.";
		case "FRONTEND_CALLS_UNKNOWN_FLOW":
			return "Create the requestable with this name, or correct the name in Sequence.";
		case "FRONTEND_CALLSEQUENCE_VARIABLE_UNKNOWN":
			if (diagnostic.severity === "warning") {
				return "Choose one of the inputs of " + target + " in Parameter name, or use Add input under the Inputs node of " +
					target + " to declare an input with this name.";
			}
			return "Choose a declared parameter of " + target + " in Parameter name, or remove this parameter.";
		default:
			return [diagnostic.hint, diagnostic.next].filter(function (text) { return typeof text === "string" && text; }).join(" ");
		}
	}

	// The errors and warnings of a document are told on the nodes they name too, where a Studio marks them in its tree
	// and says them in its properties: each goes to the node of its source whose mutation path starts its own the
	// longest way (the node itself, one of its properties, a cell of its table), else to the first node of its source
	// (its page, its layout, its component). One whose source has no node here stays on the document alone, where
	// the agents read them all. Only the nodes the tree shows are looked at, and none when nothing is to tell: the
	// description already computed is walked once, nothing is described again.
	function tellFrontendNodeDiagnostics(roots, diagnostics) {
		var bySource = {};
		var entries = [];
		(diagnostics || []).forEach(function (diagnostic) {
			var severity = String(diagnostic && (diagnostic.severity || diagnostic.level) || "");
			var sourcePath = String(diagnostic && diagnostic.sourcePath || "");
			if (sourcePath && (severity === "error" || severity === "warning" || severity === "info")) {
				var entry = { diagnostic: diagnostic, severity: severity, path: String(diagnostic.path || ""), node: null, named: 0 };
				(bySource[sourcePath] = bySource[sourcePath] || []).push(entry);
				entries.push(entry);
			}
		});
		if (!entries.length) {
			return;
		}
		(function visit(nodes, inherited) {
			(nodes || []).forEach(function (node) {
				var sourcePath = String(node && node.sourcePath || inherited);
				var own = String(node && node.sourceMutationPath || "");
				(bySource[sourcePath] || []).forEach(function (entry) {
					var named = own && entry.path.indexOf(own) === 0 &&
						(entry.path.length === own.length || ".[".indexOf(entry.path.charAt(own.length)) >= 0) ? own.length : 0;
					if (!entry.node || named > entry.named) {
						entry.node = node;
						entry.named = named;
					}
				});
				visit(frontendProjectedChildren(node, "").children, sourcePath);
			});
		})(roots, "");
		entries.forEach(function (entry) {
			if (!entry.node) {
				return;
			}
			var diagnostic = entry.diagnostic;
			var told = { severity: entry.severity, code: String(diagnostic.code || ""), message: String(diagnostic.message || "") };
			var hint = frontendNodeDiagnosticHint(diagnostic);
			if (hint) {
				told.hint = hint;
			}
			var property = /^\.props\.([A-Za-z_$][\w$-]*)$/.exec(entry.named ? entry.path.substring(entry.named) : "");
			if (diagnostic.property || property) {
				told.property = String(diagnostic.property || property[1]);
			}
			// the line of its source, when the diagnostic knows it: a code editor marks it there
			if (typeof diagnostic.line === "number" && diagnostic.line > 0) {
				told.line = diagnostic.line;
				if (typeof diagnostic.column === "number" && diagnostic.column > 0) {
					told.column = diagnostic.column;
				}
			}
			(entry.node.diagnostics = entry.node.diagnostics || []).push(told);
		});
	}

	// The client action values the frontbuilder composes (portableExpression.ts): literals, statically known paths of the
	// visible sources, comparison, logical and arithmetic operators, ?:, template literals, arrays, objects of written keys,
	// and String, Number, Boolean, JSON.stringify, Array.isArray or encodeURIComponent. A spread, a computed key, a method, an
	// accessor, __proto__ or any other call stays refused. Read with the Rhino parser, never run.
	var FLOW_SVELTE_PORTABLE_CALLS = { "String": true, "Number": true, "Boolean": true, "JSON.stringify": true, "Array.isArray": true, "encodeURIComponent": true };
	var FLOW_SVELTE_PORTABLE_OPERATORS = /^(?:===|!==|==|!=|<=|>=|<|>|\+|-|\*|\/|%|\*\*|&&|\|\||\?\?)$/;
	function flowSvelteLitePortableExpression(expression, visible) {
		var text = "(" + String(expression) + "\n)", root;
		try {
			var environment = new Packages.org.mozilla.javascript.CompilerEnvirons();
			environment.setLanguageVersion(200);
			environment.setRecoverFromErrors(false);
			root = new Packages.org.mozilla.javascript.Parser(environment).parse(text, "action-value", 1);
		} catch (_notJavaScript) {
			return false;
		}
		function kind(node) { return node ? String(node.getClass().getSimpleName()) : ""; }
		function spelled(node) { var at = node.getAbsolutePosition(); return text.substring(at, at + node.getLength()).trim(); }
		function list(values) { var out = []; for (var i = 0; values && i < values.size(); i++) out.push(values.get(i)); return out; }
		function operator(node) { return String(Packages.org.mozilla.javascript.ast.AstNode.operatorToString(node.getOperator())); }
		function portable(node) {
			var k = kind(node);
			if (k === "ParenthesizedExpression") return portable(node.getExpression());
			if (k === "StringLiteral" || k === "NumberLiteral") return true;
			if (k === "KeywordLiteral") return /^(?:true|false|null)$/.test(spelled(node));
			if (k === "Name" || k === "PropertyGet" || k === "ElementGet") {
				var path = spelled(node);
				return /^[A-Za-z_$][\w$]*(?:(?:\??\.[A-Za-z_$][\w$]*)|\[\d+\])*$/.test(path) && visible(path.match(/^[A-Za-z_$][\w$]*/)[0]);
			}
			if (k === "InfixExpression") return FLOW_SVELTE_PORTABLE_OPERATORS.test(operator(node)) && portable(node.getLeft()) && portable(node.getRight());
			if (k === "UnaryExpression") return /^[!+-]$/.test(operator(node)) && portable(node.getOperand());
			if (k === "ConditionalExpression") return portable(node.getTestExpression()) && portable(node.getTrueExpression()) && portable(node.getFalseExpression());
			if (k === "TemplateLiteral") return list(node.getElements()).every(function (part) { return kind(part) === "TemplateCharacters" || portable(part); });
			if (k === "ArrayLiteral") return list(node.getElements()).every(function (item) { return kind(item) !== "Spread" && kind(item) !== "EmptyExpression" && portable(item); });
			if (k === "ObjectLiteral") return list(node.getElements()).every(function (property) {
				if (kind(property) !== "ObjectProperty" || kind(property.getValue()) === "FunctionNode") return false;
				var key = property.getKey(), keyKind = kind(key);
				var name = keyKind === "Name" ? String(key.getIdentifier()) : keyKind === "StringLiteral" ? String(key.getValue()) : keyKind === "NumberLiteral" ? spelled(key) : null;
				return name !== null && name !== "__proto__" && portable(property.getValue());
			});
			if (k === "FunctionCall") return FLOW_SVELTE_PORTABLE_CALLS[spelled(node.getTarget()).replace(/\s/g, "")] === true &&
				list(node.getArguments()).every(function (argument) { return kind(argument) !== "Spread" && portable(argument); });
			return false;
		}
		var statement = root.getFirstChild();
		return kind(statement) === "ExpressionStatement" && !statement.getNext() && portable(statement.getExpression());
	}

	// The parameters of the {#snippet name(a, b)} of a source: an action placed in that snippet reads them.
	function flowSvelteLiteSnippetParameters(source) {
		var names = {}, pattern = /\{#snippet\s+[A-Za-z_$][\w$]*\s*\(([^)]*)\)/g, match;
		while ((match = pattern.exec(String(source || ""))) !== null) {
			(match[1].match(/[A-Za-z_$][\w$]*/g) || []).forEach(function (name) { names[name] = true; });
		}
		return names;
	}

	function flowSvelteLiteBindingDiagnostics(root, source) {
		var diagnostics = [];
		var actionIds = {};
		var snippetParameters = flowSvelteLiteSnippetParameters(source);
		function collectActions(node) {
			var kind = String(node && node.props && node.props.kind || "");
			if (kind === "callSequence" || kind === "setValue" || /^fullSync(?:Get|View|Sync|Reset)$/.test(kind)) {
				var id = String(node.props.target || node.props.id || node.id || "");
				if (id) actionIds[id] = true;
				if (node.props.id) actionIds[String(node.props.id)] = true;
			}
			(node && node.children || []).forEach(collectActions);
		}
		collectActions(root);
		function referenceVisible(value, scopes) {
			if (!flowSvelteLiteIsBindingReference(value)) return false;
			var firstMatch = String(value).substring(1).match(/^[A-Za-z_$][A-Za-z0-9_$]*/);
			var first = firstMatch ? firstMatch[0] : "";
			if (first === "event" || actionIds[first]) return true;
			return (scopes || []).some(function (scope) {
				return first === scope.id || first === scope.item || first === scope.index;
			});
		}
		function visit(node, scopes) {
			var definitions = node && node.propertyDefinitions || {};
			Object.keys(definitions).forEach(function (name) {
				var definition = definitions[name] || {};
				var value = node.props && node.props[name];
				if ((definition.kind === "binding" || definition.type === "binding") && value !== undefined && value !== "" &&
						!flowSvelteLiteIsBinding(value) && !referenceVisible(value, scopes)) {
					var intuitive = flowSvelteLiteIsBindingReference(value);
					var diagnostic = {
						level: "error",
						severity: "error",
						code: intuitive ? "FRONTEND_BINDING_REFERENCE_UNKNOWN" : "FRONTEND_BINDING_INVALID",
						message: intuitive
							? "Binding reference " + String(value) + " cannot be resolved from the actions or lexical scopes visible here."
							: "Property " + name + " on " + String(node.id || node.tag || "node") + " requires an intuitive @reference or structured FlowValueBinding.",
						path: String(node.sourceMutationPath || "") + ".props." + name
					};
					var suggestion = flowSvelteLiteBindingSuggestion(value);
					if (suggestion) diagnostic.suggestedBinding = suggestion;
					var referenceSuggestion = flowSvelteLiteBindingReferenceSuggestion(value);
					if (referenceSuggestion) diagnostic.suggestedReference = referenceSuggestion;
					diagnostics.push(diagnostic);
				}
			});
			var kind = String(node && node.props && node.props.kind || "");
			if (kind === "callSequence" && node.props.marker && typeof node.props.marker === "object" &&
					typeof node.props.marker.__flowSvelteExpression === "string") {
				var marker = String(node.props.id || node.id || "callSequence");
				diagnostics.push({
					severity: "error",
					code: "FRONTEND_CALLSEQUENCE_MARKER_STATIC_REQUIRED",
					message: "CallSequence marker is a stable source identity and cannot be a browser expression.",
					path: String(node.sourceMutationPath || "") + ".props.marker",
					suggestedValue: marker,
					fix: { op: "replace", path: String(node.sourceMutationPath || "") + ".props.marker", value: marker }
				});
			}
			var actionTraits = node.traits || [];
			if (actionTraits.indexOf("ui.action") !== -1 || actionTraits.indexOf("ui.action.variable") !== -1) {
				Object.keys(node.props || {}).forEach(function (property) {
					var value = node.props[property];
					if (property === "marker" || !value || typeof value !== "object" || value.mode !== "expression") return;
					var expression = String(value.expression || "").trim();
					// a value the frontbuilder composes from the sources visible here (event, page, layout, route, a call by its
					// $$id, a ForEach item, a snippet parameter) runs in actions
					if (flowSvelteLitePortableExpression(expression, function (first) {
						return first === "event" || first === "page" || first === "layout" || first === "route" || actionIds[first] === true ||
							snippetParameters[first] === true || (scopes || []).some(function (scope) {
								return first === scope.id || first === scope.item || first === scope.index;
							});
					})) return;
					var suggestedReference = /^[A-Za-z_$][A-Za-z0-9_$]*(?:(?:\.[A-Za-z_$][A-Za-z0-9_$]*)|(?:\[\d+\]))*$/.test(expression)
						? "@" + expression : "";
					var propertyPath = String(node.sourceMutationPath || "") + ".props." + property;
					var actionDiagnostic = {
						severity: "error",
						code: "FRONTEND_ACTION_EXPRESSION_NOT_PORTABLE",
						message: "Client action " + String(node.id || node.tag || "node") + " property " + property + " does not execute free browser expressions. Use a literal, a schema-backed source, or a dual-target Flow block.",
						nodeId: String(node.id || ""),
						expression: expression.replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`/g, "<literal>").slice(0, 200),
						path: propertyPath
					};
					if (suggestedReference) {
						actionDiagnostic.suggestedReference = suggestedReference;
						actionDiagnostic.fix = { op: "replace", path: propertyPath, value: suggestedReference };
					}
					diagnostics.push(actionDiagnostic);
				});
			}
			var nextScopes = scopes || [];
			if (node && node.props && node.props.kind === "each") {
				nextScopes = nextScopes.concat({
					id: String(node.id || ""),
					item: String(node.props.context || "item"),
					index: String(node.props.index || "index")
				});
			}
			(node && node.children || []).forEach(function (child) { visit(child, nextScopes); });
		}
		visit(root, []);
		return diagnostics;
	}

	function flowSvelteLiteParseElements(source) {
		source = String(source || "")
			.replace(/<script\b[\s\S]*?<\/script>/g, "")
			.replace(/<style\b[\s\S]*?<\/style>/g, "");
		var root = { tag: "__root", attrs: {}, children: [] };
		var stack = [root];
		var re = /<\/?([A-Za-z][A-Za-z0-9_]*)\b([^>]*?)(\/?)>/g;
		var match;
		while ((match = re.exec(source)) !== null) {
			var full = match[0];
			var tag = match[1];
			var closing = full.indexOf("</") === 0;
			if (closing) {
				for (var i = stack.length - 1; i > 0; i--) {
					if (stack[i].tag === tag) {
						stack.length = i;
						break;
					}
				}
				continue;
			}
			var node = {
				tag: tag,
				attrs: flowSvelteLiteParseAttributes(match[2]),
				children: []
			};
			stack[stack.length - 1].children.push(node);
			if (full.charAt(full.length - 2) !== "/") {
				stack.push(node);
			}
		}
		return root.children;
	}

	function flowSvelteLiteBuildChildren(elements, arrayPath, sourcePath) {
		var out = [];
		(elements || []).forEach(function (element) {
			var node = flowSvelteLiteBuildNode(element, arrayPath + "[" + out.length + "]", sourcePath);
			if (node) {
				out.push(node);
			}
		});
		return out;
	}

	function flowSvelteLiteBuildNode(element, path, sourcePath) {
		var slotName = flowSvelteLiteSlotName(element.tag);
		if (slotName) {
			return flowSvelteLiteSlot(slotName, path, flowSvelteLiteBuildChildren(element.children, path + ".children", sourcePath), sourcePath);
		}
		var props = normalizeTree(element.attrs || {});
		var kind = flowSvelteLiteTagKind(element.tag, props);
		var propertyDefinitions = flowSvelteLitePropertyDefinitions(kind);
		flowSvelteLiteNormalizeAttributeModes(props, propertyDefinitions);
		var direct = [];
		var slots = {};
		(element.children || []).forEach(function (child) {
			var childSlot = flowSvelteLiteSlotName(child.tag);
			if (childSlot) {
				slots[childSlot] = flowSvelteLiteBuildChildren(child.children, path + ".slots." + childSlot + ".children", sourcePath);
			} else {
				direct.push(child);
			}
		});
		if (/^on[A-Z]/.test(kind) && direct.length && !slots.actions) {
			slots.actions = flowSvelteLiteBuildChildren(direct, path + ".slots.actions.children", sourcePath);
		}
		if (kind === "callSequence" && direct.length && !slots.variables) {
			slots.variables = flowSvelteLiteBuildChildren(direct, path + ".slots.variables.children", sourcePath);
		}
		if (kind === "table" && direct.length && !slots.columns) {
			slots.columns = flowSvelteLiteBuildChildren(direct, path + ".slots.columns.children", sourcePath);
		}
		flowSvelteLiteDefaultSlotNames(kind).forEach(function (name) {
			if (!slots[name]) {
				slots[name] = [];
			}
		});
		var slotChildren = [];
		var slotDefinitions = {};
		Object.keys(slots).forEach(function (name) {
			slotChildren.push(flowSvelteLiteSlot(name, path, slots[name], sourcePath));
			slotDefinitions[name] = flowSvelteLiteSlotDefinition(name, path + ".slots." + name + ".children");
		});
		var sourceExplicitId = props.id !== undefined && props.id !== null && String(props.id) !== "";
		var id = String(props.id || props.name || kind || "node");
		props.kind = kind;
		if (props.id === undefined && !(/^on[A-Z]/.test(kind) || kind === "variable" || kind === "column" || kind === "dataBinding")) {
			props.id = id;
		}
		return {
			id: id,
			kind: flowSvelteLiteTreeKind(kind),
			sourceExplicitId: sourceExplicitId,
			type: String(element.tag || kind),
			tag: String(element.tag || ""),
			label: flowSvelteLiteLabel(kind, element.tag, props, flowSvelteLiteStateOwner(sourcePath)),
			sourcePath: sourcePath,
			sourceMutationPath: path,
			sourceWritable: true,
			props: props,
			propertyDefinitions: propertyDefinitions,
			traits: flowSvelteLiteTraits(kind),
			slots: slotDefinitions,
			children: slotChildren
		};
	}

	function flowSvelteLiteComponentRoot(sourcePath, source) {
		if (String(source || "").indexOf("<FlowComponent") < 0) {
			return null;
		}
		var elements = flowSvelteLiteParseElements(source);
		var rootElement = null;
		(elements || []).forEach(function (element) {
			if (!rootElement && element.tag === "FlowComponent") {
				rootElement = element;
			}
		});
		if (!rootElement) {
			return null;
		}
		var props = normalizeTree(rootElement.attrs || {});
		var id = String(props.id || "component");
		var label = String(props.label || props.title || id);
		var rootPath = "frontAst";
		var structure = null;
		(rootElement.children || []).forEach(function (child) {
			if (!structure && flowSvelteLiteSlotName(child.tag) === "structure") {
				structure = flowSvelteLiteSlot("structure", rootPath,
					flowSvelteLiteBuildChildren(child.children, rootPath + ".slots.structure.children", sourcePath), sourcePath);
			}
		});
		if (!structure) {
			structure = flowSvelteLiteSlot("structure", rootPath, [], sourcePath);
		}
		props.id = id;
		props.label = label;
		return {
			id: id,
			kind: "frontendComponent",
			type: "component",
			tag: "FlowComponent",
			label: label,
			sourcePath: sourcePath,
			sourceMutationPath: rootPath,
			sourceWritable: true,
			props: props,
			traits: ["definition.uiBlock", "ui.container"],
			slots: {
				structure: flowSvelteLiteSlotDefinition("structure", rootPath + ".slots.structure.children")
			},
			children: [structure]
		};
	}

	function addFrontendFlowSvelteBlockTree(parent, block, path, settings, request) {
		if (!isFlowSvelteFrontendBlock(block)) {
			return false;
		}
		var sourcePath = String(block && (block.file || block.sourcePath) || "");
		if (!sourcePath) {
			return true;
		}
		var sourceFile = new File(sourcePath);
		// A component created in the Studio is a working copy until saved.
		if (env.sourceView ? !env.sourceView(request).isFile(sourceFile)
			: !sourceFile.isFile() && frontendDraftForFile(request, sourceFile) === null) {
			return true;
		}
		// A component written in Svelte code (described by its _meta header) is edited as
		// source: only a <FlowComponent> is authored as a tree.
		if (!/<FlowComponent\b/.test(frontendModelSource(request, sourceFile))) {
			return false;
		}
		try {
			var sourceRequest = Object.assign({}, request || {}, {
				sourceTree: true,
				includeBindings: false
			});
			var document = frontendModelDocument(sourceRequest, sourceFile, settings);
			var roots = document && document.tree && document.tree.children || [];
			var frontAstRoot = roots.length ? roots[0] : null;
			if (!frontAstRoot) {
				return false;
			}
			projectingPage(document, sourceRequest, function () {
				addFrontendAuthoringNode(parent, frontAstRoot,
					path + ".nodes." + safeVirtualName("node", frontAstRoot.id || "component"), sourceFile);
			});
		} catch (e) {
			var source = sourceDefinitionForFile(sourcePath, "flow-svelte");
			source.error = String(e && e.message || e);
			parent.children.push(virtualNode("implementationError", "error", "flow-svelte",
				path + ".implementationError", "Invalid flow.svelte",
				compact(source), compact(sourceObjectInfo(source, sourcePropertyDefinitions(),
					["implementationKind", "sourceRelativePath", "sourceOrigin", "sourceWritable", "error"])), "mdi:alert-outline"));
		}
		return true;
	}

	function addFrontendBlockImplementation(parent, block, path, settings) {
		var sourcePath = block.file || block.sourcePath || "";
		var source = sourceDefinitionForFile(sourcePath, block.runtime || "svelte");
		var implementation = normalizeTree(block.implementation || {});
		Object.keys(implementation).forEach(function (key) {
			if (source[key] === undefined) {
				source[key] = implementation[key];
			}
		});
		if (source.sourceWritable) {
			source.sourceMutationPath = source.sourceMutationPath || "widgets";
			source.frontendInsertSourcePath = source.sourcePath;
			source.frontendInsertMutationPath = "widgets";
		}
		var sourceInfo = sourceObjectInfo(source, sourcePropertyDefinitions(),
			["implementationKind", "sourceRelativePath", "sourceOrigin", "sourceWritable", "readOnly",
				"frontendInsertSourcePath", "frontendInsertMutationPath"]);
		var implementationNode = virtualNode("implementation", "frontendBlockImplementation", block.runtime || "svelte",
			path + ".implementation", "Implementation",
			compact(source), compact(sourceInfo), "mdi:file-code-outline");
		parent.children.push(implementationNode);
	}

	function frontendItemInfo(file, mutationPath, definitions, order, sourceTargetsIncluded) {
		var allDefinitions = sourceTargetsIncluded ? definitions : frontendSourceTargetPropertyDefinitions(definitions);
		var info = plainSourceObjectInfo(frontendSourceInfo(file, "frontend-model", mutationPath), allDefinitions, order);
		info.frontendModelPath = mutationPath || "";
		return info;
	}

	function frontendContainerInfo(file, mutationPath, insertMutationPath, definitions, order, sourceTargetsIncluded) {
		var info = frontendItemInfo(file, mutationPath, definitions, order, sourceTargetsIncluded);
		if (file) {
			info.frontendInsertSourcePath = String(file.getAbsolutePath());
			info.frontendInsertMutationPath = insertMutationPath || mutationPath || "";
		}
		return info;
	}

	function frontendSourceTargetPropertyDefinitions(definitions) {
		var out = {};
		Object.keys(definitions || {}).forEach(function (key) {
			out[key] = definitions[key];
		});
		out.frontendInsertSourcePath = propertyDefinition("Insert source path", "Information",
			"Internal source file used when a child UI block is inserted from the palette.",
			{ readOnly: true, hidden: true });
		out.frontendInsertMutationPath = propertyDefinition("Insert mutation path", "Information",
			"Internal mutation path used when a child UI block is inserted from the palette.",
			{ readOnly: true, hidden: true });
		out.traits = propertyDefinition("Traits", "Authoring", "Low-code authoring traits exposed by this node.",
			{ readOnly: true, hidden: true });
		out.slots = propertyDefinition("Slots", "Authoring", "Low-code authoring child slots exposed by this node.",
			{ readOnly: true, hidden: true });
		return out;
	}

	function frontendArray(value) {
		if (Object.prototype.toString.call(value) === "[object Array]") {
			return value.slice();
		}
		if (typeof value === "string" && value) {
			return [value];
		}
		return [];
	}

	function frontendSlot(label, accepts, mutationPath, writable) {
		var slot = {
			label: label,
			accepts: frontendArray(accepts),
			sourceMutationPath: String(mutationPath || "")
		};
		if (writable !== undefined && writable !== null) {
			slot.sourceWritable = writable !== false;
		}
		return slot;
	}

	function frontendActionParametersPath(node) {
		var path = String(node && node.sourceMutationPath || "");
		return path ? path + ".parameters" : "";
	}

	function frontendAuthoringTraits(node) {
		var traits = frontendArray(node && node.traits);
		if (node && node.traits !== undefined) {
			return traits;
		}
		var kind = String(node && node.kind || "");
		var type = String(node && node.type || "");
		if (kind === "frontendDirectiveBlock" || type === "if" || type === "each" || type === "await") {
			return ["ui.directive", "ui.container"];
		}
		if (kind === "frontendDirectiveBranch" || type === "else" || type === "elseIf") {
			return ["ui.directive.branch", "ui.container"];
		}
		if (kind === "frontendEventBlock") {
			return ["ui.event", "ui.container"];
		}
		if (kind === "frontendEvents" || type === "events" || kind === "frontendDataBindings" || type === "data") {
			return ["ui.container"];
		}
		if (kind === "frontendActionBlock") {
			return ["ui.action"];
		}
		if (kind === "frontendActionVariables" || type === "variables" || kind === "frontendColumns" || type === "columns") {
			return ["ui.container"];
		}
		if (kind === "frontendActionVariable") {
			return ["ui.action.variable"];
		}
		if (kind === "frontendDataBlock") {
			return ["ui.data.binding", "ui.table.column"];
		}
		if (kind === "frontendRoutes" || kind === "frontendRouteRoot" || kind === "frontendRouteGroup"
			|| kind === "frontendRouteSegment" || kind === "frontendRouteChildren") {
			return ["route.container"];
		}
		if (kind === "frontendStructure" || kind === "frontendSlot" || kind === "frontendWidgetRoot") {
			return ["ui.container"];
		}
		if (kind === "frontendWidget" || node && node.sourceMutationPath) {
			return ["ui.block"];
		}
		return [];
	}

	function frontendAuthoringSlots(node) {
		var explicit = node && node.slots;
		if (explicit && typeof explicit === "object") {
			return normalizeTree(explicit);
		}
		var slots = {};
		var kind = String(node && node.kind || "");
		var type = String(node && node.type || "");
		var path = String(node && node.sourceMutationPath || "");
		var writable = node && node.sourceWritable;
		if (kind === "frontendRoutes" || kind === "frontendRouteRoot" || kind === "frontendRouteGroup"
			|| kind === "frontendRouteSegment" || kind === "frontendRouteChildren") {
			slots.routes = frontendSlot("Routes", ["definition.routePage", "definition.routeLayout", "definition.routeFolder"], "", writable);
		}
		if (kind === "frontendTranslations") {
			slots.translations = frontendSlot("Translations", ["definition.translationSource"], "", writable);
		}
		if (kind === "frontendStructure" || kind === "frontendSlot" || kind === "frontendWidgetRoot"
			|| kind === "frontendPage" || kind === "frontendRouteLayout" || kind === "frontendComponent") {
			slots.structure = frontendSlot("Structure", ["ui.block", "ui.directive"], frontendNodeInsertMutationPath(node), writable);
		}
		if (String(type).toLowerCase() === "button" || String(kind).toLowerCase() === "button") {
			slots.events = frontendSlot("Events", ["ui.event"], path ? path + ".events" : "", writable);
		}
		if (kind === "frontendEvents") {
			slots.events = frontendSlot("Events", ["ui.event"], path, writable);
		}
		if (kind === "frontendEventBlock") {
			slots.actions = frontendSlot("Actions", ["ui.action"], path ? path + ".actions" : "", writable);
		}
		if (kind === "frontendDirectiveBranch" || type === "else" || type === "elseIf") {
			slots.structure = frontendSlot("Structure", ["ui.block", "ui.directive"], path ? path + ".children" : "", writable);
		}
		if (kind === "frontendActionBlock") {
			slots.variables = frontendSlot("Variables", ["ui.action.variable"], frontendActionParametersPath(node), writable);
		}
		if (kind === "frontendActionVariables") {
			slots.variables = frontendSlot("Variables", ["ui.action.variable"], path, writable);
		}
		if (kind === "frontendDataBindings") {
			slots.data = frontendSlot("Data", ["ui.data.binding"], path, writable);
		}
		if (kind === "frontendColumns") {
			slots.columns = frontendSlot("Columns", ["ui.table.column"], path, writable);
		}
		if (kind === "frontendDirectiveBlock" || type === "if" || type === "each" || type === "await") {
			if (type === "each") {
				slots.default = frontendSlot("Each", ["ui.block", "ui.directive"], path ? path + ".children" : "", writable);
			} else if (type === "await") {
				slots.pending = frontendSlot("Pending", ["ui.block", "ui.directive"], path ? path + ".pending" : "", writable);
				slots.then = frontendSlot("Then", ["ui.block", "ui.directive"], path ? path + ".then" : "", writable);
				slots.catch = frontendSlot("Catch", ["ui.block", "ui.directive"], path ? path + ".catch" : "", writable);
			} else {
				slots.then = frontendSlot("Then", ["ui.block", "ui.directive"], path ? path + ".then" : "", writable);
				slots.else = frontendSlot("Else", ["ui.block", "ui.directive"], path ? path + ".else" : "", writable);
				slots.branches = frontendSlot("Branches", ["ui.directive.branch"], path ? path + ".branches" : "", writable);
			}
		}
		return slots;
	}

	function addFrontendAuthoringTree(builder, tree, path, modelFile, request) {
		(tree.children || []).forEach(function (node, index) {
			addFrontendAuthoringNode(builder, node, path + "." + frontendAuthoringPathSegment(node, index), modelFile, request);
		});
	}

	function addFrontendAuthoringCatalogMirror(catalog, tree, path, modelFile, request) {
		var mirrored = 0;
		(tree.children || []).forEach(function (node, index) {
			if (String(node && node.kind || "") !== "frontendLibrary" && String(node && node.type || "") !== "library") {
				return;
			}
			addFrontendAuthoringNode(catalog, node, path + "." + frontendAuthoringPathSegment(node, index), modelFile, request);
			mirrored++;
		});
		if (mirrored) {
			var definition = {};
			try {
				definition = JSON.parse(String(catalog.definition || "{}"));
			} catch (e) {
				definition = {};
			}
			definition.authoringMirror = true;
			definition.authoringLibraryCount = mirrored;
			catalog.definition = compact(definition);
		}
	}

	function normalizeFrontendFlowSvelteRootNode(node, sourceFile) {
		if (!node || String(node.kind || "") !== "frontendComponent" || !sourceFile) {
			return node;
		}
		var mutationPath = String(node.sourceMutationPath || "");
		var insertPath = String(node.frontendInsertMutationPath || "") || frontendSlotMutationPath(node, ["structure"]);
		if (mutationPath.indexOf("frontAst") === 0 || insertPath.indexOf("frontAst") === 0) {
			return node;
		}
		if (!String(sourceFile.getName()).endsWith(".flow.svelte")) {
			return node;
		}
		try {
			var sourceKey = String(sourceFile.getAbsolutePath());
			var root;
			if (Object.prototype.hasOwnProperty.call(frontendFlowSvelteRoots, sourceKey)) {
				root = frontendFlowSvelteRoots[sourceKey];
			} else {
				root = flowSvelteLiteComponentRoot(sourceKey,
					env.sources ? env.sources.read(sourceFile) : String(FileUtils.readFileToString(sourceFile, "UTF-8")));
				frontendFlowSvelteRoots[sourceKey] = root || null;
			}
			if (!root) {
				return node;
			}
			node.label = root.label || node.label;
			node.sourceMutationPath = root.sourceMutationPath || "frontAst";
			node.frontendInsertSourcePath = String(sourceFile.getAbsolutePath());
			node.frontendInsertMutationPath = frontendSlotMutationPath(root, ["structure"]) || "frontAst.slots.structure.children";
			if (node.slots === undefined) node.slots = normalizeTree(root.slots || {});
			node.traits = node.traits || root.traits;
			node.props = Object.assign({}, node.props || {});
			if (root.props && root.props.label !== undefined && node.props.label === undefined) {
				node.props.label = root.props.label;
			}
		} catch (e) {
		}
		return node;
	}

	function normalizeFrontendRouteSourceNode(node, sourceFile) {
		if (!node) {
			return node;
		}
		var kind = String(node.kind || "");
		if (kind !== "frontendPage" && kind !== "frontendRouteLayout") {
			return node;
		}
		if (!sourceFile || !String(sourceFile.getName()).endsWith(".flow.svelte")) {
			return node;
		}
		if ((kind === "frontendPage" || kind === "frontendRouteLayout") && !node.sourceMutationPath) {
			node.sourceMutationPath = "frontAst";
		}
		return node;
	}

	function frontendAuthoringPathSegment(node, index) {
		node = node || {};
		if (node.projectionId) return safeVirtualName("node", node.projectionId);
		var stableId = node.sourceExplicitId === false ? null : node.id;
		if (stableId !== undefined && stableId !== null && String(stableId) !== "") {
			return safeVirtualName("node", stableId);
		}
		return safeVirtualName("node", node.type || node.kind || "node") + "_" + index;
	}

	function frontendProjectedChildren(node, path) {
		var children = node && node.children || [];
		if (children.length !== 1) {
			return {
				children: children,
				path: path
			};
		}
		var slot = children[0] || {};
		var kind = String(slot.kind || "");
		if (kind !== "frontendSlot" && kind !== "frontendSnippetBlock") {
			return {
				children: children,
				path: path
			};
		}
		return {
			children: slot.children || [],
			path: path + "." + frontendAuthoringPathSegment(slot, 0)
		};
	}

	function addFrontendAuthoringNode(parent, node, path, modelFile, request) {
		var rootProjection = frontendAuthoringDepth === 0;
		if (rootProjection) {
			frontendAuthoringDurations = {};
		}
		frontendAuthoringDepth++;
		try {
			return projectingInside(node, function () { return addFrontendAuthoringNodeMeasured(parent, node, path, modelFile, request); });
		} finally {
			frontendAuthoringDepth--;
			if (rootProjection) {
				flushFrontendAuthoringDurations();
			}
		}
	}

	function addFrontendAuthoringNodeMeasured(parent, node, path, modelFile, request) {
		node = node || {};
		var sourceFile = measureFrontendAuthoring("sourceFile", function () {
			return frontendNodeSourceFile(node, modelFile);
		});
		measureFrontendAuthoring("normalize", function () {
			normalizeFrontendFlowSvelteRootNode(node, sourceFile);
			normalizeFrontendRouteSourceNode(node, sourceFile);
		});
		var mutationPath = String(node.sourceMutationPath || "");
		var insertMutationPath = measureFrontendAuthoring("insertPath", function () {
			return frontendNodeInsertMutationPath(node);
		});
		var definitions = measureFrontendAuthoring("propertyDefinitions", function () {
			return withChoices(frontendAuthoringPropertyDefinitions(node), node.props);
		});
		var order = measureFrontendAuthoring("propertyOrder", function () {
			return frontendAuthoringPropertyOrder(node, definitions);
		});
		var called = frontendDefaultCall(definitions, node.props || {});
		if (called) {
			definitions = Object.assign({}, definitions, { calls: propertyDefinition("Calls", "Information",
				"The Flow this component calls for its data and its changes: its rules are there.", { readOnly: true }) });
			order = order.concat(["calls"]);
		}
		var info = measureFrontendAuthoring("info", function () {
			return insertMutationPath
				? frontendContainerInfo(sourceFile, mutationPath, insertMutationPath, definitions, order, true)
				: frontendItemInfo(sourceFile, mutationPath, definitions, order, true);
		});
		measureFrontendAuthoring("sourceTargets", function () {
			applyFrontendAuthoringSourcePath(info, node);
			applyFrontendAuthoringInsertTarget(info, node);
		});
		if (node.sourceWritable === false || request && (request.sourceWritable === false || request.readOnly === true || request.readOnlyReference === true)) {
			info.sourceWritable = false;
			info.readOnly = true;
			info.readOnlyReference = !!(request && request.readOnlyReference);
		}
		if (node.descriptorId) info.descriptorId = String(node.descriptorId);
		if (called) info.calls = called;
		var texts = propertyTexts(definitions, node.props);
		if (texts) info.propertyTexts = texts;
		// what a property reads, as the source writes it and the tree shows it (@page.reason)
		if (node.valueTexts) info.valueTexts = node.valueTexts;
		var entity = namedEntity(definitions, node.props || {});
		if (entity) info.targetPath = "entities." + entity;
		// the errors and warnings that name this node (tellFrontendNodeDiagnostics)
		if (node.diagnostics && node.diagnostics.length) info.diagnostics = node.diagnostics;
		var definition = measureFrontendAuthoring("definition", function () {
			return frontendAuthoringDefinition(node);
		});
		// sourceKind identifies an authored AST node, unlike navigation and slot wrappers.
		if (node.renameMutation && info.sourceWritable !== false) {
			info.renameValue = String(node.renameValue || "");
			info.renameMutation = normalizeTree(node.renameMutation);
		} else if (node.sourceKind && node.id && mutationPath && info.sourceWritable !== false) {
			info.renameValue = String(node.id);
			info.renameMutation = { op: "replace", path: mutationPath + ".id",
				selectionMutationPath: mutationPath };
		}
		measureFrontendAuthoring("traitsSlots", function () {
			if (node.parentSlot !== undefined) {
				info.parentSlot = normalizeTree(node.parentSlot);
			}
			var traits = frontendAuthoringTraits(node);
			var slots = frontendAuthoringSlots(node);
			if (info.sourceWritable === false) Object.keys(slots).forEach(function (key) { slots[key].sourceWritable = false; });
			if (traits.length || node.traits !== undefined) {
				info.traits = traits;
				definition.traits = traits;
			}
			if (Object.keys(slots).length || node.slots !== undefined) {
				info.slots = slots;
				definition.slots = slots;
			}
		});
		var virtualKind = frontendAuthoringVirtualKind(node);
		var virtualType = String(node.type || node.kind || "frontendNode");
		var summary = String(node.label || node.name || node.id || virtualType || "Node");
		var pathName = String(path || "").split(".").pop();
		var virtual = measureFrontendAuthoring("serialize", function () {
			return virtualNodeFromPlain("authoring_" + safeVirtualName("node", pathName), virtualKind, virtualType,
				path, summary, definition, info, frontendAuthoringIcon(node));
		});
		parent.children.push(virtual);
		var projected = frontendProjectedChildren(node, path);
		projected.children.forEach(function (child, index) {
			addFrontendAuthoringNode(virtual, child, projected.path + "." + frontendAuthoringPathSegment(child, index), sourceFile || modelFile, request);
		});
	}

	// The Flow a component calls while the property that would name others is empty: the definition of this property says it
	// (calls: ".EntityGateway"). The tree goes to it, and its References list the component.
	function frontendDefaultCall(definitions, props) {
		if (definitions && definitions.calls) return "";
		var named = Object.keys(definitions || {}).filter(function (key) { return definitions[key] && typeof definitions[key].calls === "string"; })[0];
		return named && (props[named] === undefined || props[named] === null || props[named] === "") ? definitions[named].calls : "";
	}

	// The entity a component names (choices: "entities"), of its project or of the one targetProject names: the tree goes to
	// it rather than to the Flow the component calls by itself
	// The objects and lists of a node as its author writes them, by property: { id: local.row.key, state: "OPEN" }. The
	// stored value of a step keeps its expressions in texts ("${local.row.key}"), which only the pickers read; a page
	// keeps an expression in an envelope, which has its own text. A value that would not be read back is left as stored.
	function propertyTexts(definitions, props) {
		var texts = null;
		function enveloped(value) {
			return !!value && typeof value === "object" && (value.mode !== undefined || Object.keys(value).some(function (key) { return enveloped(value[key]); }));
		}
		Object.keys(definitions || {}).forEach(function (key) {
			var definition = definitions[key] || {}, path = String(definition.definitionPath || "props." + key);
			var value = path.indexOf("props.") === 0 ? (props || {})[path.substring(6)] : null;
			if (!value || typeof value !== "object" || !Object.keys(value).length) return;
			// The object of a step holds its expressions entry by entry. One stored as the object of a page is, which the
			// block receives as such, is left as it is stored: shown as its expression, it would pass for a good one.
			var page = definition.catalogProperty === true, object = /^(object|fields)$/.test(definition.kind || definition.type);
			var step = /^(expression|template|value)$/.test(definition.kind) || object && !page;
			if (object && !page && value.mode === "expression" && value.expression !== undefined && Object.keys(value).length === 2) return;
			if (page && object && value.mode === "expression" && /^\s*\{/.test(String(value.expression || ""))) {
				(texts = texts || {})[key] = String(value.expression);
				return;
			}
			if (!step && (!/^(object|array|fields)$/.test(definition.kind || definition.type) || enveloped(value))) return;
			var text = env.flowScriptValueText(value, step);
			if (text !== null) (texts = texts || {})[key] = text;
		});
		return texts;
	}

	function namedEntity(definitions, props) {
		var key = Object.keys(definitions || {}).filter(function (name) { return definitions[name] && definitions[name].choices === "entities"; })[0];
		return key && /^[A-Za-z_]\w*$/.test(String(props[key] || "")) ? String(props[key]) : "";
	}

	function applyFrontendAuthoringSourcePath(info, node) {
		if (!info || !node || !node.sourcePath) {
			return info;
		}
		info.sourcePath = String(node.sourcePath);
		// where the Studio shows the object in the source of its page (a step of a Flow has it in its debugTarget)
		if (node.sourceLine > 0) info.sourceLine = Number(node.sourceLine);
		if (node.sourceRelativePath) {
			info.sourceRelativePath = String(node.sourceRelativePath);
		}
		if (node.sourcePropertyMutationPaths && typeof node.sourcePropertyMutationPaths === "object") {
			info.sourcePropertyMutationPaths = normalizeTree(node.sourcePropertyMutationPaths);
		}
		if (node.sourceVersion === 2) {
			var codec = env.sourceAttributeNameCodec();
			var paths = {};
			Object.keys(node.sourcePropertyMutationPaths || {}).forEach(function (name) {
				paths[codec.encode("property", name)] = node.sourcePropertyMutationPaths[name];
			});
			["id", "disabled", "comment", "out"].forEach(function (name) {
				paths[codec.encode("engine", name)] = node.sourceMutationPath + "." + name;
			});
			info.sourcePropertyMutationPaths = paths;
		}
		omitDerivedPropertyMutationPaths(info);
		return info;
	}

	// A property mutation path equal to the node path plus the property definitionPath
	// is the default: consumers derive it (FlowVirtualObject does), so it is not sent.
	function derivedPropertyMutationPath(info, key) {
		var definition = info && info.propertyDefinitions && info.propertyDefinitions[key];
		var base = String(info && info.sourceMutationPath || "");
		var definitionPath = String(definition && definition.definitionPath || "");
		return base && definitionPath ? base + "." + definitionPath : "";
	}

	function omitDerivedPropertyMutationPaths(info) {
		var paths = info && info.sourcePropertyMutationPaths;
		if (!paths || typeof paths !== "object") {
			return;
		}
		Object.keys(paths).forEach(function (key) {
			if (String(paths[key]) === derivedPropertyMutationPath(info, key)) {
				delete paths[key];
			}
		});
		if (!Object.keys(paths).length) {
			delete info.sourcePropertyMutationPaths;
		}
	}

	function applyFrontendAuthoringInsertTarget(info, node) {
		if (!info || !node) {
			return info;
		}
		var sourcePath = String(node.frontendInsertSourcePath || "");
		var mutationPath = node.slots !== undefined ? frontendNodeInsertMutationPath(node)
			: String(node.frontendInsertMutationPath || "");
		if (sourcePath) {
			info.frontendInsertSourcePath = sourcePath;
		}
		if (mutationPath) {
			info.frontendInsertMutationPath = mutationPath;
		}
		return info;
	}

	function frontendNodeSourceFile(node, fallback) {
		var sourcePath = String(node && node.sourcePath || "");
		if (!sourcePath) {
			return fallback || null;
		}
		if (Object.prototype.hasOwnProperty.call(frontendNodeSourceFiles, sourcePath)) {
			return frontendNodeSourceFiles[sourcePath] || fallback || null;
		}
		var file = new File(sourcePath);
		// A source created in the Studio is a working copy until saved: it is its own file, not the model.
		frontendNodeSourceFiles[sourcePath] = (env.sources ? env.sources.isFile(file) : file.isFile()) ? file : null;
		return frontendNodeSourceFiles[sourcePath] || fallback || null;
	}

	function frontendNodeInsertMutationPath(node) {
		// A declared contract is authoritative, including closed and multi-slot nodes.
		// Only a single writable destination can be exposed as a default insertion path.
		if (node && node.slots !== undefined) {
			var declared = Object.keys(node.slots || {}).map(function (name) { return node.slots[name]; })
				.filter(function (slot) { return slot && slot.sourceWritable !== false && slot.sourceMutationPath
					&& (!Array.isArray(slot.accepts) || slot.accepts.length > 0); });
			return declared.length === 1 ? String(declared[0].sourceMutationPath) : "";
		}
		var kind = String(node && node.kind || "");
		var type = String(node && node.type || "");
		var explicitInsert = String(node && node.frontendInsertMutationPath || "");
		if (explicitInsert) {
			return explicitInsert;
		}
		var frontAstSlot = frontendFrontAstInsertMutationPath(node, kind, type);
		if (frontAstSlot) {
			return frontAstSlot;
		}
		if (kind === "frontendPage" || kind === "frontendRouteLayout" || kind === "frontendComponent") {
			return "widgets";
		}
		if (kind === "frontendStructure") {
			return String(node && node.sourceMutationPath || "widgets");
		}
		if (kind === "frontendEvents" || kind === "frontendDataBindings") {
			return String(node && node.sourceMutationPath || "");
		}
		if (kind === "frontendEventBlock") {
			var eventPath = String(node && node.sourceMutationPath || "");
			return eventPath ? eventPath + ".actions" : "";
		}
		if (kind === "frontendDirectiveBlock") {
			var directivePath = String(node && node.sourceMutationPath || "");
			return directivePath ? directivePath + ".then" : "";
		}
		if (kind === "frontendWidget") {
			var widgetPath = String(node && node.sourceMutationPath || "");
			return widgetPath ? widgetPath + ".events" : "";
		}
			if (kind === "frontendColumns" || kind === "frontendActionVariables") {
				return String(node && node.sourceMutationPath || "");
			}
			if (kind === "frontendActionBlock") {
				var actionPath = String(node && node.sourceMutationPath || "");
				return actionPath ? actionPath + ".parameters" : "";
			}
			if (kind === "frontendWidgetRoot") {
				return "widgets";
			}
		if (type === "page" || type === "layout" || type.indexOf("component") !== -1) {
			return "widgets";
		}
		return "";
	}

	function frontendFrontAstInsertMutationPath(node, kind, type) {
		var path = String(node && node.sourceMutationPath || "");
		if (path.indexOf("frontAst") !== 0) {
			return "";
		}
		if (kind === "frontendPage" || kind === "frontendRouteLayout" || kind === "frontendComponent") {
			return frontendSlotMutationPath(node, ["structure"]) || path;
		}
		if (kind === "frontendStructure" || kind === "frontendSlot") {
			return path;
		}
		if (String(type).toLowerCase() === "button" || String(kind).toLowerCase() === "button") {
			return frontendSlotMutationPath(node, ["events"]);
		}
		if (kind === "frontendEvents" || kind === "frontendDataBindings"
				|| kind === "frontendColumns" || kind === "frontendActionVariables") {
			return path;
		}
		if (kind === "frontendEventBlock") {
			return frontendSlotMutationPath(node, ["actions"]);
		}
		if (kind === "frontendActionBlock") {
			return frontendSlotMutationPath(node, ["variables"]);
		}
		if (kind === "frontendDirectiveBlock" || type === "if" || type === "each" || type === "await") {
			if (type === "each") {
				return frontendSlotMutationPath(node, ["default", "then", "structure"]);
			}
			if (type === "await") {
				return frontendSlotMutationPath(node, ["then", "pending", "catch", "structure"]);
			}
			return frontendSlotMutationPath(node, ["then", "structure"]);
		}
		return "";
	}

	function frontendSlotMutationPath(node, names) {
		var slots = node && node.slots;
		if (!slots || typeof slots !== "object") {
			return "";
		}
		for (var i = 0; i < names.length; i++) {
			var slot = slots[names[i]];
			var path = String(slot && slot.sourceMutationPath || "");
			if (path) {
				return path;
			}
		}
		return "";
	}

	function frontendAuthoringVirtualKind(node) {
		var kind = String(node && node.kind || "");
		if (kind === "frontendStructure") {
			return kind;
		}
		if (kind.indexOf("frontend") === 0) {
			return kind;
		}
		if (node && node.sourceMutationPath) {
			return "frontendWidget";
		}
		return "frontendWidget";
	}

	function frontendAuthoringDefinition(node) {
		var out = {};
		// outputs and resultSchema only feed the engine attribute contract ($$out),
		// resolved from the provider node. block stays: compact trees report it.
		var internal = {
			parentSlot: true,
			projectionId: true,
			category: true,
			descriptorId: true,
			diagnostics: true,
			icon: true,
			kind: true,
			label: true,
			outputs: true,
			resultSchema: true,
			sourceExplicitId: true,
			tag: true,
			type: true
		};
		Object.keys(node || {}).forEach(function (key) {
			if (key !== "children" && key !== "propertyDefinitions" && key !== "props" && key !== "traits" &&
					key !== "slots" && key !== "sourcePath" && key !== "sourceMutationPath" &&
					!internal[key] && key.indexOf("frontendInsert") !== 0 && key.indexOf("sourcePropertyMutation") !== 0) {
				out[key] = node[key];
			}
		});
		var props = node && node.props || {};
		if (node.sourceVersion === 2) {
			out.props = normalizeTree(props);
			return out;
		}
		Object.keys(props).forEach(function (key) {
			if (key !== "kind" && key !== "tag" && out[key] === undefined) {
				out[key] = props[key];
			}
		});
		return out;
	}

	function frontendAuthoringPropertyDefinitions(node) {
		var extra = node && node.propertyDefinitions || {};
		var visualNode = String(node && node.kind || "") === "frontendWidget";
		var props = node && node.props || {};
		var visibleProps = measureFrontendAuthoring("propertyDefinitions.visibleProps", function () {
			return Object.keys(props).map(function (key) {
				return key + ":" + (typeof props[key] === "boolean" ? "boolean" : "string");
			});
		});
		var cacheKey = measureFrontendAuthoring("propertyDefinitions.cacheKey", function () {
			return JSON.stringify([
				node.sourceVersion === 2,
				visualNode,
				String(node && node.kind || ""),
				String(node && node.type || ""),
				String(node && node.descriptorId || ""),
				String(node && node.block || ""),
				node.outputs,
				!!node.out,
				["sourceKind", "sourceVersion", "sourceRelativePath", "sourceWritable", "traits", "slots"]
					.filter(function (name) { return node[name] !== undefined; }),
				extra,
				visibleProps
			]);
		});
		if (Object.prototype.hasOwnProperty.call(frontendAuthoringPropertyDefinitionsCache, cacheKey)) {
			return frontendAuthoringPropertyDefinitionsCache[cacheKey];
		}
		var definitions = measureFrontendAuthoring("propertyDefinitions.resolve", function () {
			if (node.sourceVersion === 2) return frontendSourceV2PropertyDefinitions(node);
			var resolved = frontendAuthoringBasePropertyDefinitions(visualNode);
			Object.keys(extra || {}).forEach(function (key) {
				if (!unwrittenSynonym(extra[key], props[key])) resolved[key] = frontendPropertyDefinition(key, extra[key]);
			});
			// Raw projection data (counts, route flags, paths...) is not an editor
			// contract. Only the owning provider may declare editable properties.
			return frontendSourceTargetPropertyDefinitions(resolved);
		});
		try {
			measureFrontendAuthoring("propertyDefinitions.compact", function () {
				Object.defineProperty(definitions, "__flowCompactJson", {
					value: compactPlain(definitions),
					enumerable: false
				});
			});
		} catch (ignored) {
		}
		frontendAuthoringPropertyDefinitionsCache[cacheKey] = definitions;
		return definitions;
	}

	// A synonym is only another way to write a property: its field shows where the source has it, never beside an empty one.
	function unwrittenSynonym(descriptor, value) {
		return !!(descriptor && descriptor.aliasOf) && (value === undefined || value === null || value === "");
	}

	function frontendSourceV2PropertyDefinitions(node) {
		var codec = env.sourceAttributeNameCodec();
		var extra = node.propertyDefinitions || {};
		var props = node.props || {};
		var definitions = {};
		// in the order of the block, whichever the source sets
		Object.keys(Object.assign({}, extra, props)).forEach(function (name) {
			if (unwrittenSynonym(extra[name], props[name])) return;
			var key = codec.encode("property", name);
			// An attribute its block does not declare is kept as written, but said unused.
			var descriptor = extra[name] || { type: typeof props[name] === "boolean" ? "boolean" : "string",
				description: "Not a property of this block: kept as written in the source, but unused. Remove it." };
			definitions[key] = frontendPropertyDefinition(name, descriptor);
			definitions[key].definitionPath = "props." + name;
		});
		var engineFields = env.nodeEngineProperties(node, node.outputs);
		["id", "disabled", "comment", "out"].forEach(function (name) {
			var key = codec.encode("engine", name);
			definitions[key] = resolvedPropertyDefinition(engineFields[name]);
			definitions[key].definitionPath = name;
		});
		// Technical data is explicitly described by the provider, never inferred
		// as an editable property by a Studio host. Keep business names independent.
		var information = frontendAuthoringBasePropertyDefinitions(false);
		information.sourceKind = propertyDefinition("Source kind", "Information", "Internal source node kind.", { readOnly: true, hidden: true });
		information.sourceVersion = propertyDefinition("Source version", "Information", "Internal source format version.", { readOnly: true, hidden: true });
		Object.keys(information).forEach(function (name) {
			if (name === "id" || node[name] === undefined) return;
			var key = name;
			while (Object.prototype.hasOwnProperty.call(definitions, key)) key = "_" + key;
			definitions[key] = resolvedPropertyDefinition(information[name]);
			definitions[key].definitionPath = name;
		});
		// Which block or component this node is: the Flow block id (date.format), else its catalog descriptor.
		var blockPath = node.block !== undefined ? "block" : node.descriptorId !== undefined ? "descriptorId" :
			node.type !== undefined ? "type" : "";
		if (blockPath) {
			var blockKey = "blockType";
			while (Object.prototype.hasOwnProperty.call(definitions, blockKey)) blockKey = "_" + blockKey;
			definitions[blockKey] = resolvedPropertyDefinition(propertyDefinition("Block type", "Information",
				"Flow block or component implemented by this node.", { readOnly: true }));
			definitions[blockKey].definitionPath = blockPath;
		}
		return definitions;
	}

	function frontendAuthoringBasePropertyDefinitions(visualNode) {
		var cache = visualNode ? frontendVisualBaseDefinitions : frontendBaseDefinitions;
		if (!cache) {
			cache = {
				id: propertyDefinition("Name", "Information", "Projected object name.", { readOnly: true, hidden: visualNode }),
				kind: propertyDefinition("Kind", "Information", "Low-code object kind.", { readOnly: true, hidden: true }),
				sourceRelativePath: propertyDefinition("Relative path", "Information", "Project-relative source path.", { readOnly: true }),
				sourceWritable: propertyDefinition("Writable", "Information", "Whether this source can be edited.", { readOnly: true }),
				traits: propertyDefinition("Traits", "Authoring", "Low-code authoring traits exposed by this node.", { readOnly: true, hidden: true }),
				slots: propertyDefinition("Slots", "Authoring", "Low-code authoring child slots exposed by this node.", { readOnly: true, hidden: true }),
				sourcePropertyMutationPaths: propertyDefinition("Property mutation paths", "Information", "Internal per-property source mutation paths.", { readOnly: true, hidden: true })
			};
			if (visualNode) {
				frontendVisualBaseDefinitions = cache;
			} else {
				frontendBaseDefinitions = cache;
			}
		}
		var definitions = {};
		Object.keys(cache).forEach(function (key) {
			definitions[key] = cache[key];
		});
		return definitions;
	}

	function frontendAuthoringPropertyOrder(node, definitions) {
		// what the component is for comes first, then its styling, then what every node has
		var first = node && node.sourceVersion === 2 ? ["$$id"] : ["id"], last = ["class", "style", "$$out", "$$comment", "$$disabled"];
		function present(name) { return definitions[name] !== undefined; }
		return first.filter(present)
			.concat(Object.keys(definitions).filter(function (name) { return first.indexOf(name) < 0 && last.indexOf(name) < 0; }))
			.concat(last.filter(present));
	}

	function frontendAuthoringIcon(node) {
		var kind = String(node && node.kind || "");
		var type = String(node && node.type || "");
		if (node && node.icon) {
			return node.icon;
		}
		if (kind === "frontendRoutes") {
			return "mdi:routes";
		}
		if (kind === "frontendRouteGroup") {
			return "mdi:folder-pound-outline";
		}
		if (kind === "frontendRouteSegment") {
			return type === "param" || type === "optionalParam" || type === "restParam" ? "mdi:folder-key-outline" : "mdi:folder-outline";
		}
		if (kind === "frontendRouteLayout") {
			return "mdi:page-layout-header-footer";
		}
		if (kind === "frontendPage") {
			return "mdi:file-outline";
		}
		if (kind === "frontendStructure") {
			return "mdi:format-list-bulleted-square";
		}
		if (kind === "frontendSlot" || kind === "frontendSnippetBlock") {
			return "mdi:code-braces";
		}
		if (kind === "frontendEvents") {
			return "mdi:gesture-tap";
		}
		if (kind === "frontendEventBlock") {
			return "mdi:flash-outline";
		}
		if (kind === "frontendActionBlock") {
			return "mdi:play-box-outline";
		}
		if (kind === "frontendActionVariables") {
			return "mdi:variable-box";
		}
		if (kind === "frontendActionVariable") {
			return "mdi:variable";
		}
		if (kind === "frontendColumns") {
			return "mdi:table-column";
		}
		if (kind === "frontendDataBindings") {
			return "mdi:database-arrow-right-outline";
		}
		if (kind === "frontendDataBlock") {
			return "mdi:table-row";
		}
		if (kind === "frontendDirectiveBlock") {
			return type === "each" ? "mdi:repeat" : type === "await" ? "mdi:timer-sand" : "mdi:source-branch";
		}
		if (kind === "frontendDirectiveBlocks") {
			return "mdi:source-branch";
		}
		if (kind === "frontendLibrary") {
			return "mdi:library-outline";
		}
		if (kind === "frontendSharedComponents") {
			return "mdi:view-module-outline";
		}
		if (kind === "frontendSharedActions") {
			return "mdi:gesture-tap";
		}
		if (kind === "frontendComponent") {
			return "mdi:view-dashboard-outline";
		}
		if (kind === "frontendSharedAction") {
			return "mdi:language-javascript";
		}
		if (kind === "if") {
			return "mdi:source-branch";
		}
		if (kind === "each") {
			return "mdi:repeat";
		}
		if (kind === "await") {
			return "mdi:timer-sand";
		}
		if (kind === "element") {
			return "mdi:xml";
		}
		if (kind === "textNode") {
			return "mdi:text";
		}
		return widgetIcon(kind);
	}

	function addFrontendModelTree(builder, model, path, modelFile) {
		var app = model.app || {};
		var componentTargets = frontendComponentTargets(model.components || [], modelFile);
		var appNode = virtualNode("app", "frontendApp", app.id || "app", path + ".app",
			app.title || app.id || "App", compact(app),
			compact(frontendItemInfo(modelFile, "app", frontendAppPropertyDefinitions(),
				["id", "title", "defaultLayout", "sourceRelativePath", "sourceWritable"])), "mdi:application-outline");
		builder.children.push(appNode);
		addFrontendNavigation(appNode, app.navigation || [], path + ".app.navigation", modelFile);
		addFrontendPages(appNode, app.pages || [], path + ".app.pages", modelFile, componentTargets);
		addFrontendLayouts(builder, model.layouts || [], path + ".layouts", modelFile);
		addFrontendComponents(builder, model.components || [], path + ".components", modelFile);
		addFrontendClientActions(builder, model.clientActions || [], path + ".clientActions", modelFile);
		addFrontendBackendCalls(builder, model.backendCalls || [], path + ".backendCalls", modelFile);
		addFrontendStyling(builder, model.styling || {}, path + ".styling", modelFile);
	}

	function frontendAppPropertyDefinitions() {
		return {
			id: propertyDefinition("Id", "Base properties", "Application id.", { readOnly: true }),
			title: propertyDefinition("Title", "Base properties", "Visible application title.", { readOnly: true }),
			defaultLayout: propertyDefinition("Default layout", "Layout", "Default layout id.", { readOnly: true }),
			sourceRelativePath: propertyDefinition("Relative path", "Information", "Project-relative model source.", { readOnly: true }),
			sourceWritable: propertyDefinition("Writable", "Information", "Whether this model can be edited.", { readOnly: true })
		};
	}

	function addFrontendNavigation(parent, navigation, path, modelFile) {
		navigation = navigation || [];
		var folder = virtualNode("navigation", "folder", "frontendNavigation", path,
			"Navigation", compact({ count: navigation.length }),
			compact(frontendContainerInfo(modelFile, "app.navigation", "app.navigation", null, null)), "mdi:menu");
		parent.children.push(folder);
		navigation.forEach(function (item, index) {
			var summary = String(item.label || item.route || "item");
			folder.children.push(virtualNode("nav_" + index, "frontendNavigationItem", "navigationItem",
				path + "[" + index + "]", summary, compact(item),
				compact(frontendItemInfo(modelFile, "app.navigation[" + index + "]", null, null)), "mdi:link-variant"));
		});
	}

	function addFrontendPages(parent, pages, path, modelFile, componentTargets) {
		pages = pages || [];
		var folder = virtualNode("pages", "folder", "frontendPages", path,
			"Pages", compact({ count: pages.length }),
			compact(frontendContainerInfo(modelFile, "app.pages", "app.pages", null, null)), "mdi:file-document-multiple-outline");
		parent.children.push(folder);
		pages.forEach(function (page, index) {
			var pagePath = path + "[" + index + "]";
			var pageInfo = frontendItemInfo(modelFile, "app.pages[" + index + "]", frontendPagePropertyDefinitions(),
				["id", "title", "route", "layout", "sourceRelativePath", "sourceWritable"]);
			applyFrontendInsertTarget(pageInfo, firstFrontendComponentTarget(page.components || [], componentTargets));
			var pageNode = virtualNode("page_" + (page.id || index), "frontendPage", page.id || "page",
				pagePath, page.title || page.id || "Page", compact(page),
				compact(pageInfo), "mdi:file-outline");
			folder.children.push(pageNode);
			addFrontendRegions(pageNode, page.regions || {}, pagePath + ".regions", modelFile, componentTargets);
			addFrontendComponentRefs(pageNode, page.components || [], pagePath + ".components", modelFile, componentTargets);
		});
	}

	function frontendPagePropertyDefinitions() {
		return {
			id: propertyDefinition("Id", "Base properties", "Page id.", { readOnly: true }),
			title: propertyDefinition("Title", "Base properties", "Page title.", { readOnly: true }),
			route: propertyDefinition("Route", "Routing", "Page route.", { readOnly: true }),
			layout: propertyDefinition("Layout", "Layout", "Layout id used by this page.", { readOnly: true }),
			sourceRelativePath: propertyDefinition("Relative path", "Information", "Project-relative model source.", { readOnly: true }),
			sourceWritable: propertyDefinition("Writable", "Information", "Whether this model can be edited.", { readOnly: true })
		};
	}

	function addFrontendRegions(parent, regions, path, modelFile, componentTargets) {
		Object.keys(regions || {}).sort().forEach(function (name) {
			var refs = regions[name] || [];
			var regionInfo = frontendItemInfo(modelFile, "regions." + name, null, null);
			applyFrontendInsertTarget(regionInfo, firstFrontendComponentTarget(refs, componentTargets));
			var regionNode = virtualNode("region_" + name, "frontendRegion", name, path + "." + name,
				name, compact({ id: name, components: refs }),
				compact(regionInfo), "mdi:page-layout-body");
			parent.children.push(regionNode);
			addFrontendComponentRefs(regionNode, refs, path + "." + name, modelFile, componentTargets);
		});
	}

	function addFrontendComponentRefs(parent, refs, path, modelFile, componentTargets) {
		(refs || []).forEach(function (ref, index) {
			var target = frontendComponentTarget(ref, componentTargets);
			var componentInfo = target
				? frontendItemInfo(target.file, target.mutationPath, null, null)
				: frontendItemInfo(modelFile, "", null, null);
			applyFrontendInsertTarget(componentInfo, target);
			var componentNode = virtualNode("componentRef_" + ref, "frontendComponentRef", ref,
				path + "[" + index + "]", String(ref), compact({ component: ref }),
				compact(componentInfo), "mdi:link-variant");
			parent.children.push(componentNode);
		});
	}

	function addFrontendLayouts(parent, layouts, path, modelFile) {
		layouts = layouts || [];
		var folder = virtualNode("layouts", "folder", "frontendLayouts", path,
			"Layouts", compact({ count: layouts.length }),
			compact(frontendContainerInfo(modelFile, "layouts", "layouts", null, null)), "mdi:page-layout-header-footer");
		parent.children.push(folder);
		layouts.forEach(function (layout, index) {
			var layoutInfo = frontendContainerInfo(modelFile, "layouts[" + index + "]", "layouts[" + index + "].regions", null, null);
			var layoutNode = virtualNode("layout_" + (layout.id || index), "frontendLayout", layout.id || "layout",
				path + "[" + index + "]", layout.title || layout.id || "Layout", compact(layout),
				compact(layoutInfo), "mdi:page-layout-header-footer");
			folder.children.push(layoutNode);
			(layout.regions || []).forEach(function (region, regionIndex) {
				layoutNode.children.push(virtualNode("region_" + (region.id || regionIndex), "frontendLayoutRegion", region.id || "region",
					path + "[" + index + "].regions[" + regionIndex + "]", region.id || "region", compact(region),
					compact(frontendItemInfo(modelFile, "layouts[" + index + "].regions[" + regionIndex + "]", null, null)), "mdi:page-layout-body"));
			});
		});
	}

	function addFrontendComponents(parent, components, path, modelFile) {
		components = components || [];
		var folder = virtualNode("components", "folder", "frontendComponents", path,
			"UI block sources", compact({ count: components.length }),
			compact(frontendContainerInfo(modelFile, "components", "components", null, null)), "mdi:view-module-outline");
		parent.children.push(folder);
		components.forEach(function (component, index) {
			var componentFile = component.__sourceFile ? new File(String(component.__sourceFile)) : modelFile;
			var componentDefinition = compact(component);
			delete componentDefinition.__sourceFile;
			var componentNode = virtualNode("component_" + (component.id || index), "frontendComponent", component.id || "component",
				path + "[" + index + "]", component.id || "Component", componentDefinition,
				compact(frontendItemInfo(componentFile, "components[" + index + "]", frontendComponentPropertyDefinitions(),
					["id", "sourceRelativePath", "sourceWritable"])), "mdi:view-dashboard-outline");
			folder.children.push(componentNode);
			addFrontendComponentChildren(componentNode, component, path + "[" + index + "]",
				"components[" + index + "].widgets", componentFile);
		});
	}

	function addFrontendComponentChildren(parent, component, path, mutationPath, componentFile) {
		var nodes = component && component.nodes || [];
		if (nodes.length) {
			nodes.forEach(function (node, index) {
				addFrontendAuthoringNode(parent, node, path + ".nodes." + safeVirtualName("node", node.id || index), componentFile);
			});
			return;
		}
		addFrontendWidgets(parent, component && component.widgets || [], path + ".widgets", mutationPath, componentFile);
	}

	function frontendComponentTargets(components, modelFile) {
		var targets = {};
		(components || []).forEach(function (component, index) {
			var id = String(component.id || lowerFirst(component.name || "") || index);
			targets[id] = {
				file: component.__sourceFile ? new File(String(component.__sourceFile)) : modelFile,
				mutationPath: "components[" + index + "].widgets",
				component: component
			};
		});
		return targets;
	}

	function frontendComponentTarget(ref, targets) {
		return targets && targets[String(ref || "")] || null;
	}

	function firstFrontendComponentTarget(refs, targets) {
		for (var i = 0; i < (refs || []).length; i++) {
			var target = frontendComponentTarget(refs[i], targets);
			if (target) {
				return target;
			}
		}
		return null;
	}

	function applyFrontendInsertTarget(info, target) {
		if (!info || !target) {
			return info;
		}
		info.frontendInsertSourcePath = String(target.file.getAbsolutePath());
		info.frontendInsertMutationPath = target.mutationPath;
		return info;
	}

	function frontendComponentPropertyDefinitions() {
		return {
			id: propertyDefinition("Id", "Base properties", "Reusable UI block id.", { readOnly: true }),
			sourceRelativePath: propertyDefinition("Relative path", "Information", "Project-relative model source.", { readOnly: true }),
			sourceWritable: propertyDefinition("Writable", "Information", "Whether this model can be edited.", { readOnly: true })
		};
	}

	function addFrontendWidgets(parent, widgets, path, mutationPath, modelFile) {
		(widgets || []).forEach(function (widget, index) {
			var props = widget.props || {};
			var label = widget.label || widget.text || props.label || props.text || widget.kind || widget.id || "Widget";
			var itemFile = widget.sourcePath ? new File(String(widget.sourcePath)) : modelFile;
			var itemMutationPath = widget.sourceMutationPath || (mutationPath ? mutationPath + "[" + index + "]" : "");
			parent.children.push(virtualNode("widget_" + (widget.id || index), "frontendWidget", widget.kind || "widget",
				path + "[" + index + "]", String(label), compact(widget),
				compact(frontendItemInfo(itemFile, itemMutationPath, frontendWidgetPropertyDefinitions(widget.propertyDefinitions),
					["id", "kind", "text", "label", "clientAction", "source", "columns", "sourceRelativePath", "sourceWritable"])), widget.icon || widgetIcon(widget.kind)));
		});
	}

	function frontendWidgetPropertyDefinitions(extra) {
		var definitions = {
			id: propertyDefinition("Id", "Base properties", "Widget id.", { readOnly: true }),
			kind: propertyDefinition("Kind", "Base properties", "Widget kind.", { readOnly: true }),
			text: propertyDefinition("Text", "Base properties", "Text rendered by the widget.", { kind: "text", type: "string" }),
			label: propertyDefinition("Label", "Base properties", "Visible label.", { kind: "text", type: "string" }),
			clientAction: propertyDefinition("Client action", "Information", "Internal event action link.", { kind: "text", type: "string", readOnly: true, hidden: true }),
			source: propertyDefinition("Source", "Data", "Backend result source path.", { kind: "path", type: "string" }),
			columns: propertyDefinition("Columns", "Data", "Table column descriptors.", {
				kind: "array",
				type: "array",
				items: {
					kind: "literal",
					type: "object"
				}
			}),
			sourceRelativePath: propertyDefinition("Relative path", "Information", "Project-relative model source.", { readOnly: true }),
			sourceWritable: propertyDefinition("Writable", "Information", "Whether this model can be edited.", { readOnly: true })
		};
		Object.keys(extra || {}).forEach(function (key) {
			definitions[key] = frontendPropertyDefinition(key, extra[key]);
		});
		return definitions;
	}

	function frontendPropertyDefinition(key, value) {
		value = value && typeof value === "object" ? value : {};
		var definition = propertyDefinition(
			value.label || key,
			value.category || "Base properties",
			value.description || "",
			{
				kind: value.kind || value.editor || value.type || "text",
				type: value.type || "string",
				literalType: value.literalType,
				literalOptions: value.literalOptions,
				"enum": value["enum"],
				suggestions: value.suggestions,
				items: value.items,
				bindingSources: value.bindingSources,
				defaultValue: value["default"],
				readOnly: value.readOnly === true,
				hidden: value.hidden === true,
				expert: value.expert === true
			}
		);
		if (value.inferredFromSource === true) {
			definition.inferredFromSource = true;
		}
		if (value.catalogProperty === true) {
			definition.catalogProperty = true;
		}
		["mode", "targetType", "required", "editorContext", "choices", "calls", "freeText", "enumLabels", "current", "sourceProperty", "fieldTypes"].forEach(function (key) {
			if (value[key] !== undefined) definition[key] = normalizeTree(value[key]);
		});
		return resolvedPlainPropertyDefinition(definition);
	}

	function widgetIcon(kind) {
		kind = String(kind || "");
		if (kind === "button") {
			return "mdi:gesture-tap-button";
		}
		if (kind === "table") {
			return "mdi:table";
		}
		if (kind === "json") {
			return "mdi:code-json";
		}
		if (kind === "status") {
			return "mdi:information-outline";
		}
		return "mdi:text-box-outline";
	}

	function addFrontendClientActions(parent, actions, path, modelFile) {
		actions = actions || [];
		var folder = virtualNode("clientActions", "folder", "frontendClientActions", path,
			"Client actions", compact({ count: actions.length }),
			compact(frontendContainerInfo(modelFile, "clientActions", "clientActions", null, null)), "mdi:gesture-tap");
		parent.children.push(folder);
		(actions || []).forEach(function (action, index) {
			folder.children.push(virtualNode("clientAction_" + (action.id || index), "frontendClientAction", action.kind || "clientAction",
				path + "[" + index + "]", action.id || "Client action", compact(action),
				compact(frontendItemInfo(modelFile, "clientActions[" + index + "]", null, null)), "mdi:gesture-tap"));
		});
	}

	function addFrontendBackendCalls(parent, calls, path, modelFile) {
		calls = calls || [];
		var folder = virtualNode("backendCalls", "folder", "frontendBackendCalls", path,
			"Backend calls", compact({ count: calls.length }),
			compact(frontendContainerInfo(modelFile, "backendCalls", "backendCalls", null, null)), "mdi:server-network");
		parent.children.push(folder);
		(calls || []).forEach(function (call, index) {
			folder.children.push(virtualNode("backendCall_" + (call.id || index), "frontendBackendCall", call.requestable || "requestable",
				path + "[" + index + "]", call.id || call.requestable || "Backend call", compact(call),
				compact(frontendItemInfo(modelFile, "backendCalls[" + index + "]", null, null)), "mdi:server-network"));
		});
	}

	function addFrontendStyling(parent, styling, path, modelFile) {
		var folder = virtualNode("styling", "frontendStyling", styling.engine || "styling", path,
			"Styling", compact(styling), compact(frontendItemInfo(modelFile, "styling", null, null)), "mdi:palette-outline");
		parent.children.push(folder);
		addObjectFields(folder, styling.tokens || {}, path + ".tokens");
	}

	// Human display of a node in the tree: what the block does with its inputs, not
	// its technical name. A block declares `_meta.summary` as a template over its
	// properties ("{{left}} equals {{right}}"), or a list of templates of which the first
	// one whose properties are all set is used; without a template the display is the
	// block local name followed by the node identity. The icon already tells the family.
	// A value made of one expression reads as this expression, as in the code: local.day, not ${local.day}.
	function summaryPropertyText(value) {
		if (value === undefined || value === null) return "";
		if (typeof value === "object") {
			try {
				return JSON.stringify(normalizeTree(value)).replace(/"(?:[^"\\]|\\.)*"/g, function (text) {
					var inside = env.templateSyntax.exactExpression(JSON.parse(text));
					return inside === null ? text : inside;
				});
			} catch (e) { return String(value); }
		}
		var expression = env.templateSyntax.exactExpression(value);
		return expression === null ? String(value) : expression;
	}

	// {{values.$keys}}: the names of the fields an object gives, or the expression that gives it
	var SUMMARY_KEYS_MAX = 4;
	function summaryKeysText(value) {
		if (!value || typeof value !== "object" || Array.isArray(value)) return summaryPropertyText(value);
		var names = Object.keys(value);
		return names.slice(0, SUMMARY_KEYS_MAX).join(", ") + (names.length > SUMMARY_KEYS_MAX ? ", ..." : "");
	}

	// Every step ends with the variable it sets, whatever its block declares; a long text is cut before it
	var SUMMARY_MAX = 72, SUMMARY_MIN = 24;
	function summaryWithOutput(text, node) {
		var out = env.nodeOutputPath ? env.nodeOutputPath(node) : "";
		if (typeof out !== "string" || !out) return summaryText(text);
		var arrow = " -> " + out;
		if (text.slice(-arrow.length) === arrow) text = text.slice(0, -arrow.length);
		return summaryText(text, Math.max(SUMMARY_MIN, SUMMARY_MAX - arrow.length)) + arrow;
	}

	// {{out}} reads the output path of the node, which an assignment sets
	function nodeSummary(block, catalog, node, id, blockName) {
		var props = node && node.props && typeof node.props === "object" ? node.props : {};
		// const rows = [] whose item type FlowScript v3 cannot prove (decision of 02/12): a list of untyped items
		if (node && node.__flowScriptUntypedList && typeof props.path === "string")
			return summaryText(props.path.replace(/^local\./, "") + " = list (untyped items)");
		var declared = catalog ? catalog.summary : null;
		var templates = Object.prototype.toString.call(declared) === "[object Array]" ? declared
			: typeof declared === "string" && declared ? [declared] : [];
		var single = templates !== declared;
		for (var i = 0; i < templates.length; i++) {
			var missing = false;
			var rendered = String(templates[i] || "").replace(/\{\{\s*([A-Za-z0-9_.$]+)\s*\}\}/g, function (match, key) {
				if (key === "$$id" || key === "id" && props.id === undefined) return String(id);
				var keysOf = /^(.+)\.\$keys$/.exec(key);
				var value = keysOf ? summaryKeysText(props[keysOf[1]]) : props[key];
				if ((value === undefined || value === null || value === "") && key === "out" && env.nodeOutputPath) {
					value = env.nodeOutputPath(node);
				}
				if (value === undefined || value === null || value === "") {
					missing = true;
					return "";
				}
				return summaryPropertyText(value);
			}).replace(/\s+/g, " ").trim();
			// a single template keeps the summary it renders; in a list, the first one whose properties are all set
			if (rendered && (single || !missing)) return summaryWithOutput(rendered, node);
		}
		var label = id;
		try {
			if (block && typeof block.displayName === "function") {
				label = block.displayName(node) || id;
			} else if (catalog && typeof catalog.displayName === "function") {
				label = catalog.displayName(node) || id;
			}
		} catch (e) {
			label = id;
		}
		var localName = String(blockName || "").split(".").pop();
		var text = summaryPropertyText(label);
		// a display name that starts with the name of the block does not repeat it ("request", not "request request")
		return summaryWithOutput(localName && (text === localName || text.indexOf(localName + " ") === 0) ? text : localName + " " + text, node);
	}

	function addNodeSlots(parent, node, nodePath, catalog, blocks, analysisById, sourceInfo, sourceNodePath) {
		activeSlots(node, catalog).forEach(function (slot) {
			var path = nodePath + "." + slot.name;
			var slotSourcePath = sourceNodePath ? sourceNodePath + "." + slot.name : "";
			var parentSlot = { ownerPath: parent.path, slotId: slot.id };
			if (slot.inline) {
				addNodeList(parent, slot.nodes, path, blocks, analysisById, sourceInfo, slotSourcePath, parentSlot);
			} else {
				var slotMeta = normalizeTree(slot);
				delete slotMeta.nodes;
				var slotInfo = sourceInfo ? sourceInfoForPath(sourceInfo, slotSourcePath) : {};
				Object.keys(slotMeta).forEach(function (key) {
					slotInfo[key] = slotMeta[key];
				});
				if (slot.accepts !== undefined || slot.acceptsFrom !== undefined) {
					slotInfo.parentSlot = parentSlot;
					slotInfo.slots = { content: { acceptsFrom: "parentSlot", label: slot.label, collection: "array",
						sourceMutationPath: slotSourcePath || path } };
				}
				var folder = virtualNode(slot.name, "slot", slot.name, path, slot.label, compact(slot.nodes), compact(slotInfo), "mdi:call-split");
				parent.children.push(folder);
				addNodeList(folder, slot.nodes, path, blocks, analysisById, sourceInfo, slotSourcePath, parentSlot);
			}
		});
	}

	function sourceInfoForPath(sourceInfo, mutationPath) {
		if (!sourceInfo) {
			return null;
		}
		var info = normalizeTree(sourceInfo);
		if (mutationPath !== undefined && mutationPath !== null && String(mutationPath) !== "") {
			info.sourceMutationPath = String(mutationPath);
		}
		return info;
	}

	function mergeSourceInfo(info, sourceInfo, mutationPath) {
		info = info || {};
		var source = sourceInfoForPath(sourceInfo, mutationPath);
		if (source) {
			Object.keys(source).forEach(function (key) {
				if (key !== "debugSource") info[key] = source[key];
			});
		}
		return info;
	}

	function projectedBackendSlots(node, catalog, path) {
		var slots = {};
		slotDefinitions(catalog).forEach(function (definition) {
			// Only slots declaring an acceptance contract are projected as insertion targets.
			if (definition.accepts === undefined && definition.acceptsFrom === undefined) return;
			var name = [definition.name].concat(definition.aliases || []).filter(function (name) {
				return Array.isArray(node[name]);
			})[0] || definition.name;
			slots[definition.name] = Object.assign({}, definition, { id: definition.name, collection: "array",
				sourceMutationPath: path + "." + name });
		});
		return slots;
	}

	function addNodeList(parent, nodes, path, blocks, analysisById, sourceInfo, sourceBasePath, parentSlot) {
		var dependencyContext = { blocks: blocks };
		(nodes || []).forEach(function (node, index) {
			var id = String(node && (node.id || node.uid || node.name) || "node" + index);
			var blockType = String(blockName(node) || "unknown");
			var block = blocks && blocks[blockType];
			var catalog;
			if (block) {
				catalog = withWrittenProperties(catalogWithHistory(blockDescriptor(block), blocks, blockType), node);
				resolveBlockIcon(block, catalog);
			} else {
				var properties = Object.create(null);
				Object.keys(node.props || {}).forEach(function (name) { properties[name] = { label: name, readOnly: true }; });
				catalog = { blockId: blockType, props: properties, slots: Object.keys(node).filter(function (key) {
					return key.indexOf("__") !== 0 && Array.isArray(node[key]) && node[key].every(function (child) {
						return child && !!blockName(child);
					});
				}) };
			}
			var nodeAnalysis = analysisById && analysisById[id];
			var nodePath = path + "[" + index + "]";
			var sourceNodePath = sourceBasePath ? sourceBasePath + "[" + index + "]" : "";
			var shallow = {};
			Object.keys(node || {}).forEach(function (key) {
				if (key.indexOf("__") !== 0 && ["nodes", "do", "then", "else", "catch", "finally"].indexOf(key) === -1 &&
						(block || catalog.slots.indexOf(key) === -1)) {
					shallow[key] = node[key];
				}
				});
				var nodeInformation = mergeSourceInfo(bindNodePropertyPaths(nodeInfo(nodeAnalysis, catalog), node, catalog), sourceInfo, sourceNodePath);
				if (nodeInformation.propertyDefinitions) nodeInformation.propertyDefinitions = withChoices(nodeInformation.propertyDefinitions, node.props);
				if (sourceInfo && sourceInfo.debugSource && env.debugSourceTarget) nodeInformation.debugTarget = env.debugSourceTarget(sourceInfo.debugSource, sourceNodePath || nodePath, node);
				delete nodeInformation.debugSource;
				var texts = propertyTexts(nodeInformation.propertyDefinitions, node.props);
				if (texts) nodeInformation.propertyTexts = texts;
				var entity = namedEntity(catalog && catalog.props, node.props || {});
				if (entity) nodeInformation.targetPath = "entities." + entity;
				if (node.id && nodeInformation.sourceWritable !== false) {
					nodeInformation.renameValue = String(node.id);
					nodeInformation.renameMutation = { op: "replace", path: (sourceNodePath || nodePath) + ".id",
						selectionMutationPath: sourceNodePath || nodePath };
				}
				if (parentSlot) nodeInformation.parentSlot = parentSlot;
				if (!sourceNodePath || sourceNodePath === nodePath) nodeInformation.positions = stepPositions(node);
				if (catalog && catalog.traits) nodeInformation.traits = normalizeTree(catalog.traits);
				var slots = projectedBackendSlots(node, catalog, sourceNodePath || nodePath);
				if (Object.keys(slots).length || catalog && Array.isArray(catalog.slots) && !catalog.slots.length) {
					nodeInformation.slots = slots;
				}
				// The Studio name of a node is its identity ($$id, unique inside the Flow), as
				// for any Convertigo object; the positional prefix is only a fallback.
				var nodeName = node && node.id ? safeVirtualName("node_" + index, node.id) : "node_" + index;
				if (parent.children.some(function (sibling) { return sibling.name === nodeName; })) {
					// Duplicate $$id: keep sibling QNames unique with the positional fallback.
					nodeName = nodeName + "_" + index;
				}
				if (!block) nodeInformation.diagnostics = [env.unknownBlockDiagnostic(blockType)];
				else if (catalog.requiresBlocks && env.validateBlockDependencies) {
					try { env.validateBlockDependencies(dependencyContext, blockType, node); }
					catch (error) {
						if (error.code !== "BLOCK_DEPENDENCY_MISSING") throw error;
						nodeInformation.diagnostics = [{severity: "error", code: error.code, message: error.message, hint: error.hint}];
					}
				}
				var nodeObject = virtualNode(nodeName, "node", blockType, nodePath,
					block ? nodeSummary(block, catalog, node, id, blockType) : blockType, compact(shallow), compact(nodeInformation));
				if (nodeInformation.diagnostics) nodeObject.diagnostics = nodeInformation.diagnostics;
				parent.children.push(nodeObject);
				if (node.__graphBlock && node.nodes) {
					var graphSource = sourceDefinitionForFile(node.__graphBlock.file, "flow");
					graphSource.sourceWritable = false;
					graphSource.writable = false;
					graphSource.readOnly = true;
					graphSource.readOnlyReference = true;
					var implementationNode = virtualNode("implementation", "blockImplementation", "flow",
						nodePath + ".implementation", "Implementation",
						compact(graphSource), compact(sourceObjectInfo(graphSource, sourcePropertyDefinitions(),
							["implementationKind", "sourceRelativePath", "sourceOrigin", "sourceWritable", "readOnly"])), "mdi:source-branch");
					nodeObject.children.push(implementationNode);
					addRootNodeList(implementationNode, node.nodes, nodePath + ".implementation.nodes", blocks, analysisById, graphSource, "nodes");
				}
				var slotNode = node;
				if (node.__graphBlock && node.nodes) {
					slotNode = normalizeTree(node);
					delete slotNode.nodes;
				}
				addNodeSlots(nodeObject, slotNode, nodePath, catalog, blocks, analysisById, sourceInfo, sourceNodePath);
			});
	}

	function addRootNodeList(parent, nodes, path, blocks, analysisById, sourceInfo, sourceBasePath) {
		var info = mergeSourceInfo(nodeJson(parent, "info"), sourceInfo, sourceBasePath || path);
		info.slots = { nodes: { label: "Flow", accepts: ["flow.node"], collection: "array",
			sourceMutationPath: sourceBasePath || path } };
		parent.info = compact(info);
		addNodeList(parent, nodes, path, blocks, analysisById, sourceInfo, sourceBasePath,
			{ ownerPath: parent.path, slotId: "nodes" });
	}

	function addNodes(out, nodes, path, blocks, analysisById, sourceInfo) {
		if (!nodes || Object.prototype.toString.call(nodes) !== "[object Array]") {
			return;
		}
		var folder = virtualNode("flow", "folder", "flow", path, "Flow", compact(nodes), null, "mdi:sitemap-outline");
		out.push(folder);
		addRootNodeList(folder, nodes, path, blocks, analysisById, sourceInfo, path);
	}

	function addHelpers(out, helpers, path, blocks, analysisById, sourcePath, writable) {
		if (!helpers || Object.prototype.toString.call(helpers) !== "[object Array]" || helpers.length === 0) {
			return;
		}
		var folder = virtualNode("helpers", "folder", "helpers", path, "Helpers",
			compact({ count: helpers.length }), compact({ sourceWritable: writable !== false }), "mdi:function-variant");
		out.push(folder);
		helpers.forEach(function (helper, index) {
			helper = normalizeTree(helper || {});
			var helperPath = path + "[" + index + "]";
			var params = helper.params || Object.keys(helper.props || {});
			var helperInfo = sourceObjectInfo(helper, helperPropertyDefinitions(), ["name", "params"]);
			helperInfo.sourceMutationPath = helperPath;
			helperInfo.sourceWritable = writable !== false;
			var helperNode = virtualNode("helper_" + helper.name, "helper", helper.name, helperPath,
				helper.name + "(" + params.join(", ") + ")", compact({
					name: helper.name,
					params: params,
					props: helper.props || {}
				}), compact(helperInfo), "mdi:function-variant");
			folder.children.push(helperNode);
			var implementationSource = {
				implementation: "flow-helper",
				implementationKind: "flow-helper",
				sourcePath: String(sourcePath || ""),
				sourceMutationPath: helperPath + ".nodes",
				sourceWritable: writable !== false,
				writable: writable !== false,
				readOnly: writable === false,
				flowImplementation: true
			};
			var implementationNode = virtualNode("implementation", "blockImplementation", "flow",
				helperPath + ".implementation", "Implementation",
				compact(implementationSource), compact(sourceObjectInfo(implementationSource, sourcePropertyDefinitions(),
					["implementationKind", "sourcePath", "sourceMutationPath", "sourceWritable"])), "mdi:source-branch");
			helperNode.children.push(implementationNode);
			addRootNodeList(implementationNode, helper.nodes || [], helperPath + ".nodes", blocks, analysisById,
				implementationSource, helperPath + ".nodes");
		});
	}

	function sourceDefinitionForFile(file, implementation) {
		var text = String(file || "");
		var definition = {
			implementation: implementation,
			implementationKind: implementation,
			file: text,
			sourcePath: text,
			sourceOrigin: "",
			sourceRelativePath: "",
			sourceWritable: false,
			writable: false,
			readOnly: true
		};
		if (text) {
			var sourceFile = new File(text);
			var projectRelative = projectDir() ? resourceRelativePath(projectDir(), sourceFile) : "";
			var engineRelative = resourceRelativePath(new File(engineDir(), "../.."), sourceFile);
			if (projectRelative) {
				definition.path = projectRelative;
				definition.origin = "project";
				definition.sourceOrigin = "project";
				definition.sourceRelativePath = projectRelative;
				definition.sourceWritable = true;
				definition.writable = true;
				definition.readOnly = false;
			} else if (engineRelative) {
				definition.path = engineRelative;
				definition.origin = "engine";
				definition.sourceOrigin = "engine";
				definition.sourceRelativePath = engineRelative;
			}
		}
		return definition;
	}

	function propertyDefinition(label, category, description, options) {
		options = options || {};
		var definition = {
			label: label,
			category: category || "Base properties",
			description: description || "",
			readOnly: options.readOnly === true
		};
		if (options.kind) {
			definition.kind = options.kind;
		}
		if (options.type) {
			definition.type = options.type;
		}
		if (options.literalType) {
			definition.literalType = options.literalType;
		}
		if (options.literalOptions !== undefined) {
			definition.literalOptions = normalizeTree(options.literalOptions);
		}
		if (options.suggestions !== undefined) {
			definition.suggestions = options.suggestions;
		}
		if (options.items !== undefined) {
			definition.items = options.items;
		}
		if (options["enum"] !== undefined) {
			definition["enum"] = normalizeTree(options["enum"]);
		}
		if (options.bindingSources !== undefined) {
			definition.bindingSources = normalizeTree(options.bindingSources);
		}
		if (options.defaultValue !== undefined) {
			definition.default = options.defaultValue;
		}
		if (options.hidden === true) {
			definition.hidden = true;
		}
		if (options.expert === true) {
			definition.expert = true;
		}
		if (options.editorClass) {
			definition.editorClass = String(options.editorClass);
		}
		if (options.editorResource) {
			definition.editorResource = String(options.editorResource);
		}
		return normalizePropertyPresentation(definition);
	}

	function sourceObjectInfo(sourceInfo, propertyDefinitions, propertyOrder) {
		var info = normalizeTree(sourceInfo || {});
		if (propertyDefinitions) {
			info.propertyDefinitions = propertyDefinitions;
		}
		if (propertyOrder) {
			info.propertyOrder = propertyOrder;
		}
		return info;
	}

	function plainSourceObjectInfo(sourceInfo, propertyDefinitions, propertyOrder) {
		var info = {};
		Object.keys(sourceInfo || {}).forEach(function (key) {
			info[key] = sourceInfo[key];
		});
		if (propertyDefinitions) {
			info.propertyDefinitions = propertyDefinitions;
		}
		if (propertyOrder) {
			info.propertyOrder = propertyOrder;
		}
		return info;
	}

	function sourcePropertyDefinitions() {
		return {
			implementation: propertyDefinition("Implementation", "Information", "Internal implementation kind.", { readOnly: true, hidden: true }),
			file: propertyDefinition("File", "Information", "Internal source file.", { readOnly: true, hidden: true }),
			path: propertyDefinition("Path", "Information", "Internal relative source path.", { readOnly: true, hidden: true }),
			origin: propertyDefinition("Origin", "Information", "Internal source origin.", { readOnly: true, hidden: true }),
			writable: propertyDefinition("Writable", "Information", "Internal writable flag.", { readOnly: true, hidden: true }),
			sourcePath: propertyDefinition("Source path", "Information", "Internal absolute source path.", { readOnly: true, hidden: true }),
			sourceMutationPath: propertyDefinition("Mutation path", "Information", "Internal mutation path.", { readOnly: true, hidden: true }),
			sourceBlockName: propertyDefinition("Block", "Information", "Internal source block name.", { readOnly: true, hidden: true }),
			sourceRelativePath: propertyDefinition("Relative path", "Information", "Project or engine relative source path.", { readOnly: true }),
			sourceOrigin: propertyDefinition("Origin", "Information", "Source origin: project, core engine or library.", { readOnly: true }),
			implementationKind: propertyDefinition("Implementation", "Information", "Implementation source kind.", { readOnly: true }),
			sourceWritable: propertyDefinition("Writable", "Information", "Whether this source can be edited from the current project.", { readOnly: true }),
			flowImplementation: propertyDefinition("Flow implementation", "Information", "Whether this source is a Flow implementation.", { readOnly: true, hidden: true }),
			readOnlyReference: propertyDefinition("Read-only reference", "Information", "Whether this source is shown as a read-only reference.", { readOnly: true, hidden: true }),
			readOnly: propertyDefinition("Read only", "Information", "Whether this virtual object is read-only.", { readOnly: true })
		};
	}

	function helperPropertyDefinitions() {
		return {
			name: propertyDefinition("Name", "Base properties", "Private helper function name.", { kind: "text", type: "string" }),
			params: propertyDefinition("Parameters", "Base properties", "Helper parameter names as a JSON array.", { kind: "literal", type: "array" }),
			props: propertyDefinition("Properties", "Information", "Generated helper property contract.", { readOnly: true }),
			__flowScriptLine: propertyDefinition("Line", "Information", "Original FlowScript line.", { readOnly: true, hidden: true })
		};
	}

	function catalogGroupPropertyDefinitions() {
		return {
			provider: propertyDefinition("Provider", "Information", "Project or library providing the catalog entries.", { readOnly: true }),
			origin: propertyDefinition("Origin", "Information", "Catalog origin.", { readOnly: true }),
			count: propertyDefinition("Count", "Information", "Number of blocks in this group.", { readOnly: true })
		};
	}

	function libraryPropertyDefinitions() {
		return {
			name: propertyDefinition("Name", "Information", "Library name used by ctx.lib(name).", { readOnly: true }),
			provider: propertyDefinition("Provider", "Information", "Project providing this library.", { readOnly: true }),
			origin: propertyDefinition("Origin", "Information", "Library origin.", { readOnly: true }),
			description: propertyDefinition("Description", "Information", "Library documentation.", { readOnly: true }),
			sourceRelativePath: propertyDefinition("Relative path", "Information", "Project or engine relative source path.", { readOnly: true }),
			sourceOrigin: propertyDefinition("Source origin", "Information", "Source origin: project or core engine.", { readOnly: true }),
			sourceWritable: propertyDefinition("Writable", "Information", "Whether this library can be edited from the current project.", { readOnly: true })
		};
	}

	function blockPropertyDefinitions() {
		return {
			version: propertyDefinition("Version", "Information", "Descriptor version.", { readOnly: true, hidden: true }),
			blockId: propertyDefinition("Block id", "Information", "Full runtime block id computed from provider namespace and block name.", { readOnly: true }),
			name: propertyDefinition("Name", "Information", "Local block name computed from the descriptor file name.", { readOnly: true }),
			localName: propertyDefinition("Local name", "Information", "Local block name computed from the descriptor file name.", { readOnly: true, hidden: true }),
			namespace: propertyDefinition("Namespace", "Information", "Namespace computed from the descriptor path.", { readOnly: true }),
			provider: propertyDefinition("Provider", "Information", "Project providing this block.", { readOnly: true }),
			file: propertyDefinition("File", "Information", "Internal descriptor file.", { readOnly: true, hidden: true }),
			origin: propertyDefinition("Origin", "Information", "Catalog origin.", { readOnly: true, hidden: true }),
			__flowFile: propertyDefinition("Source file", "Information", "Internal descriptor file.", { readOnly: true, hidden: true }),
			__flowOrigin: propertyDefinition("Source origin", "Information", "Internal source origin.", { readOnly: true, hidden: true }),
			implementationFile: propertyDefinition("Implementation file", "Information", "Internal implementation file.", { readOnly: true, hidden: true }),
			runtime: propertyDefinition("Runtime", "Information", "Internal runtime kind.", { readOnly: true, hidden: true }),
			iconify: propertyDefinition("Iconify", "Information", "Resolved Iconify id.", { readOnly: true, hidden: true }),
			iconUrl: propertyDefinition("Icon URL", "Information", "Resolved remote icon URL.", { readOnly: true, hidden: true }),
			iconSvg: propertyDefinition("Icon SVG", "Information", "Resolved SVG icon file.", { readOnly: true, hidden: true }),
			iconFile: propertyDefinition("Icon file", "Information", "Resolved icon file.", { readOnly: true, hidden: true }),
			iconFile16: propertyDefinition("Icon 16", "Information", "Resolved 16x16 icon file.", { readOnly: true, hidden: true }),
			iconFile32: propertyDefinition("Icon 32", "Information", "Resolved 32x32 icon file.", { readOnly: true, hidden: true }),
			implementation: propertyDefinition("Implementation", "Information", "Runtime and source file. Edit the Implementation child instead.", { readOnly: true }),
			hooks: propertyDefinition("Hooks", "Information", "Dynamic display/analyze source. Edit the Hooks child instead.", { readOnly: true }),
			description: propertyDefinition("Description", "Base properties", "Short block description.", { kind: "text", type: "string" }),
			longDescription: propertyDefinition("Long description", "Base properties", "Detailed block documentation.", { kind: "markdown", type: "string" }),
			icon: propertyDefinition("Icon", "Base properties", "Icon id, relative icon file, or URL.", { kind: "icon", type: "string" }),
			uses: propertyDefinition("Libraries", "Base properties", "JavaScript libraries explicitly used by this block implementation.", { kind: "array", type: "array", items: { kind: "text", type: "string", trim: true, unique: true }, defaultValue: [] }),
			display: propertyDefinition("Display template", "Information", "Static display fallback. Prefer the Hooks displayName function.", { readOnly: true, hidden: true }),
			visibility: propertyDefinition("Visibility", "Base properties", "Palette visibility: public, internal or private.", { kind: "text", type: "string", defaultValue: "public" }),
			private: propertyDefinition("Private", "Expert", "Hide this block from projects referencing this library.", { kind: "boolean", type: "boolean", defaultValue: false }),
			tags: propertyDefinition("Tags", "Base properties", "Searchable labels used for filtering and documentation.", { kind: "array", type: "array", items: { kind: "text", type: "string", trim: true, unique: true }, defaultValue: [] }),
			props: propertyDefinition("Properties", "Information", "Block property contract. Edit the Properties child instead.", { readOnly: true, hidden: true }),
			slots: propertyDefinition("Slots", "Properties", "Child node slots accepted by this block.", { kind: "literal", type: "array" }),
			defaults: propertyDefinition("Defaults", "Properties", "Default node values applied when the block is dropped from the palette.", { kind: "literal", type: "object" })
		};
	}

	function blockPropertiesFolderDefinitions() {
		return {
			count: propertyDefinition("Count", "Information", "Number of properties declared by this block.", { readOnly: true })
		};
	}

	function blockPropertyDefinitionDefinitions() {
		return {
			name: propertyDefinition("Name", "Information", "Property name computed from the descriptor key.", { readOnly: true }),
			label: propertyDefinition("Label", "Base properties", "Human-readable property label.", { kind: "text", type: "string" }),
			kind: propertyDefinition("Kind", "Base properties", "Flow property editor kind.", { kind: "text", type: "string" }),
			type: propertyDefinition("Value type", "Base properties", "JSON value type handled by this property.", { kind: "text", type: "string" }),
			mode: propertyDefinition("Mode", "Base properties", "Property usage mode such as read or write.", { kind: "text", type: "string" }),
			description: propertyDefinition("Description", "Base properties", "Property documentation.", { kind: "markdown", type: "string" }),
			default: propertyDefinition("Default", "Base properties", "Default property value.", { kind: "literal" }),
			items: propertyDefinition("Items", "Expert", "Array item descriptor.", { kind: "literal", type: "object" }),
			component: propertyDefinition("Component", "Expert", "Optional custom editor component.", { kind: "text", type: "string" })
		};
	}

	function typePropertyDefinitions() {
		return {
			version: propertyDefinition("Version", "Information", "Descriptor version.", { readOnly: true, hidden: true }),
			name: propertyDefinition("Name", "Information", "Type name. It is owned by the descriptor file name.", { readOnly: true }),
			file: propertyDefinition("File", "Information", "Internal type descriptor file.", { readOnly: true, hidden: true }),
			__flowFile: propertyDefinition("Source file", "Information", "Internal type descriptor file.", { readOnly: true, hidden: true }),
			__flowOrigin: propertyDefinition("Source origin", "Information", "Internal source origin.", { readOnly: true, hidden: true }),
			sourcePath: propertyDefinition("Source path", "Information", "Internal absolute source path.", { readOnly: true, hidden: true }),
			sourceRelativePath: propertyDefinition("Relative path", "Information", "Project or engine relative source path.", { readOnly: true }),
			sourceOrigin: propertyDefinition("Origin", "Information", "Source origin: project, core engine or library.", { readOnly: true }),
			sourceWritable: propertyDefinition("Writable", "Information", "Whether this type can be edited from the current project.", { readOnly: true }),
			origin: propertyDefinition("Origin", "Information", "Catalog origin.", { readOnly: true, hidden: true }),
			iconify: propertyDefinition("Iconify", "Information", "Resolved Iconify id.", { readOnly: true, hidden: true }),
			iconUrl: propertyDefinition("Icon URL", "Information", "Resolved remote icon URL.", { readOnly: true, hidden: true }),
			iconSvg: propertyDefinition("Icon SVG", "Information", "Resolved SVG icon file.", { readOnly: true, hidden: true }),
			iconFile: propertyDefinition("Icon file", "Information", "Resolved icon file.", { readOnly: true, hidden: true }),
			iconFile16: propertyDefinition("Icon 16", "Information", "Resolved 16x16 icon file.", { readOnly: true, hidden: true }),
			iconFile32: propertyDefinition("Icon 32", "Information", "Resolved 32x32 icon file.", { readOnly: true, hidden: true }),
			label: propertyDefinition("Label", "Base properties", "Human-readable type label.", { kind: "text", type: "string" }),
			description: propertyDefinition("Description", "Base properties", "Type documentation.", { kind: "markdown", type: "string" }),
			icon: propertyDefinition("Icon", "Base properties", "Icon id, relative icon file, or URL.", { kind: "icon", type: "string" }),
			type: propertyDefinition("Value type", "Base properties", "JSON value type handled by this property type.", { kind: "text", type: "string" }),
			editor: propertyDefinition("Editor", "Editor", "Editor descriptor. Edit the Editor child/source for implementation code.", { readOnly: true, hidden: true }),
			validator: propertyDefinition("Validator", "Editor", "Validator descriptor.", { readOnly: true, hidden: true }),
			reader: propertyDefinition("Reader", "Editor", "Reader descriptor.", { readOnly: true, hidden: true }),
			writer: propertyDefinition("Writer", "Editor", "Writer descriptor.", { readOnly: true, hidden: true }),
			uses: propertyDefinition("Usages", "Information", "Blocks using this type.", { readOnly: true })
		};
	}

	function typeResourcePropertyDefinitions() {
		return {
			type: propertyDefinition("Type", "Information", "Owner property type.", { readOnly: true }),
			role: propertyDefinition("Role", "Information", "Resource role.", { readOnly: true }),
			file: propertyDefinition("File", "Information", "Internal source file.", { readOnly: true, hidden: true }),
			sourcePath: propertyDefinition("Source path", "Information", "Internal absolute source path.", { readOnly: true, hidden: true }),
			sourceRelativePath: propertyDefinition("Relative path", "Information", "Resource source file. Open the tree item to edit the source.", { readOnly: true }),
			sourceOrigin: propertyDefinition("Origin", "Information", "Source origin: project, core engine or library.", { readOnly: true }),
			sourceWritable: propertyDefinition("Writable", "Information", "Whether this resource can be edited from the current project.", { readOnly: true }),
			iconify: propertyDefinition("Iconify", "Information", "Resolved Iconify id.", { readOnly: true, hidden: true }),
			iconUrl: propertyDefinition("Icon URL", "Information", "Resolved remote icon URL.", { readOnly: true, hidden: true }),
			iconSvg: propertyDefinition("Icon SVG", "Information", "Resolved SVG icon file.", { readOnly: true, hidden: true }),
			iconFile: propertyDefinition("Icon file", "Information", "Resolved icon file.", { readOnly: true, hidden: true }),
			iconFile16: propertyDefinition("Icon 16", "Information", "Resolved 16x16 icon file.", { readOnly: true, hidden: true }),
			iconFile32: propertyDefinition("Icon 32", "Information", "Resolved 32x32 icon file.", { readOnly: true, hidden: true }),
			label: propertyDefinition("Label", "Base properties", "Resource label.", { kind: "text", type: "string" }),
			kind: propertyDefinition("Kind", "Base properties", "Resource kind.", { kind: "text", type: "string" }),
			component: propertyDefinition("Component", "Base properties", "Web component or editor component name.", { kind: "text", type: "string" }),
			icon: propertyDefinition("Icon", "Base properties", "Icon id, relative icon file, or URL.", { kind: "icon", type: "string" }),
			function: propertyDefinition("Function", "Expert", "Runtime function exported by this resource.", { kind: "text", type: "string" })
		};
	}

	function addImplementationNodes(parent, nodes, path, blocks, stack, sourceInfo, sourceBasePath) {
		var implementationNodes = expandFragmentNodes(blocks, nodes || [], stack || [], {
			expandGraphBlocks: false
		});
		addRootNodeList(parent, implementationNodes, path, blocks, {}, sourceInfo, sourceBasePath || "nodes");
	}

	// A block is loaded on its first run: until then the catalog holds a placeholder, without the graph of a
	// FlowScript implementation nor the hooks. Those blocks are loaded to project them.
	function projectedCatalogBlock(blocks, blockId) {
		var block = blocks[blockId];
		if (!block || block.__flowScriptPlaceholder !== true || typeof block.materialize !== "function") {
			return block;
		}
		try {
			var runtime = typeof block.implementationRuntime === "function" ? block.implementationRuntime() : "";
			if (runtime !== "flow" && !(block.__blockDefinition && block.__blockDefinition.hooks)) {
				return block;
			}
			return block.materialize(blocks) || block;
		} catch (e) {
			// an invalid source stays a code document, which its editor checks
			return block;
		}
	}

	function addBlockImplementation(parent, block, descriptor, path, blocks) {
		if (!descriptor || !descriptor.file) {
			return;
		}
		var frontendFile = frontendImplementationFile(block, descriptor);
		var targets = normalizeTree(block && block.__blockDefinition || descriptor).targets || [];
		var frontendOnly = Boolean(frontendFile) && targets.length === 1 && String(targets[0]) === "frontend";
		if (block && block.__graphDefinition) {
			// The browser code of a frontend block is its implementation; its FlowScript body is only the
			// fallback the declaration carries (a backend run, for instance).
			if (frontendOnly) {
				addJavascriptImplementationNode(parent, frontendFile, path + ".implementation", "implementation", "Implementation");
			}
			var flowSource = sourceDefinitionForFile(block.__flowImplementationFile || descriptor.implementationFile || descriptor.file, "flow");
			flowSource.sourceBlockName = descriptor.blockId || block.name || descriptor.name || "";
			flowSource.sourceMutationPath = "nodes";
			flowSource.flowImplementation = true;
			var flowSourceInfo = sourceObjectInfo(flowSource, sourcePropertyDefinitions(),
				["implementationKind", "sourceRelativePath", "sourceOrigin", "sourceWritable", "readOnly"]);
			var flowId = frontendOnly ? "flowImplementation" : "implementation";
			var flowNode = virtualNode(flowId, "blockImplementation", "flow",
				path + "." + flowId, frontendOnly ? "Flow fallback" : "Implementation",
				compact(flowSource), compact(flowSourceInfo), "mdi:source-branch");
			parent.children.push(flowNode);
			addImplementationNodes(flowNode, block.__graphDefinition.nodes || [],
				path + "." + flowId + ".nodes", blocks, ["block:" + block.name], flowSource, "nodes");
			if (frontendFile && !frontendOnly) {
				addJavascriptImplementationNode(parent, frontendFile,
					path + ".frontendImplementation", "frontendImplementation", "Frontend implementation");
			}
			return;
		}
		var jsFile = block && block.__flowImplementationFile ? block.__flowImplementationFile : descriptor.implementationFile || descriptor.file;
		if (frontendFile && targets.length === 1 && String(targets[0]) === "frontend") {
			addJavascriptImplementationNode(parent, frontendFile, path + ".implementation", "implementation", "Implementation");
			return;
		}
		addJavascriptImplementationNode(parent, jsFile,
			frontendFile ? path + ".backendImplementation" : path + ".implementation",
			frontendFile ? "backendImplementation" : "implementation",
			frontendFile ? "Backend implementation" : "Implementation");
		if (frontendFile) {
			addJavascriptImplementationNode(parent, frontendFile,
				path + ".frontendImplementation", "frontendImplementation", "Frontend implementation");
		}
	}

	function frontendImplementationFile(block, descriptor) {
		var definition = normalizeTree(block && block.__blockDefinition || {});
		var implementations = definition.implementations || descriptor.implementations || {};
		var frontend = implementations.frontend || {};
		if (!frontend.file || !descriptor.file) {
			return "";
		}
		try {
			var descriptorFile = new File(String(descriptor.file)).getCanonicalFile();
			var frontendFile = new File(descriptorFile.getParentFile(), String(frontend.file)).getCanonicalFile();
			return frontendFile.isFile() ? String(frontendFile.getAbsolutePath()) : "";
		} catch (e) {
			return "";
		}
	}

	function addJavascriptImplementationNode(parent, file, path, id, label) {
		var jsSource = sourceDefinitionForFile(file, "javascript");
		var jsSourceInfo = sourceObjectInfo(jsSource, sourcePropertyDefinitions(),
			["implementationKind", "sourceRelativePath", "sourceOrigin", "sourceWritable", "readOnly"]);
		parent.children.push(virtualNode(id, "blockImplementation", "javascript",
			path, label,
			compact(jsSource), compact(jsSourceInfo), "mdi:language-javascript"));
	}

	function addBlockHooks(parent, block, path) {
		if (!block || !block.__flowHooksFile) {
			return;
		}
		var hooksSource = sourceDefinitionForFile(block.__flowHooksFile, "javascript-hooks");
		var hooksSourceInfo = sourceObjectInfo(hooksSource, sourcePropertyDefinitions(),
			["implementationKind", "sourceRelativePath", "sourceOrigin", "sourceWritable", "readOnly"]);
		parent.children.push(virtualNode("hooks", "blockHooks", "javascript",
			path + ".hooks", "Hooks", compact(hooksSource), compact(hooksSourceInfo), "mdi:script-text-outline"));
	}

	function librarySourceInfo(library) {
		var source = sourceDefinitionForFile(library.file || "", "javascript-library");
		Object.keys(library).forEach(function (key) {
			if (source[key] === undefined) {
				source[key] = library[key];
			}
		});
		return sourceObjectInfo(source, libraryPropertyDefinitions(),
			["name", "provider", "origin", "description", "sourceRelativePath", "sourceOrigin", "sourceWritable"]);
	}

	function libraryForName(libraries, name) {
		name = String(name || "");
		for (var i = 0; i < libraries.length; i++) {
			if (libraries[i].name === name) {
				return libraries[i];
			}
		}
		return null;
	}

	function addBlockUses(parent, descriptor, path) {
		var uses = normalizeGraphBlockUses(descriptor || {});
		if (uses.length === 0) {
			return;
		}
		var libraries = listFlowLibraries();
		var folder = virtualNode("uses", "folder", "uses", path + ".uses",
			"Uses (" + uses.length + ")", compact({ count: uses.length, uses: uses }), null, "mdi:library-outline");
		parent.children.push(folder);
		uses.forEach(function (name, index) {
			var library = libraryForName(libraries, name);
			var definition = library || {
				name: name,
				provider: "",
				origin: "missing",
				file: "",
				description: "Missing Flow JavaScript library."
			};
			var summary = library ? name + " [" + library.provider + "]" : name + " [missing]";
			folder.children.push(virtualNode("library_" + name, "libraryUse", name,
				path + ".uses[" + index + "]", summary, compact(definition),
				compact(librarySourceInfo(definition)), library ? "mdi:script-text-outline" : "mdi:alert-outline"));
		});
	}

	function propertyDefinitionIcon(definition) {
		var kind = String(definition && (definition.kind || definition.type) || "");
		if (kind === "expression") {
			return "mdi:function-variant";
		}
		if (kind === "path") {
			return "mdi:map-marker-path";
		}
		if (kind === "template") {
			return "mdi:code-braces";
		}
		if (kind === "boolean") {
			return "mdi:toggle-switch-outline";
		}
		if (kind === "array") {
			return "mdi:format-list-bulleted";
		}
		if (kind === "object" || kind === "literal") {
			return "mdi:code-json";
		}
		return "mdi:form-textbox";
	}

	function propertyDefinitionSummary(name, definition) {
		definition = definition || {};
		var kind = String(definition.kind || definition.type || "value");
		var type = String(definition.type || "");
		var suffix = type && type !== kind ? kind + ":" + type : kind;
		return name + " [" + suffix + "]";
	}

	function addBlockProperties(parent, descriptor, path) {
		var props = normalizeTree(descriptor && descriptor.props || {});
		var keys = Object.keys(props);
		var propsSource = sourceDefinitionForFile(descriptor.file, "properties");
		propsSource.sourceMutationPath = "props";
		var folderInfo = sourceObjectInfo(propsSource, blockPropertiesFolderDefinitions(), ["count"]);
		var folder = virtualNode("properties", "folder", "blockProperties",
			path + ".properties", "Properties", compact({ count: keys.length }), compact(folderInfo), "mdi:form-textbox");
		parent.children.push(folder);
		keys.forEach(function (key) {
			var propDefinition = normalizeTree(props[key] || {});
			propDefinition.name = key;
			var propSource = sourceDefinitionForFile(descriptor.file, "property");
			propSource.sourceMutationPath = "props." + key;
			var propInfo = sourceObjectInfo(propSource, blockPropertyDefinitionDefinitions(),
				["name", "label", "kind", "type", "mode", "description", "default", "items", "component",
					"sourceRelativePath", "sourceOrigin", "sourceWritable"]);
			folder.children.push(virtualNode("property_" + safeVirtualName("property", key), "blockProperty", key,
				path + ".properties." + safeVirtualName("property", key),
				propertyDefinitionSummary(key, propDefinition), compact(propDefinition), compact(propInfo),
				propertyDefinitionIcon(propDefinition)));
		});
	}

	function addCatalogLibraries(catalog, options) {
		var libraries = options && options.includeLibraries === false ? [] : listFlowLibraries();
		var folder = virtualNode("libraries", "folder", "libraries", "catalog.libraries",
			"Libraries", compact({ count: libraries.length }), null, "mdi:library-outline");
		catalog.children.push(folder);
		var groups = {};
		libraries.forEach(function (library) {
			var provider = String(library.provider || library.origin || "unknown");
			if (!groups[provider]) {
				var groupPath = "catalog.libraries." + safeVirtualName("provider", provider);
				groups[provider] = virtualNode("provider_" + provider, "folder", library.origin || "unknown",
					groupPath, provider, compact({ provider: provider, origin: library.origin || "", count: 0 }),
					compact(sourceObjectInfo({ provider: provider, origin: library.origin || "", count: 0 },
						catalogGroupPropertyDefinitions(), ["provider", "origin", "count"])),
					library.origin === "core" ? "mdi:package-variant-closed" : "mdi:folder-account-outline");
				folder.children.push(groups[provider]);
			}
			var group = groups[provider];
			var definition = JSON.parse(group.definition || "{}");
			definition.count = Number(definition.count || 0) + 1;
			group.definition = compact(definition);
			group.children.push(virtualNode("library_" + library.name, "library", library.name,
				group.path + "." + safeVirtualName("library", library.name),
				library.name, compact(library), compact(librarySourceInfo(library)), "mdi:script-text-outline"));
		});
	}

	function addCatalog(out, blocks, options) {
		var catalog = virtualNode("catalog", "folder", "catalog", "catalog", "Catalog", compact({}), null, "mdi:bookshelf");
		var catalogDefinitionValue = catalogDefinition(blocks, options || {});
		var blocksFolder = virtualNode("blocks", "folder", "blocks", "catalog.blocks", "Blocks", compact({}), null, "mdi:puzzle-outline");
		catalog.children.push(blocksFolder);
		var iconByOrigin = {
			core: "mdi:package-variant-closed",
			project: "mdi:folder-account-outline"
		};
		catalogDefinitionValue.groups.forEach(function (group) {
			var groupKey = safeVirtualName("provider", group.provider || group.origin || "unknown");
			var groupPath = "catalog.blocks." + groupKey;
			var groupDefinition = compact({ provider: group.provider || "", origin: group.origin, count: group.blocks.length });
			var groupInfo = sourceObjectInfo({}, catalogGroupPropertyDefinitions(), ["provider", "origin", "count"]);
			var groupNode = virtualNode("provider_" + groupKey, "folder", group.origin, groupPath,
				group.name, groupDefinition, compact(groupInfo),
				iconByOrigin[group.origin] || "mdi:source-repository");
			blocksFolder.children.push(groupNode);
			var namespaceFolders = {};
			group.blocks.forEach(function (block) {
				var namespace = String(block.namespace || "");
				var namespaceKey = namespace || "_root";
				var parentNode = groupNode;
				var parentPath = groupPath;
				if (namespace) {
					if (!namespaceFolders[namespaceKey]) {
						var namespacePath = groupPath + "." + safeVirtualName("namespace", namespaceKey);
						namespaceFolders[namespaceKey] = virtualNode("namespace_" + namespaceKey, "folder", "namespace",
							namespacePath, namespace, compact({ namespace: namespace, count: 0 }), null, "mdi:folder-pound-outline");
						groupNode.children.push(namespaceFolders[namespaceKey]);
					}
					parentNode = namespaceFolders[namespaceKey];
					parentPath = parentNode.path;
					var nsDefinition = JSON.parse(parentNode.definition || "{}");
					nsDefinition.count = Number(nsDefinition.count || 0) + 1;
					parentNode.definition = compact(nsDefinition);
				}
				var blockId = block.blockId || block.name;
				var blockPath = parentPath + "." + safeVirtualName("block", blockId);
				var blockSource = sourceDefinitionForFile(block.file, block.implementation || "");
				var catalogBlock = projectedCatalogBlock(blocks, blockId);
				var loadedBlock = catalogBlock || {};
				var blockDefinition = normalizeTree(loadedBlock.__blockDefinition || block);
				blockDefinition.blockId = blockId;
				blockDefinition.name = block.name || block.localName || blockId;
				blockDefinition.localName = block.localName || block.name || blockId;
				blockDefinition.namespace = block.namespace || "";
				blockDefinition.provider = block.provider || "";
				blockDefinition.visibility = block.visibility || blockDefinition.visibility || "public";
				blockDefinition.file = block.file || blockDefinition.file || "";
				var blockInfo = sourceObjectInfo(blockSource, blockPropertyDefinitions(),
					["name", "provider", "namespace", "blockId", "description", "longDescription", "icon", "tags", "uses", "visibility", "private", "slots", "implementation", "hooks"]);
				var blockNode = virtualNode("block_" + blockId, "block", blockId,
					blockPath, block.name || blockId, compact(blockDefinition), compact(blockInfo),
					block.icon || block.iconify || "mdi:puzzle-outline");
				parentNode.children.push(blockNode);
				addBlockProperties(blockNode, blockDefinition, blockPath);
				addBlockImplementation(blockNode, catalogBlock, block, blockPath, blocks);
				addBlockHooks(blockNode, catalogBlock, blockPath);
				addBlockUses(blockNode, blockDefinition, blockPath);
			});
		});
		addCatalogFrontendComponents(catalog, options || {});
		addCatalogLibraries(catalog, options);
		var typesFolder = virtualNode("types", "folder", "types", "catalog.types", "Types", compact({}), null, "mdi:shape-outline");
		catalog.children.push(typesFolder);
		catalogDefinitionValue.types.forEach(function (type) {
			var typePath = "catalog.types." + type.name;
			var summary = (type.label || type.name) + (type.uses && type.uses.length ? " (" + type.uses.length + " uses)" : "");
			var typeSource = sourceDefinitionForFile(type.file, "type");
			var typeInfo = sourceObjectInfo(typeSource, typePropertyDefinitions(),
				["name", "sourceRelativePath", "sourceOrigin", "sourceWritable", "label", "description", "icon", "type", "uses"]);
			var typeNode = virtualNode("type_" + type.name, "type", type.name,
				typePath, summary, compact(type), compact(typeInfo), type.icon || "mdi:form-textbox");
			typesFolder.children.push(typeNode);
			["documentation", "editor", "validator", "reader", "writer"].forEach(function (resourceName) {
				var resource = type[resourceName];
				if (!resource || typeof resource !== "object") {
					return;
				}
				if (resource.file && type.file && resource.file === type.file) {
					return;
				}
				var resourceInfo = sourceObjectInfo(sourceDefinitionForFile(resource.file || "", resourceName),
					typeResourcePropertyDefinitions(),
					["type", "role", "sourceRelativePath", "sourceOrigin", "sourceWritable", "label", "kind", "component", "function"]);
				typeNode.children.push(virtualNode(resourceName, "typeResource", resourceName,
					typePath + "." + resourceName,
					(resource.label || resourceName) + (resource.component ? " [" + resource.component + "]" : ""),
					compact(Object.assign({ type: type.name, role: resourceName }, resource)),
					compact(resourceInfo), resource.icon || "mdi:file-code-outline"));
			});
			if (!type.uses || type.uses.length === 0) {
				return;
			}
			var usesFolder = virtualNode("uses", "folder", "uses", typePath + ".uses",
				"Usages (" + type.uses.length + ")", "", null, "mdi:source-branch");
			typeNode.children.push(usesFolder);
			type.uses.forEach(function (use, index) {
				usesFolder.children.push(virtualNode("type_use_" + use.block + "_" + use.property, "typeUse", type.name,
					typePath + ".uses[" + index + "]",
					use.block + "." + use.property, compact(use), null, "mdi:source-branch"));
			});
		});
		out.push(catalog);
	}

	// Shared frontend components belong to the project that defines them, like its
	// blocks: the Catalog lists the project's own components, with or without a builder
	// configuration (a component library has none), where they are edited and created.
	function addCatalogFrontendComponents(catalog, options) {
		var builders = frontbuilderSettings(options.frontendConfig || {});
		if (!builders.length) builders = [{ name: "svelte", settings: {} }];
		var projectProvider = currentFrontendProjectProvider();
		var root = projectDir && projectDir();
		builders.forEach(function (builder) {
			// A project without frontend sources for this builder defines no component: do
			// not load the whole frontend catalog (costly on a network file system) for it.
			if (!root || !new File(root, env.sourcePaths.path("frontbuilder/" + builder.name)).isDirectory()) return;
			var own = (frontendBlocksForSettings(builder.name, builder.settings) || []).filter(function (block) {
				return frontendCatalogProvider(block) === projectProvider;
			});
			if (!own.length) return;
			var path = "catalog.components" + (builders.length > 1 ? "." + safeVirtualName("builder", builder.name) : "");
			var definition = { builder: builder.name, count: own.length, sourceWritable: true };
			var info = { frontendBuilder: builder.name };
			var folder = virtualNode(builders.length > 1 ? "components_" + safeVirtualName("builder", builder.name) : "components",
				"folder", "frontendCatalogComponents", path,
				builders.length > 1 ? "Components (" + builder.name + ")" : "Components",
				compact(definition), compact(info), "mdi:widgets-outline");
			catalog.children.push(folder);
			var namespaces = {};
			own.forEach(function (block) {
				var namespace = frontendCatalogNamespace(block);
				(namespaces[namespace] = namespaces[namespace] || []).push(block);
			});
			Object.keys(namespaces).sort().forEach(function (namespace) {
				addFrontendNamespaceCatalog(folder, builder.name, namespace, namespaces[namespace],
					path + "." + safeVirtualName("namespace", namespace), builder.settings, true, options.request || {}, false);
			});
		});
	}

	// The entities of the data model (_flow/data/model.yaml): its entities, their fields and the values of a list, edited in
	// the tree and in the properties (applyEntityModelMutation writes the model). What these properties do not show stays in
	// the source of the model. A model that cannot be read says why, and what the entity library refuses is told on the
	// entity or the field it names.
	var ENTITY_FIELD_TYPES = ["string", "text", "enum", "int64", "decimal", "boolean", "date", "timestamp"];
	var ENTITY_VALUE_TONES = ["neutral", "info", "success", "warning", "danger"];

	function entityDefinitions(definitions) {
		Object.keys(definitions).forEach(function (key) { definitions[key] = resolvedPropertyDefinition(definitions[key]); });
		return definitions;
	}

	function entityNodeInfo(path, name, writable, more) {
		return Object.assign({ sourceRelativePath: entityModelRelativePath(), sourceMutationPath: path, sourceWritable: writable,
			readOnly: !writable, deletable: writable, renameValue: String(name), renameMutation: { op: "renameKey", path: path }, slots: {} }, more);
	}

	function entitySlot(path, label, trait, writable, descriptor) {
		return { slots: { entries: { label: label, accepts: [trait], sourceMutationPath: path, sourceWritable: writable } },
			creationDescriptors: [Object.assign({ traits: [trait], category: "Data model" }, descriptor)] };
	}

	function entityFieldProperties(field, entities, entityNames) {
		var type = String(field.type || "string"), types = ENTITY_FIELD_TYPES.slice(), target = field.relation && entities[field.relation.entity];
		if (types.indexOf(type) < 0) types.push(type);
		var text = { kind: "text", type: "string" }, number = { kind: "literal", type: "number" }, flag = { kind: "boolean", type: "boolean", defaultValue: false };
		var out = {
			label: propertyDefinition("Label", "", "Name of the field shown on the pages.", text),
			type: propertyDefinition("Type", "", "Type of the value: string (one line), text (several lines), enum (a list of values), int64 (integer), "
				+ "decimal, boolean, date, timestamp.", Object.assign({ "enum": types }, text)),
			"default": propertyDefinition("Default value", "", "Value of a new record when none is given, and of the existing records when the field is added.",
				type === "enum" ? Object.assign({ "enum": [""].concat(entityFieldValues(field).map(function (item) { return item.value; })) }, text)
					: type === "boolean" ? { kind: "literal" } : text),
			nullable: propertyDefinition("Optional", "", "True: a record may leave this field empty.", flag),
			readOnly: propertyDefinition("Read only", "", "True: the forms show the field and do not change it.", flag)
		};
		if (type === "string" || type === "text") out.maxLength = propertyDefinition("Maximum length", "", "Number of characters accepted.", number);
		if (type === "decimal") {
			out.precision = propertyDefinition("Digits", "", "Total number of digits.", number);
			out.scale = propertyDefinition("Decimals", "", "Number of digits after the decimal separator.", number);
			out.currency = propertyDefinition("Currency", "", "ISO code of the currency of an amount, as EUR.", text);
		}
		if (type === "date" || type === "timestamp") out.notFuture = propertyDefinition("Not in the future", "", "True: a date in the future is refused.", flag);
		out.unique = propertyDefinition("Unique", "", "True: two records cannot have the same value.", flag);
		out.relationEntity = propertyDefinition("Related entity", "", "The field holds the identity of a record of this entity.",
			Object.assign({ "enum": entityNames }, text));
		out.relationEntity.definitionPath = "relation.entity";
		if (field.relation) {
			out.relationLabel = propertyDefinition("Related label", "", "Field of the related entity shown instead of its identity.",
				Object.assign({ "enum": Object.keys(target && target.fields || {}) }, text));
			out.relationLabel.definitionPath = "relation.labelField";
		}
		return entityDefinitions(out);
	}

	function entityFieldValues(field) {
		return (Array.isArray(field.values) ? field.values : []).map(function (item) {
			return item && typeof item === "object" ? item : { value: String(item) };
		});
	}

	// What the entity library says of the model, with the path of each problem; nothing when the project does not reference it
	function entityModelDiagnostics(model, previousText) {
		if (!env.flowLibrary) return [];
		var libraries = {};
		try {
			["entity-store", "entity-model", "entity-traits", "entity-format", "entity-storage-changes"].forEach(function (name) {
				libraries[name] = env.flowLibrary("lib_flow_entity." + name);
			});
		} catch (e) {
			return [];
		}
		var store = libraries["entity-store"], root = String(projectDirFile());
		var context = { lib: function (name) { return env.flowLibrary(name); }, parseYaml: function (text) { return parseYamlSource(text, "{}"); } };
		try {
			var out = libraries["entity-format"].diagnose(model, libraries["entity-traits"],
				function (value) { return store.imports(context, root, value).entities; }, libraries["entity-model"].resolve,
				store.read(store.file(root, "_flow/blocks/app/entityAccess.block.js")));
			return out.length ? out : libraries["entity-storage-changes"].changes(context, store, libraries["entity-model"], root, previousText, model);
		} catch (e) {
			var refusal = e && e.entity;
			if (!refusal) throw e;
			return [{ code: refusal.code, message: refusal.message, path: "entities" }];
		}
	}

	function addEntities(out, request) {
		var file = entityModelFile();
		if (!file) return;
		var writable = !request || request.sourceWritable !== false && request.readOnly !== true && request.readOnlyReference !== true;
		var model, entities, problems;
		try {
			model = readEntityModelDocument(file);
			entities = entitiesOfModel(model);
			problems = entityModelDiagnostics(model, String(FileUtils.readFileToString(file, "UTF-8")));
		} catch (e) {
			var message = String(e && e.message || e);
			out.push(displayed(virtualNode("entities", "error", "entities", "entities", "Entities: " + message.split(/\r?\n/)[0], compact({ error: message }),
				compact({ readOnly: true, sourceWritable: false, deletable: false, sourceRelativePath: entityModelRelativePath() }), "mdi:alert-outline"),
				{ under: "project" }));
			return;
		}
		// a list of entities or of fields (the legacy form) has no key to edit by its name
		var listed = !!(model && Array.isArray(model.entities));
		if (listed) return;
		var names = Object.keys(entities);
		// each problem on the deepest node that holds it
		function told(info, path, below) {
			var own = problems.filter(function (problem) {
				var at = String(problem.path || "entities");
				return (at === path || at.indexOf(path + ".") === 0) && !below.some(function (child) { return at === child || at.indexOf(child + ".") === 0; });
			});
			if (own.length) info.diagnostics = own.map(function (problem) {
				return { severity: "error", code: problem.code, message: problem.message, hint: problem.hint };
			});
			return info;
		}
		var entityNames = [""].concat(names);
		function editable(name) { return /^[A-Za-z_][A-Za-z0-9_]*$/.test(name); }
		var folderInfo = entityNodeInfo("entities", "entities", writable, entitySlot("entities", "Entities", "entity", writable, { id: "entity.create",
			label: "Entity", name: "Entity", kind: "entity", type: "entity", icon: "mdi:table",
			value: { label: "Entity", display: { title: "name" }, fields: { name: { type: "string", maxLength: 120, label: "Name" } } },
			description: "Adds an entity to the data model, with a first field. Its table is created at its first use." }));
		folderInfo.deletable = false;
		delete folderInfo.renameMutation;
		folderInfo.display = { under: "project", label: "Entities", icon: "mdi:database-search-outline", open: false, file: entityModelRelativePath() };
		var folder = virtualNodeFromPlain("entities", "folder", "entities", "entities", "Entities", { count: names.length },
			told(folderInfo, "entities", names.map(function (name) { return "entities." + name; })), "mdi:database-search-outline");
		names.forEach(function (name) {
			var entity = entities[name] && typeof entities[name] === "object" ? entities[name] : {};
			var path = "entities." + name, entityWritable = writable && editable(name);
			var fields = entity.fields && typeof entity.fields === "object" && !Array.isArray(entity.fields) ? entity.fields : {};
			var fieldNames = Object.keys(fields), fieldPath = function (field) { return path + ".fields." + field; };
			var summary = name + (entity.label ? " (" + entity.label + ")" : "") + (entity["extends"] ? " extends " + entity["extends"] : "");
			var text = { kind: "text", type: "string" }, fieldChoice = Object.assign({ "enum": [""].concat(fieldNames) }, text);
			var definitions = {
				label: propertyDefinition("Label", "", "Name of the entity shown on the pages.", text),
				title: propertyDefinition("Title field", "", "Field that names a record: links, choices and page titles show it.", fieldChoice),
				subtitle: propertyDefinition("Subtitle field", "", "Field shown under the title of a record.", fieldChoice)
			};
			definitions.title.definitionPath = "display.title";
			definitions.subtitle.definitionPath = "display.subtitle";
			var entityInfo = entityNodeInfo(path, name, entityWritable, Object.assign({ traits: ["entity"],
				propertyDefinitions: entityDefinitions(definitions), propertyOrder: ["label", "title", "subtitle"] },
				entity["extends"] || Array.isArray(entity.fields) ? {} : entitySlot(path + ".fields", "Fields", "entity.field", entityWritable, { id: "entity.field.create",
					label: "Field", name: "field", kind: "entityField", type: "string", icon: "mdi:form-textbox",
					value: { type: "string", maxLength: 200, nullable: true },
					description: "Adds a field to this entity. Its name, label and type are set in its properties; its column is added at the next use." })));
			var entityNode = virtualNodeFromPlain("entity_" + name, "entity", name, path, summary, entity,
				told(entityInfo, path, fieldNames.map(fieldPath)), "mdi:table");
			var usedIds = {};
			fieldNames.forEach(function (fieldName) {
				// "serial: string" is the short form of { type: "string" }
				var field = fields[fieldName] && typeof fields[fieldName] === "object" ? fields[fieldName] : { type: String(fields[fieldName] || "") };
				var type = String(field.type || ""), fieldWritable = entityWritable && editable(fieldName);
				// a.b, a_b and a-b are three fields: their node ids stay distinct
				var id = safeVirtualName("entityField", "field_" + fieldName), rank = 1;
				while (usedIds[id + (rank > 1 ? "_" + rank : "")]) rank++;
				id += rank > 1 ? "_" + rank : "";
				usedIds[id] = true;
				var properties = entityFieldProperties(field, entities, entityNames);
				var valuesPath = fieldPath(fieldName) + ".values";
				var fieldNode = virtualNodeFromPlain(id, "entityField", type || "field", fieldPath(fieldName),
					entityFieldSummary(fieldName, type, field), field, told(entityNodeInfo(fieldPath(fieldName), fieldName, fieldWritable, Object.assign({
						// a dry run of its rename tells the usages of the field (entityFieldUsages)
						renameUsages: "field", traits: ["entity.field"], propertyDefinitions: properties, propertyOrder: Object.keys(properties) },
						type !== "enum" ? {} : entitySlot(valuesPath, "Values", "entity.value", fieldWritable, { id: "entity.value.create",
							label: "Value", name: "value", kind: "entityValue", type: "value", icon: "mdi:format-list-bulleted-type",
							value: { value: "VALUE" }, description: "Adds a value to the list of this field." }))),
						fieldPath(fieldName), []), "mdi:form-textbox");
				entityNode.children.push(fieldNode);
				if (type === "enum") entityFieldValues(field).forEach(function (item, index) {
					var valueInfo = entityNodeInfo(valuesPath + "." + index, item.value, fieldWritable, { traits: ["entity.value"],
						propertyDefinitions: entityDefinitions({
							value: propertyDefinition("Value", "", "What is stored and compared.", text),
							label: propertyDefinition("Label", "", "What the pages show.", text),
							tone: propertyDefinition("Tone", "", "Colour of the value in the lists.", Object.assign({ "enum": [""].concat(ENTITY_VALUE_TONES) }, text))
						}), propertyOrder: ["value", "label", "tone"] });
					valueInfo.renameMutation = { op: "replace", path: valuesPath + "." + index + ".value" };
					fieldNode.children.push(virtualNodeFromPlain("value_" + index, "entityValue", "value", valuesPath + "." + index,
						String(item.value) + (item.label ? ": " + item.label : ""), item, valueInfo, "mdi:format-list-bulleted-type"));
				});
			});
			folder.children.push(entityNode);
		});
		out.push(folder);
	}

	// "dueDate: date (Due date)", "owner: -> User (Owner)": the type or the entity it refers to, and the label unless it is the name
	function entityFieldSummary(name, type, field) {
		var target = field.relation && field.relation.entity, label = field.label ? String(field.label) : "";
		return name + (target ? ": -> " + target : type ? ": " + type : "")
			+ (label && label.toLowerCase() !== name.toLowerCase() ? " (" + label + ")" : "");
	}

	function addFragments(out, blocks) {
		var fragments = listProjectFragments().fragments;
		if (fragments.length === 0) {
			return;
		}
		var folder = virtualNode("fragments", "folder", "fragments", "fragments",
			"Fragments", compact(fragments), null, "mdi:folder-sync-outline");
		fragments.forEach(function (fragment) {
			var fragmentPath = "fragments." + fragment.name;
			var fragmentNode = virtualNode("fragment_" + fragment.name, "fragment", fragment.name,
				fragmentPath, fragment.name, compact(fragment), null, "mdi:folder-sync-outline");
			folder.children.push(fragmentNode);
			try {
				var loaded = readFragment(fragment.name);
				var implementationNode = virtualNode("implementation", "fragmentImplementation", "flow",
					fragmentPath + ".implementation", "Implementation",
					compact(sourceDefinitionForFile(loaded.file, "flow")), null, "mdi:source-branch");
				fragmentNode.children.push(implementationNode);
				addImplementationNodes(implementationNode, loaded.definition.nodes || [],
					fragmentPath + ".implementation.nodes", blocks, ["fragment:" + fragment.name]);
			} catch (e) {
				fragmentNode.children.push(virtualNode("error", "error", "fragment",
					fragmentPath + ".error", String(e.message || e), compact({ error: String(e.message || e) }), null, "mdi:alert-outline"));
			}
		});
		out.push(folder);
	}

	function inspectTreeProps(definition) {
		var raw = definition && definition.props && typeof definition.props === "object" ? definition.props : {};
		var out = {};
		function add(key, value) {
			if (key === "id" || key === "kind") {
				return;
			}
			if (value === undefined || value === null || typeof value === "object") {
				return;
			}
			out[key] = value;
		}
		Object.keys(raw).sort().forEach(function (key) {
			add(key, raw[key]);
		});
		[
			"text", "label", "source", "value", "path", "test", "condition", "requestable",
			"clientAction", "backendCall", "context", "index", "key", "variant", "padding",
			"radius", "fullWidth", "maxWidth", "align", "gap", "href", "src", "alt", "title",
			"route"
		].forEach(function (key) {
			if (out[key] === undefined && definition && definition[key] !== undefined) {
				add(key, definition[key]);
			}
		});
		return out;
	}

	function inspectTreeSlots(definition) {
		var slots = definition && definition.slots && typeof definition.slots === "object" ? definition.slots : {};
		return Object.keys(slots).sort().map(function (key) {
			var slot = slots[key] || {};
			var out = {
				name: key,
				label: slot.label || key
			};
			if (slot.accepts && slot.accepts.length) {
				out.accepts = slot.accepts.slice(0, 8);
			}
			return out;
		});
	}

	function compactInspectPropertyDefinition(property) {
		property = property || {};
		var out = {};
		["label", "kind", "type", "enum", "required", "description", "catalogProperty"].forEach(function (key) {
			if (property[key] !== undefined) {
				out[key] = property[key];
			}
		});
		if (property.bindingSources && property.bindingSources.length) {
			out.bindingSourceCount = property.bindingSources.length;
		}
		return out;
	}

	function inspectTreePropertyDefinitions(definitions) {
		var out = {};
		Object.keys(definitions || {}).sort().forEach(function (name) {
			if (definitions[name] && definitions[name].hidden === true) {
				return;
			}
			out[name] = compactInspectPropertyDefinition(definitions[name]);
		});
		return out;
	}

	function inspectTreeBindings(node, definition, requestedProperty, requestedSourceId) {
		var info = null;
		try {
			info = node && node.info ? resolveDefinitions(JSON.parse(node.info)) : null;
		} catch (e) {
		}
		var definitions = info && info.propertyDefinitions || {};
		var bindings = {};
		// Frontend nodes carry their business properties under props.
		function currentValue(name) {
			var props = definition && definition.props && typeof definition.props === "object" ? definition.props : null;
			if (props && props[name] !== undefined) return props[name];
			return definition && definition[name] !== undefined ? definition[name] : null;
		}
		Object.keys(definitions).sort().forEach(function (name) {
			var property = definitions[name] || {};
			if (property.hidden === true) {
				return;
			}
			if (property.kind !== "binding" && property.type !== "binding") {
				return;
			}
			if (requestedProperty && name !== requestedProperty) {
				return;
			}
			if (!requestedProperty) {
				bindings[name] = {
					current: currentValue(name),
					sourceCount: (property.bindingSources || []).length
				};
				return;
			}
			var sources = (property.bindingSources || []).filter(function (candidate) {
				if (!requestedSourceId) return true;
				return String(candidate.id || candidate.source && (candidate.source.actionId || candidate.source.scopeId) || "") === requestedSourceId;
			}).map(function (candidate) {
				var sourceType = String(candidate.schema && candidate.schema.type || candidate.type || "unknown");
				var out = {
					category: candidate.category || candidate.source && candidate.source.category || "",
					id: candidate.id || candidate.source && (candidate.source.actionId || candidate.source.scopeId) || "",
					label: candidate.label || candidate.id || "",
					type: sourceType,
					scalar: sourceType !== "unknown" && sourceType !== "object" && sourceType !== "array",
					binding: candidate.binding || null,
					mutation: candidate.mutation || null
				};
				// The producing node, named as in the tree (e.g. ".LiveProbe" CallSequence).
				if (candidate.producerLabel) out.producerLabel = String(candidate.producerLabel);
				if (candidate.producerTag) out.producerTag = String(candidate.producerTag);
				if (candidate.bindings && candidate.bindings.length) {
					out.bindings = candidate.bindings.slice(0, 40).map(function (entry) {
						return {
							path: entry.path || "",
							type: entry.type || "unknown",
							binding: entry.binding || null,
							mutation: entry.mutation || null
						};
					});
				}
				return out;
			});
			bindings[name] = {
				current: currentValue(name),
				sources: sources
			};
		});
		return bindings;
	}

	function compactTreeNode(node, depth, maxDepth, includeDefinition, includeInspect, requestedProperty, requestedSourceId, includeInternalMutation) {
		var out = {
			name: node.name,
			kind: node.kind,
			type: node.type,
			path: node.path,
			summary: node.summary
		};
		var parsedDefinition = null;
		var parsedInfo = null;
		if (node.definition) {
			try {
				parsedDefinition = JSON.parse(node.definition);
				if (parsedDefinition && typeof parsedDefinition === "object" && Object.prototype.toString.call(parsedDefinition) !== "[object Array]") {
					if (parsedDefinition.id !== undefined) {
						out.nodeId = parsedDefinition.id;
					}
					if (parsedDefinition.block !== undefined) {
						out.block = parsedDefinition.block;
					}
				}
			} catch (e) {
			}
			if (includeInspect === true && parsedDefinition) {
				try {
					parsedInfo = node.info ? resolveDefinitions(JSON.parse(node.info)) : null;
				} catch (e0) {
				}
				if (parsedInfo && parsedInfo.propertyDefinitions) {
					out.propertyDefinitions = inspectTreePropertyDefinitions(parsedInfo.propertyDefinitions);
				}
				var props = inspectTreeProps(parsedDefinition);
				if (Object.keys(props).length) {
					out.props = props;
				}
				var slots = inspectTreeSlots(parsedDefinition);
				if (slots.length) {
					out.slots = slots;
				}
				var bindings = inspectTreeBindings(node, parsedDefinition, requestedProperty, requestedSourceId);
				if (Object.keys(bindings).length) {
					out.bindings = bindings;
				}
			}
			if (includeDefinition === true) {
				out.definition = node.definition;
			}
			if (includeInternalMutation === true) {
				if (!parsedInfo) {
					try { parsedInfo = node.info ? JSON.parse(node.info) : null; } catch (e1) {}
				}
				if (parsedInfo) {
					resolveDefinitions(parsedInfo);
					out.sourceMutationPath = parsedInfo.frontendModelPath || parsedInfo.sourceMutationPath || "";
					var mutationPaths = Object.assign({}, parsedInfo.sourcePropertyMutationPaths || {});
					Object.keys(parsedInfo.propertyDefinitions || {}).forEach(function (key) {
						var derived = mutationPaths[key] === undefined ? derivedPropertyMutationPath(parsedInfo, key) : "";
						if (derived) mutationPaths[key] = derived;
					});
					out.sourcePropertyMutationPaths = mutationPaths;
				}
			}
		}
		if (node.diagnostics) out.diagnostics = node.diagnostics;
		var children = node.children || [];
		out.childCount = children.length;
		if (children.length && depth < maxDepth) {
			out.children = children.map(function (child) {
					return compactTreeNode(child, depth + 1, maxDepth, includeDefinition, includeInspect, requestedProperty, requestedSourceId, includeInternalMutation);
			});
		}
		return out;
	}

	function compactTreeResponse(tree, request) {
		request = request || {};
		var detail = String(request.detail || request.mode || "full");
		if (detail === "full") {
			return tree;
		}
		var includeInspect = detail === "inspect";
		var requestedProperty = String(request.property || request.bindingProperty || "");
		var requestedSourceId = String(request.sourceId || "");
		var maxDepthLimit = request.internalDeep === true ? 64 : 20;
		var maxDepth = intOption(request.maxDepth, detail === "summary" ? 2 : includeInspect ? 6 : 4, 0, maxDepthLimit);
		var includeDefinition = request.includeDefinition === true || String(request.includeDefinition || "") === "true";
		var includeInternalMutation = request.internalDeep === true;
		var out = {
			ok: tree.ok,
			target: tree.target,
			detail: detail,
			childCount: (tree.children || []).length,
			children: (tree.children || []).map(function (child) {
				return compactTreeNode(child, 0, maxDepth, includeDefinition, includeInspect, requestedProperty, requestedSourceId, includeInternalMutation);
			})
		};
		if (requestedProperty) {
			out.property = requestedProperty;
			if (requestedSourceId) out.sourceId = requestedSourceId;
		} else if (includeInspect) {
			out.next = "For exact binding candidates, repeat with the same focusPath, maxDepth:0 and property:<bindable property name>.";
		}
		["surface", "builder", "focusPath", "rootPath", "diagnostics", "error", "warning", "warnings", "next"].forEach(function (key) {
			if (tree[key] !== undefined) {
				out[key] = tree[key];
			}
		});
		if (tree.source && request.includeSource === true) {
			out.source = tree.source;
		}
		if (tree.analysis && request.includeAnalysis === true) {
			out.analysis = tree.analysis;
		}
		return out;
	}

	function tellBackendNodeDiagnostics(nodes, diagnostics) {
		if (!diagnostics.length) return;
		var byPath = Object.create(null);
		diagnostics.forEach(function (diagnostic) {
			var path = diagnostic.path.slice(1).replace(/\/(\d+)(?=\/|$)/g, "[$1]").replace(/\//g, ".");
			(byPath[path] = byPath[path] || []).push({
				severity: diagnostic.severity, code: diagnostic.code, message: diagnostic.message, hint: diagnostic.hint
			});
		});
		(function walk(children) {
			children.forEach(function (node) {
				var told = node.kind === "node" && byPath[node.path];
				if (told) {
					node.diagnostics = (node.diagnostics || []).concat(told);
					var info = nodeJson(node, "info");
					info.diagnostics = (info.diagnostics || []).concat(told);
					node.info = compact(info);
				}
				walk(node.children || []);
			});
		})(nodes);
	}

	// A property the block cannot do without, left empty: told on the step before its first run.
	function emptyPropertyDiagnostics(nodes, path, blocks) {
		var found = [];
		(nodes || []).forEach(function (node, index) {
			if (!node || typeof node !== "object" || node.disabled === true) return;
			var at = path + "/" + index, declared = (blockCatalog(blocks && blocks[blockName(node)]) || {}).props || {};
			Object.keys(declared).forEach(function (name) {
				var definition = declared[name], value = node.props && node.props[name] !== undefined ? node.props[name] : node[name];
				if (!definition || definition.required !== true) return;
				// a Flow or a fragment named the former ways: name, ref
				if (value === undefined && /^(?:flow|fragment)$/.test(name)) value = (node.props || node).name || (node.props || node).ref;
				if (value === undefined) value = definition["default"];
				if (value !== undefined && value !== null && String(value).trim() !== "") return;
				var label = String(definition.label || name);
				found.push({ severity: "warning", code: "PROPERTY_REQUIRED", path: at,
					message: label + " is empty: this step cannot run without it.", hint: "Set " + label + " in the properties of the step." });
			});
			childSlotNamesForMutation(blocks, node).forEach(function (slot) {
				if (Array.isArray(node[slot])) found = found.concat(emptyPropertyDiagnostics(node[slot], at + "/" + slot, blocks));
			});
		});
		return found;
	}

	// A diagnostic on a variable or an input is told on each step that reads it, once.
	function readerDiagnostics(nodes, path, blocks, analysisById, diagnostics) {
		var found = [];
		(nodes || []).forEach(function (node, index) {
			if (!node || typeof node !== "object") return;
			var at = path + "/" + index, reads = (analysisById[env.nodePath(node)] || {}).reads || [];
			diagnostics.forEach(function (diagnostic) {
				if (reads.indexOf(diagnostic.path) >= 0 && !found.some(function (other) { return other.path === at && other.message === diagnostic.message; })) {
					found.push({ severity: diagnostic.severity, code: diagnostic.code, path: at, message: diagnostic.message, hint: diagnostic.next });
				}
			});
			childSlotNamesForMutation(blocks, node).forEach(function (slot) {
				if (Array.isArray(node[slot])) found = found.concat(readerDiagnostics(node[slot], at + "/" + slot, blocks, analysisById, diagnostics));
			});
		});
		return found;
	}

	function describeTreeRequest(request, blocks) {
		request = request || {};
		var target = String(request.target || "flow");
		var children = [];
		var writable = request.sourceWritable !== false && request.readOnly !== true && request.readOnlyReference !== true;
		function wantsProjection(root) {
			return !Array.isArray(request.projectionPaths) || request.projectionPaths.some(function (path) {
				var parts = parseMutationPath(path);
				return !parts.length || parts[0] === root;
			});
		}
		if (target === "flow") {
			var definition = request.definition !== undefined && request.definition !== null
				? canonicalFlowDefinition(normalizeTree(request.definition))
				: parseSource(sourceForFlowDescription(request, blocks));
			var activeBlocks = blocksWithFlowHelpers ? blocksWithFlowHelpers(blocks, definition) : blocks;
			var diagnostics = (env.listPageDiagnostics ? env.listPageDiagnostics(definition, activeBlocks) : [])
				.concat(emptyPropertyDiagnostics(definition.nodes, "/nodes", activeBlocks));
			definition = expandFlowDefinition(activeBlocks, definition, { authoring: true });
			var analysisById = {}, shown = request.includeAnalysis === true || request.includeProperties === true || request.includeSchema === true;
			if (shown || env.unassignedLocalDiagnostics) {
				var analysisRequest = Object.assign({}, request, {
					allowRequestableSchema: false
				});
				analysisRequest.flowSource = sourceFromDefinition(definition);
				try {
					var analysis = analyzeFlowDefinition(activeBlocks, definition, analysisRequest);
					if (shown) analysisById = analysisByNodeId(analysis);
					var unread = analysis.unassignedLocals && env.unassignedLocalDiagnostics ? env.unassignedLocalDiagnostics(analysis) : [];
					if (env.undeclaredInputDiagnostics) unread = unread.concat(env.undeclaredInputDiagnostics(analysis, definition));
					if (unread.length) diagnostics = diagnostics.concat(readerDiagnostics(definition.nodes, "/nodes", activeBlocks, analysisByNodeId(analysis), unread));
				} catch (error) {
					if (error.code !== "UNKNOWN_BLOCK" && error.code !== "BLOCK_DEPENDENCY_MISSING") throw error;
				}
			}
			addContracts(children, definition.contracts, "contracts", writable);
			addBindings(children, definition.bindings, "bindings", writable);
			var flowMeta = definition.flow || definition._flow || {};
			if (flowMeta.config !== undefined) addConfig(children, flowMeta.config, "flow.config", {}, request);
			if (env.effectiveConfigTrace) addEffectiveConfig(children, env.effectiveConfigTrace, request, definition);
			// The inputs of the header have their node, which takes a new one and is there before the first; inputs written
			// the former ways (input, or beside the header) stay shown as they are. The first input is written in the
			// _flow header of the text, alone: a text without that header (FlowScript or not) shows no Inputs node to fill.
			var formerInputs = !flowMeta.inputs && (flowMeta.input || definition.inputs || definition.input);
			if (flowMeta.inputs || !formerInputs && writable && typeof request.flowSource === "string" && !!env.flowScriptHeaderEntry
					&& env.isFlowScriptSource(request.flowSource) && env.flowScriptHeaderEntry(request.flowSource, "inputs", {}) !== null) {
				addFlowInputs(children, flowMeta.inputs, (definition.flow || !definition._flow ? "flow." : "_flow.") + "inputs", writable);
			}
			[["inputs", "input", "Inputs"], ["outputs", "output", "Outputs"]].forEach(function (entry) {
				if (entry[0] === "inputs" && !formerInputs) return;
				var owner = flowMeta[entry[0]] || flowMeta[entry[1]] ? flowMeta : definition;
				var key = owner[entry[0]] ? entry[0] : entry[1];
				var path = (owner === flowMeta ? (definition.flow ? "flow." : "_flow.") : "") + key;
				addFlowSchema(children, owner[key], path, entry[0], entry[2], writable);
			});
			addHelpers(children, definition.helpers || [], "helpers", activeBlocks, analysisById,
				request.sourceFile || request.sourcePath || "", writable);
			// Instances are edited in this Flow, not in the library defining their block.
			// Block provenance remains available separately as blockSource/blockProvider.
			addNodes(children, definition.nodes || [], "nodes", activeBlocks, analysisById, {
				debugSource: env.debugSourceInfo ? env.debugSourceInfo(request, activeBlocks, true) : null,
				sourcePath: String(request.sourceFile || request.sourcePath || ""),
				sourceWritable: writable, writable: writable,
				readOnly: !writable, readOnlyReference: request.readOnlyReference === true
			});
			tellBackendNodeDiagnostics(children, diagnostics);
		} else if (target === "engine") {
			var engine = request.definition !== undefined && request.definition !== null
				? normalizeTree(request.definition)
				: parseYamlSource(request.engineSource, "version: 1\n");
			if (wantsProjection("engine")) addEngineMetadata(children, engine, "engine");
			if (wantsProjection("bindings")) addBindings(children, engine.bindings, "bindings", writable);
			// A presentation collection can contain entries backed by distinct source
			// paths. Always reproject the complete collection for either source branch.
			if (wantsProjection("config") || wantsProjection("configs")) {
				var configurations = env.configurationDefinitions ? env.configurationDefinitions(engine) : engine.configs || {};
				var createConfiguration = Object.assign({}, configCreationDescriptors()[0], {
					label: "Add named configuration", name: "configuration",
					description: "Creates a reusable project configuration. Add groups and settings, then associate its name with a tag: "
						+ "its values are merged over default for the Flows of that tag."
				});
				var configCollection = [];
				addConfig(configCollection, configurations, "configs", engine.configVisibility, request, {
					name: "configs", label: "Configs", mutationOp: "replace",
					description: "default applies to every Flow of the project. The named configurations selected by a Flow's tags are merged "
						+ "over it value by value, from the first tag to the last: for a value set several times, the last one wins.",
					creationDescriptors: [createConfiguration]
				});
				var commonConfiguration = [];
				addConfig(commonConfiguration, engine.config, "config", engine.configVisibility, request, {
					name: "default", label: "default", collection: false,
					description: "Common project configuration of every Flow. The named configurations selected by its tags are merged over it, "
						+ "in tag order; the last one wins."
				});
				configCollection[0].children.unshift(commonConfiguration[0]);
				children.push(configCollection[0]);
			}
			if (wantsProjection("frontends")) addFrontendModels(children, engine.config, "frontends", request, blocks);
			if (wantsProjection("entities")) addEntities(children, request);
			if (wantsProjection("fragments") && request.includeFlowCatalog !== false) {
				addFragments(children, blocks);
			}
			if (wantsProjection("catalog") && request.includeFlowCatalog !== false) {
				addCatalog(children, blocks, {
					includePrivate: request.includePrivate !== false,
					origin: request.flowCatalogOrigin || "",
					includeLibraries: request.includeCatalogLibraries !== false,
					frontendConfig: engine.config || {},
					request: request
				});
			}
		} else {
			raise("UNKNOWN_TREE_TARGET", "Unknown Flow tree target: " + target);
		}
		return compactTreeResponse({
			ok: true,
			target: target,
			children: children
		}, request);
	}

	function authoringEngineDefinition(request) {
		request = request || {};
		if (request.definition !== undefined && request.definition !== null) {
			return normalizeTree(request.definition);
		}
		if (env.projectEngineDefinitionForRequest) {
			try {
				return normalizeTree(env.projectEngineDefinitionForRequest(request) || {});
			} catch (e) {
			}
		}
		return parseYamlSource(request.engineSource, "version: 1\n");
	}

	function authoringEngineTree(request, blocks) {
		request = request || {};
		return describeTreeRequest(Object.assign({}, request, {
			target: "engine",
			detail: "full",
			definition: authoringEngineDefinition(request)
		}), blocks);
	}

	function authoringTreeBaseFromEngineTree(request, tree, cloneProjection) {
		request = request || {};
		var surface = String(request.surface || "frontend");
		var engine = authoringEngineDefinition(request);
		var builder = authoringBuilderName(request, engine);
		var focus = surface === "frontend" ? findAuthoringBuilderNode(tree, builder) : null;
		if (cloneProjection === true) {
			focus = focus ? normalizeTree(focus) : null;
			tree = focus ? tree : normalizeTree(tree || {});
		}
		var children = focus ? [focus] : tree.children || [];
		var dynamicDescriptors = focus && focus.__authoringDescriptors || [];
		if (focus) {
			delete focus.__authoringDescriptors;
		}
		return {
			ok: true,
			target: "authoring",
			surface: surface,
			builder: builder,
			diagnostics: focus && focus.diagnostics || [],
			descriptors: dynamicDescriptors,
			children: children
		};
	}

	function authoringSourceTreeRequest(request) {
		request = request || {};
		var sourcePath = String(request.sourceFile || request.sourcePath || "");
		var rootPath = String(request.authoringRootPath || request.rootPath || "frontAst");
		var document = request.document || {};
		var documentTree = request.documentTree || request.tree || document.tree || {};
		function sourceIdentity(value) {
			// Match the provider's lexical file identity without probing every path on NFS.
			return value ? String(new File(value).getAbsoluteFile().toPath().normalize()) : "";
		}
		var normalizedSourcePath = sourceIdentity(sourcePath);
		function matchingRoots(nodes) {
			var matches = [];
			function collect(items) {
				(items || []).forEach(function (node) {
					var nodeSource = String(node && node.sourcePath || "");
					if (nodeSource && normalizedSourcePath &&
							sourceIdentity(nodeSource) === normalizedSourcePath) {
						matches.push(node);
						return; // Descendants belong to the same source, not additional roots.
					}
					collect(node && node.children);
				});
			}
			collect(nodes);
			return matches;
		}
		// Preserve navigation metadata, or use the provider's explicit isolated source roots.
		var candidates = matchingRoots(documentTree.children);
		if (!candidates.length) candidates = matchingRoots(document.sourceRoots);
		var root = candidates.length === 1 ? candidates[0] : null;
		if (!root) {
			return {
				ok: false,
				target: "authoringSource",
				sourcePath: sourcePath,
				rootPath: rootPath,
				children: [],
				error: {
					code: "AUTHORING_SOURCE_ROOT_NOT_FOUND",
					message: "The Flow Svelte authoring document must expose exactly one source root."
				}
			};
		}
		var sourceFile = sourcePath ? new File(sourcePath) : null;
		var projected = { children: [] };
		root = normalizeTree(root);
		// This tree replaces, in the Studio, the one the tree request described before the change: a call tells here
		// too what its requestable declares now (the parameters to propose, the schema of its result).
		// and what its source has to fix now, on the nodes of the tree: the document does not answer its diagnostics here
		tellFrontendNodeDiagnostics([root], mergeFrontendDiagnostics(document.diagnostics,
			flowSvelteCallContractDiagnostics(root, request.request || {})));
		projectingPage(document, request.request || {}, function () {
			addFrontendAuthoringNode(projected, root, rootPath, sourceFile);
		});
		return {
			ok: true,
			target: "authoringSource",
			sourcePath: sourcePath,
			rootPath: rootPath,
			children: projected.children
		};
	}

	function authoringBuilderName(request, engine) {
		var builder = String(request && request.builder || "");
		if (builder) {
			return builder;
		}
		var entries = frontbuilderSettings(engine && engine.config || {});
		return entries.length === 1 ? entries[0].name : "";
	}

	function findAuthoringBuilderNode(tree, builder) {
		var frontendsMatch = findTreeNode(tree, "frontends");
		var frontends = frontendsMatch && frontendsMatch.node ? frontendsMatch.node : frontendsMatch;
		if (!frontends) {
			var roots = tree && tree.children || [];
			for (var rootIndex = 0; rootIndex < roots.length; rootIndex++) {
				var root = roots[rootIndex];
				if (root && root.kind === "frontendBuilder"
						&& (!builder || root.type === builder)) {
					return root;
				}
			}
		}
		if (!frontends) {
			return null;
		}
		if (!builder) {
			return frontends;
		}
		var children = frontends.children || [];
		for (var i = 0; i < children.length; i++) {
			if (children[i].kind === "frontendBuilder" && children[i].type === builder) {
				return children[i];
			}
		}
		return null;
	}

	function authoringTreeBaseRequest(request, blocks) {
		performanceMark("frontend.base.serviceEntry");
		request = request || {};
		var includeBindings = request.includeBindings === true
			|| (request.includeBindings === undefined && !!request.property
				&& !!(request.focusPath || request.rootPath || request.path));
		var baseRequest = Object.assign({}, request, {
			focusPath: "",
			rootPath: "",
			path: "",
			detail: "full",
			includeChildren: true,
			includeBindings: includeBindings
		});
		delete baseRequest.mode;
		delete baseRequest.maxDepth;
		if (request.target === "flow") return describeTreeRequest(baseRequest, blocks);
		var engine = authoringEngineDefinition(baseRequest);
		performanceMark("frontend.base.engineDefinition");
		var tree = authoringEngineTree(Object.assign({}, baseRequest, { definition: engine }), blocks);
		performanceMark("frontend.base.engineTree");
		var base = authoringTreeBaseFromEngineTree(request, tree, false);
		performanceMark("frontend.base.focus");
		return base;
	}

	function projectAuthoringTreeResponse(base, request) {
		request = request || {};
		base = normalizeTree(base || {});
		var children = base.children || [];
		var focusPath = String(request.focusPath || request.rootPath || request.path || "");
		if (focusPath) {
			var scopedRoot = { children: children };
			var focused = findTreeNode(scopedRoot, focusPath);
			if (!focused || !focused.node) {
				return compactTreeResponse({
					ok: false,
					target: "authoring",
					surface: String(base.surface || request.surface || "frontend"),
					builder: String(base.builder || request.builder || ""),
					focusPath: focusPath,
					children: [],
					error: {
						code: "AUTHORING_TREE_FOCUS_NOT_FOUND",
						message: "No authoring tree node matches focusPath: " + focusPath
					},
					next: "Call frontend-svelte-tree without focusPath to discover valid paths, then retry with one returned path."
				}, request);
			}
			children = [focused.node];
		}
		base.focusPath = focusPath;
		base.children = children;
		return compactTreeResponse(base, request);
	}

	function authoringTreeRequest(request, blocks) {
		request = request || {};
		return projectAuthoringTreeResponse(authoringTreeBaseRequest(request, blocks), request);
	}

	function authoringDescriptors(request, engine, blocks) {
		request = request || {};
		if (request.target === "flow") {
			var definition = request.definition || parseSource(sourceForFlowRequest(request, blocks));
			var active = blocksWithFlowHelpers ? blocksWithFlowHelpers(blocks, definition) : blocks;
			var catalogEntries = Object.keys(active).sort().map(function (name) { return blockDescriptor(active[name]); });
			return env.filterVisibleDescriptors(catalogEntries, request).map(function (catalog) {
				if ((catalog.targets || ["backend"]).indexOf("backend") === -1) return null;
				var name = catalog.blockId;
				var localName = name.split(".").pop();
				var value = { id: localName, __flowImplicitId: localName, block: name };
				Object.keys(catalog.props || {}).forEach(function (key) {
					if (catalog.props[key].default !== undefined) value[key] = normalizeTree(catalog.props[key].default);
				});
				return Object.assign({}, catalog, {
					id: "flow.block." + name, label: catalog.label || name,
					definitionPath: "",
					category: "Flow blocks / " + (catalog.namespace || "Core"),
					properties: catalog.props || {}, traits: catalog.traits || [],
					acceptedPositions: ["inside", "before", "after"], insert: value,
					virtualPrototype: { kind: "node", type: name, definition: JSON.stringify(value) },
					authoringMutation: { op: "insert", value: value }
				});
			}).filter(function (descriptor) { return descriptor !== null; });
		}
		var surface = String(request.surface || "frontend");
		if (surface !== "frontend") {
			var componentsBuilder = catalogComponentsBuilder(request, engine);
			if (!componentsBuilder) {
				return [];
			}
			// Inside a component tree, the structure is authored with the builder blocks.
			return catalogComponentTreeFocus(request)
				? catalogComponentBlockDescriptors(componentsBuilder, engine, blocks, request)
				: catalogComponentCreateDescriptors(componentsBuilder, engine);
		}
		var builder = authoringBuilderName(request, engine);
		var entries = frontbuilderSettings(engine && engine.config || {});
		var descriptors = [];
		if (!entries.length) {
			descriptors = descriptors.concat(frontendCreateDescriptorsForConfig(engine && engine.config || {}) || []);
		} else {
			entries.forEach(function (entry) {
				if (builder && entry.name !== builder) {
					return;
				}
				descriptors = descriptors.concat(frontendBlocksForSettings(entry.name, entry.settings) || []);
				descriptors = descriptors.concat(frontendCreateDescriptorsForSettings(entry.name, entry.settings) || []);
			});
		}
		descriptors = descriptors.concat(frontendPortableBlockDescriptors(blocks));
		var seen = {};
		return descriptors.filter(function (descriptor) {
			var id = String(descriptor && descriptor.id || "");
			if (!id || seen[id]) {
				return false;
			}
			seen[id] = true;
			return true;
		});
	}

	function nextVirtualChildName(value, prefix) {
		value = value && typeof value === "object" && Object.prototype.toString.call(value) !== "[object Array]"
			? value : {};
		var index = 1;
		var name = prefix;
		while (Object.prototype.hasOwnProperty.call(value, name)) {
			name = prefix + (++index);
		}
		return name;
	}

	function focusedVirtualDescriptors(engine, focus, tree) {
		var definitions = nodeObjectValue(focus, "creationDescriptors");
		if (!Array.isArray(definitions)) return [];
		var summary = authoringNodeSummary(focus, tree);
		var out = [];
		authoringPaletteTargets(summary, "inside").forEach(function (target) {
			definitions.forEach(function (definition) {
				if (!frontendArray(definition.traits).length) {
					raise("INVALID_AUTHORING_DESCRIPTOR", "Creation descriptor requires explicit traits: " + definition.id);
				}
				if (!descriptorSlotMatch(definition, summary, target)) return;
				var path = String(target.sourceMutationPath || "");
				if (!path) return;
				var ofModel = /^entities(\.|$)/.test(path);
				var collection = valueAt(ofModel ? readEntityModelDocument(entityModelFile()) : engine, parseMutationPath(path));
				if (collection != null && (typeof collection !== "object" || Array.isArray(collection) && !ofModel)) return;
				var name = Array.isArray(collection) ? String(collection.length) : nextVirtualChildName(collection, definition.name || "item");
				var childPath = pointerPath(parseMutationPath(path).concat([name]));
				var descriptor = Object.assign({}, definition, {
					id: definition.id + "@" + target.id,
					targetSlotId: target.id,
					acceptedPositions: ["inside"],
					virtualPrototype: virtualNodeFromPlain(name, definition.kind, definition.type, childPath, name,
						definition.value, { traits: definition.traits, description: definition.description,
							sourceMutationPath: childPath, sourceWritable: target.sourceWritable }, definition.icon),
					authoringMutation: { op: "replace", __engineMutationPath: childPath, value: definition.value }
				});
				out.push(descriptor);
			});
		});
		return out;
	}

	function findTreeNode(root, path) {
		if (!root || !path) {
			return null;
		}
		var found = null;
		function nodeMatches(node) {
			return node && (node.path === path || node.sourceMutationPath === path);
		}
		function visit(node, parent) {
			if (!node || found) {
				return;
			}
			if (nodeMatches(node)) {
				found = {
					node: node,
					parent: parent || null
				};
				return;
			}
			(node.children || []).forEach(function (child) {
				visit(child, node);
			});
		}
		if (nodeMatches(root)) {
			return { node: root, parent: null };
		}
		(root.children || []).forEach(function (child) {
			visit(child, root);
		});
		return found;
	}

	function nodeJson(node, key) {
		var value = node && node[key];
		if (!value) {
			return {};
		}
		if (typeof value === "object") {
			return normalizeTree(value);
		}
		var text = String(value);
		try {
			// JSON.parse already returns a fresh plain object: a second deep copy only
			// costs time (it dominated palette computation on large projects).
			return JSON.parse(text);
		} catch (e) {
			return {};
		}
	}

	// Reads one projected attribute without copying the whole info/definition
	// object; only an object value is copied so callers keep a private instance.
	function nodeRawJson(node, key) {
		var value = node && node[key];
		if (!value) {
			return null;
		}
		if (typeof value === "object") {
			return value;
		}
		try {
			return JSON.parse(String(value));
		} catch (e) {
			return null;
		}
	}

	function nodeValues(node, keys) {
		var info = nodeRawJson(node, "info");
		var definition;
		var out = {};
		keys.forEach(function (key) {
			var value = info ? info[key] : undefined;
			if (value === undefined) {
				if (definition === undefined) definition = nodeRawJson(node, "definition");
				value = definition ? definition[key] : undefined;
			}
			out[key] = value !== null && typeof value === "object" ? normalizeTree(value) : value;
		});
		return out;
	}

	function nodeValue(node, key) {
		return nodeValues(node, [key])[key];
	}

	function nodeFlag(node, key) {
		var value = nodeValue(node, key);
		return value === true || String(value) === "true";
	}

	function nodeObjectValue(node, key) {
		var value = nodeValue(node, key);
		if (!value) {
			return {};
		}
		if (typeof value === "object") {
			return normalizeTree(value);
		}
		try {
			return normalizeTree(JSON.parse(String(value)));
		} catch (e) {
			return {};
		}
	}

	function inheritedWritable(value, fallback) {
		if (value === undefined || value === null || value === "") {
			return fallback;
		}
		return value === true || String(value) === "true";
	}

	function authoringDerivedSlots(focus) {
		var slots = {};
		var kind = String(focus.kind || "");
		var type = String(focus.type || "");
		var writable = focus.sourceWritable;
		function add(id, label, accepts, mutationPath) {
			slots[id] = {
				id: id,
				label: label,
				accepts: frontendArray(accepts),
				sourceMutationPath: String(mutationPath || ""),
				sourceWritable: writable
			};
		}
		if (kind === "frontendBuilder") {
			add("catalog", "Catalog", ["definition.page", "definition.layout", "definition.routePage",
				"definition.routeLayout", "definition.routeFolder", "definition.uiBlock"], "");
		}
		if (kind === "frontendRoutes" || kind === "frontendRouteRoot" || kind === "frontendRouteGroup"
			|| kind === "frontendRouteSegment" || kind === "frontendRouteChildren") {
			add("routes", "Routes", ["definition.routePage", "definition.routeLayout", "definition.routeFolder"], "");
		}
		if (kind === "folder" && type === "frontends") {
			add("builders", "Frontends", ["definition.frontendBuilder"], "");
		}
		if (type === "frontendBlockProvider" || type === "frontendBlockNamespace") {
			add("definitions", "Definitions", ["definition.uiBlock"], "");
		}
		if (type === "frontendBlocks") {
			add("uiBlocks", "UI blocks", ["definition.uiBlock"], "");
		}
		if (kind === "folder" && type === "frontendBlockProperties") {
			add("properties", "Properties", ["definition.property"], focus.sourceMutationPath || "props");
		}
		if (type === "frontendActionBlocks") {
			add("actionBlocks", "Action blocks", ["definition.clientAction", "definition.backendCall"], "");
		}
		if (type === "frontendStructureBlocks") {
			add("structureBlocks", "Structure blocks", ["definition.page", "definition.layout",
				"definition.layoutRegion", "definition.navigationItem"], "");
		}
		return slots;
	}

	function semanticSlotOwner(tree, reference) {
		if (reference.sourcePath === undefined) {
			return reference.ownerPath && findTreeNode(tree, String(reference.ownerPath));
		}
		if (!reference.sourcePath || !reference.ownerPath) return null;
		if (semanticOwnerTree !== tree) {
			semanticOwnerTree = tree;
			semanticOwnerIndex = {};
			function index(node) {
				var values = nodeValues(node, ["sourcePath", "sourceMutationPath"]);
				var source = values.sourcePath;
				var path = values.sourceMutationPath;
				if (source && path) {
					var key = JSON.stringify([String(source), String(path)]);
					(semanticOwnerIndex[key] || (semanticOwnerIndex[key] = [])).push(node);
				}
				(node.children || []).forEach(index);
			}
			index(tree);
		}
		var candidates = semanticOwnerIndex[JSON.stringify([String(reference.sourcePath), String(reference.ownerPath)])] || [];
		var owner = null;
		var contract;
		candidates.forEach(function (candidate) {
			var slot = nodeObjectValue(candidate, "slots")[reference.slotId];
			if (!slot) return;
			// Mirrors may share an AST identity, but must expose the same semantic rule.
			var signature = JSON.stringify([slot.accepts === undefined ? null : frontendArray(slot.accepts).sort(),
				slot.acceptsFrom || null, slot.acceptsFrom ? nodeObjectValue(candidate, "parentSlot") : null]);
			if (owner && signature !== contract) {
				raise("AMBIGUOUS_AUTHORING_SLOT_OWNER", "Conflicting slot contracts for " + reference.sourcePath + " / " + reference.ownerPath);
			}
			owner = candidate;
			contract = signature;
		});
		return owner ? { node: owner } : null;
	}

	// Follow explicit semantic ownership, never the layout of visual tree folders.
	function resolvedSlotAccepts(node, key, tree, seen) {
		var slots = nodeObjectValue(node, "slots");
		var slot = slots[key];
		if (!slot || typeof slot !== "object") {
			raise("INVALID_AUTHORING_SLOT", "Unknown semantic slot: " + node.path + " / " + key);
		}
		if (slot.acceptsFrom === undefined) {
			if (slot.accepts === undefined && seen && seen.length) {
				raise("UNRESOLVED_AUTHORING_SLOT", "Inherited slot has no explicit acceptance contract: " + node.path + " / " + key);
			}
			return frontendArray(slot.accepts);
		}
		if (slot.acceptsFrom !== "parentSlot" || slot.accepts !== undefined) {
			raise("INVALID_AUTHORING_SLOT", "A slot must declare either accepts or acceptsFrom: parentSlot.");
		}
		var identity = JSON.stringify([nodeValue(node, "sourcePath") || "",
			nodeValue(node, "sourcePath") ? nodeValue(node, "sourceMutationPath") : node.path, key]);
		seen = seen || [];
		if (seen.indexOf(identity) >= 0) {
			raise("CYCLIC_AUTHORING_SLOT", "Cyclic semantic slot inheritance at " + node.path + " / " + key);
		}
		var parentSlot = nodeObjectValue(node, "parentSlot");
		var owner = semanticSlotOwner(tree, parentSlot);
		if (!owner || !parentSlot.slotId) {
			raise("UNRESOLVED_AUTHORING_SLOT", "Missing semantic parent slot for " + node.path + " / " + key);
		}
		return resolvedSlotAccepts(owner.node, String(parentSlot.slotId), tree, seen.concat([identity]));
	}

	function normalizedAuthoringSlots(node, focus, tree) {
		var raw = nodeObjectValue(node, "slots");
		var slots = {};
		Object.keys(raw || {}).forEach(function (key) {
			var slot = raw[key] && typeof raw[key] === "object" ? normalizeTree(raw[key]) : {};
			slot.id = slot.id || key;
			slot.label = slot.label || key;
			slot.accepts = resolvedSlotAccepts(node, key, tree);
			slot.sourceMutationPath = String(slot.sourceMutationPath || "");
			slot.sourceWritable = inheritedWritable(slot.sourceWritable, focus.sourceWritable);
			slots[key] = slot;
		});
		if (focus.hasSlotContract) {
			return slots;
		}
		return authoringDerivedSlots(focus);
	}

	function authoringNodeSummary(node, tree) {
		if (!node) {
			return null;
		}
		var summary = {
			path: node.path || "",
			name: node.name || "",
			kind: node.kind || "",
			type: node.type || "",
			summary: node.summary || "",
			readOnly: nodeFlag(node, "readOnly"),
			readOnlyReference: nodeFlag(node, "readOnlyReference"),
			inferred: nodeFlag(node, "inferred"),
			sourceWritable: nodeValue(node, "sourceWritable") === undefined ? null : nodeFlag(node, "sourceWritable"),
			sourcePath: String(nodeValue(node, "sourcePath") || ""),
			insertSourcePath: String(nodeValue(node, "frontendInsertSourcePath") || ""),
			sourceMutationPath: String(nodeValue(node, "sourceMutationPath") || ""),
			insertMutationPath: String(nodeValue(node, "frontendInsertMutationPath") || ""),
			traits: frontendArray(nodeValue(node, "traits")),
			parentSlot: nodeObjectValue(node, "parentSlot"),
			hasSlotContract: nodeValue(node, "slots") !== undefined
		};
		summary.slots = normalizedAuthoringSlots(node, summary, tree);
		if (summary.parentSlot.ownerPath && summary.parentSlot.slotId) {
			var owner = semanticSlotOwner(tree, summary.parentSlot);
			if (!owner) raise("UNRESOLVED_AUTHORING_SLOT", "Missing semantic parent slot for " + node.path);
			var ownerWritable = nodeValue(owner.node, "sourceWritable");
			var parentSlots = normalizedAuthoringSlots(owner.node, {
				hasSlotContract: true, sourceWritable: ownerWritable === undefined ? null : nodeFlag(owner.node, "sourceWritable")
			}, tree);
			var parentSlot = parentSlots[summary.parentSlot.slotId];
			if (!parentSlot) raise("UNRESOLVED_AUTHORING_SLOT", "Unknown semantic parent slot for " + node.path);
			summary.parentInsertionSlot = Object.assign({}, parentSlot, {
				sourcePath: parentSlot.sourcePath || nodeValue(owner.node, "sourcePath") || "",
				readOnlyReference: parentSlot.readOnlyReference === true || nodeFlag(owner.node, "readOnlyReference"),
				sourceWritable: !nodeFlag(owner.node, "readOnly") && parentSlot.sourceWritable
			});
		}
		return summary;
	}

	function arrayContains(array, value) {
		if (!array || !array.length) {
			return true;
		}
		for (var i = 0; i < array.length; i++) {
			if (String(array[i]) === String(value)) {
				return true;
			}
		}
		return false;
	}

	function arraysIntersect(left, right) {
		left = frontendArray(left);
		right = frontendArray(right);
		if (!left.length || !right.length) {
			return false;
		}
		var values = {};
		left.forEach(function (value) {
			values[String(value)] = true;
		});
		for (var i = 0; i < right.length; i++) {
			if (values[String(right[i])]) {
				return true;
			}
		}
		return false;
	}

	function descriptorTargetMatch(descriptor, focus) {
		var targets = descriptor && descriptor.targetKinds || [];
		if (!targets || !targets.length) {
			return true;
		}
		var accepted = {};
		accepted[String(focus.kind || "")] = true;
		accepted[String(focus.type || "")] = true;
		if (focus.kind === "engine" || focus.type === "engine") {
			accepted.flowEngine = true;
		}
		for (var i = 0; i < targets.length; i++) {
			if (accepted[String(targets[i])]) {
				return true;
			}
		}
		return false;
	}

	function descriptorSlotMatch(descriptor, focus, target) {
		if (descriptor && descriptor.targetSlotId && descriptor.targetSlotId !== target.id) {
			return false;
		}
		var traits = frontendArray(descriptor && descriptor.traits);
		var accepts = frontendArray(target && target.accepts);
		if (target && target.contractDeclared) {
			return arraysIntersect(traits, accepts);
		}
		if (traits.length && accepts.length) {
			return arraysIntersect(traits, accepts);
		}
		return descriptorTargetMatch(descriptor, focus);
	}

	function descriptorPositionMatch(descriptor, position) {
		var accepted = descriptor && descriptor.acceptedPositions || [];
		position = position || "inside";
		if ((position === "before" || position === "after") && arrayContains(accepted, "inside")) {
			return true;
		}
		return arrayContains(accepted, position);
	}

	// One private contract view for structural mutations. Provider ASTs and virtual
	// beans share metadata; caller/cache trees remain untouched by simulations.
	function authoringMutationTree(tree) {
		tree = normalizeTree(tree);
		var nodes = [];
		function collect(node) {
			var info = nodeJson(node, "info");
			["sourcePath", "sourceMutationPath", "sourceWritable", "readOnly", "readOnlyReference",
				"traits", "slots", "parentSlot"].forEach(function (key) {
				if (info[key] === undefined && node[key] !== undefined) info[key] = node[key];
			});
			node.info = info;
			nodes.push(node);
			(node.children || []).forEach(collect);
		}
		if (!tree) raise("INVALID_AUTHORING_TREE", "Missing canonical authoring tree.");
		collect(tree);
		function path(node) { return String(nodeValue(node, "sourceMutationPath") || node.path || ""); }
		function source(node) { return String(nodeValue(node, "sourcePath") || ""); }
		function identity(node) { return JSON.stringify([source(node), path(node)]); }
		function parent(node) {
			var reference = nodeObjectValue(node, "parentSlot");
			var found = semanticSlotOwner(tree, reference);
			if (!found || !reference.slotId) raise("UNRESOLVED_AUTHORING_SLOT", "Missing semantic parent for " + path(node));
			return { node: found.node, id: String(reference.slotId) };
		}
		function slotProjection(node) {
			var reference = nodeObjectValue(node, "parentSlot");
			if (!reference.ownerPath) return false;
			var found = semanticSlotOwner(tree, reference);
			var slot = found && nodeObjectValue(found.node, "slots")[reference.slotId];
			return !!slot && source(node) === source(found.node) && path(node) === String(slot.sourceMutationPath || "");
		}
		// the name the tree shows, without the details that follow it
		function shown(node) { return String(node.label || node.name || node.id || path(node)).split(" \u00b7 ")[0]; }
		function writable(node) {
			return nodeFlag(node, "sourceWritable") && !nodeFlag(node, "readOnly") && !nodeFlag(node, "readOnlyReference");
		}
		function destination(request) {
			var targets = [];
			nodes.forEach(function (node) {
				if (source(node) !== String(request.sourcePath || "") || slotProjection(node)) return;
				var slots = nodeObjectValue(node, "slots");
				Object.keys(slots).forEach(function (key) {
					if (slots[key].sourceMutationPath === request.path || path(node) === request.path) {
						targets.push({ node: node, id: key });
					}
				});
			});
			// A clipboard drop on a leaf addresses its declared parent slot, never a path inferred from its spelling.
			if (!targets.length && request.op === "paste") {
				var leaves = nodes.filter(function (node) {
					return source(node) === String(request.sourcePath || "") && path(node) === request.path
						&& !slotProjection(node) && !Object.keys(nodeObjectValue(node, "slots")).length;
				});
				if (leaves.length === 1) targets.push(parent(leaves[0]));
			}
			if (targets.length !== 1) raise("INVALID_AUTHORING_DESTINATION", "Choose one declared destination slot: " + request.path);
			return targets[0];
		}
		// The object a paste goes after: the one the host asks, or the object chosen in the tree when it holds nothing or
		// not such an object. The traits of the clipboard only choose the place, the inserted object is validated.
		function pastedAfter(request) {
			if (request.op !== "paste" || ["auto", "after"].indexOf(request.position) < 0) return null;
			var chosen = nodes.filter(function (node) {
				return source(node) === String(request.sourcePath || "") && path(node) === request.path && !slotProjection(node);
			});
			if (chosen.length !== 1 || !nodeObjectValue(chosen[0], "parentSlot").ownerPath) return null;
			if (request.position === "after") return chosen[0];
			var target;
			try { target = destination(request); } catch (_noSingleSlot) { return chosen[0]; }
			var summary = slotSummary(target);
			return identity(target.node) === identity(chosen[0]) && descriptorSlotMatch({ traits: request.traits || [] }, summary.focus,
				Object.assign({}, summary.slot, { contractDeclared: true })) ? null : chosen[0];
		}
		function isWithin(node, ancestor) {
			var seen = [];
			while (node) {
				var key = identity(node);
				if (key === identity(ancestor)) return true;
				if (seen.indexOf(key) >= 0) raise("CYCLIC_AUTHORING_SLOT", "Cyclic semantic ownership at " + path(node));
				seen.push(key);
				if (!nodeObjectValue(node, "parentSlot").ownerPath) return false;
				node = parent(node).node;
			}
			return false;
		}
		function slotSummary(owner) {
			var focus = authoringNodeSummary(owner.node, tree);
			var slot = focus.slots[owner.id];
			if (!focus.hasSlotContract || !slot) raise("INVALID_AUTHORING_SLOT", "Unknown declared slot: " + owner.id);
			return { focus: focus, slot: slot };
		}
		function writableSlot(owner) {
			var slot = slotSummary(owner).slot;
			if (!writable(owner.node) || slot.sourceWritable !== true || !slot.sourceMutationPath) {
				raise("READ_ONLY_AUTHORING_TARGET", "Source or destination slot is not writable.");
			}
			return slot;
		}
		function subtree(root) {
			return nodes.filter(function (node) { return !slotProjection(node) && isWithin(node, root); });
		}
		function validate(subtreeNodes) {
			subtreeNodes.forEach(function (node) {
				var owner = parent(node);
				var target = slotSummary(owner);
				if (!descriptorSlotMatch({ traits: nodeValue(node, "traits") }, target.focus,
					Object.assign({}, target.slot, { contractDeclared: true }))) {
					raise("INCOMPATIBLE_AUTHORING_SLOT", "\"" + shown(node) + "\" is not accepted in " + (target.slot.label || owner.id) + " of \"" + shown(owner.node) + "\".");
				}
				// Resolve empty inherited branches too.
				authoringNodeSummary(node, tree);
			});
		}
		function slotChildren(owner) {
			return nodes.filter(function (node) {
				var reference = nodeObjectValue(node, "parentSlot");
				if (!reference.ownerPath || reference.slotId !== owner.id || slotProjection(node)) return false;
				return identity(parent(node).node) === identity(owner.node);
			});
		}
		return {
			move: function (request) {
				var from = String(request.from || request.source || "");
				var fromId = String(request.fromId || "");
				var candidates = nodes.filter(function (node) {
					return source(node) === String(request.sourcePath || "") && !slotProjection(node)
						&& (fromId ? String(node.id || nodeJson(node, "definition").id || "") === fromId : path(node) === from);
				});
				if (candidates.length !== 1) raise("INVALID_AUTHORING_MOVE", "Move source is missing or ambiguous: " + (fromId || from));
				var moving = candidates[0];
				var oldParent = parent(moving);
				var target = destination(request);
				if (isWithin(target.node, moving)) raise("INVALID_AUTHORING_MOVE", "Cannot move an object into its own subtree.");
				writableSlot(oldParent);
				var newSlot = writableSlot(target);
				if (!writable(moving)) raise("READ_ONLY_AUTHORING_TARGET", "Move source is read-only.");
				var descendants = subtree(moving);
				moving.info.parentSlot = { ownerPath: path(target.node), slotId: target.id };
				if (source(target.node)) moving.info.parentSlot.sourcePath = source(target.node);
				validate(descendants);
				return { ok: true, from: path(moving), path: newSlot.sourceMutationPath };
			},
			insertTarget: function (request) {
				var after = pastedAfter(request);
				var target = after ? parent(after) : destination(request);
				var slot = writableSlot(target);
				if (!slot.accepts.length) raise("INCOMPATIBLE_AUTHORING_SLOT", "The destination slot accepts no children.");
				var count = slotChildren(target).length;
				var index = after ? slotChildren(target).indexOf(after) + 1 : request.op === "insert" && request.index !== undefined && request.index !== null
					? Number(request.index) : count;
				if (!isFinite(index) || Math.floor(index) !== index) raise("INVALID_AUTHORING_INSERT", "Insertion index must be an integer.");
				return { ok: true, path: slot.sourceMutationPath, index: Math.max(0, Math.min(index, count)), count: count };
			},
			replaceSelectionTarget: function (request) {
				var paths = request.paths || [];
				if (!Array.isArray(paths) || !paths.length) raise("INVALID_AUTHORING_SELECTION", "Select at least one object.");
				var selected = paths.map(function (selectedPath) {
					var matches = nodes.filter(function (node) {
						return source(node) === String(request.sourcePath || "") && path(node) === selectedPath && !slotProjection(node);
					});
					if (matches.length !== 1) raise("INVALID_AUTHORING_SELECTION", "Object is missing or ambiguous: " + selectedPath);
					if (!writable(matches[0])) raise("READ_ONLY_AUTHORING_TARGET", "Selected object is read-only: " + selectedPath);
					return matches[0];
				});
				var owner = parent(selected[0]);
				var slot = writableSlot(owner);
				var siblings = slotChildren(owner);
				var indexes = selected.map(function (node) {
					var currentOwner = parent(node);
					if (identity(currentOwner.node) !== identity(owner.node) || currentOwner.id !== owner.id) {
						raise("INVALID_AUTHORING_SELECTION", "Selected objects must belong to the same semantic slot.");
					}
					return siblings.indexOf(node);
				}).sort(function (a, b) { return a - b; });
				indexes.forEach(function (index, position) {
					if (index < 0 || (position && index === indexes[position - 1])) {
						raise("INVALID_AUTHORING_SELECTION", "Select each sibling exactly once.");
					}
				});
				return { ok: true, path: slot.sourceMutationPath, index: indexes[0], count: siblings.length,
					resultCount: siblings.length - indexes.length + 1,
					paths: indexes.map(function (index) { return path(siblings[index]); }) };
			},
			proposedSubtree: function (request) {
				var target = destination(request);
				var children = slotChildren(target);
				var count = request.resultCount === undefined ? request.count + 1 : request.resultCount;
				if (children.length !== count || !children[request.index]) {
					raise("INVALID_AUTHORING_RESULT", "The canonical projection did not produce the expected subtree replacement.");
				}
				var inserted = children[request.index];
				validate(subtree(inserted));
				return { ok: true, path: path(inserted) };
			}
		};
	}

	function authoringMoveFromTreeRequest(request, tree) {
		return authoringMutationTree(tree).move(request || {});
	}

	function authoringInsertTargetFromTreeRequest(request, tree) {
		return authoringMutationTree(tree).insertTarget(request || {});
	}

	function authoringReplaceSelectionTargetFromTreeRequest(request, tree) {
		return authoringMutationTree(tree).replaceSelectionTarget(request || {});
	}

	function authoringProposedSubtreeFromTreeRequest(request, tree) {
		return authoringMutationTree(tree).proposedSubtree(request || {});
	}
	function paletteKey(value) {
		return String(value === undefined || value === null ? "" : value).toLowerCase().replace(/[^a-z0-9]+/g, "");
	}

	// The names an agent writes in a query: tag, name, label, local name, and the last part of the id.
	function descriptorIdentityKeys(descriptor) {
		var id = String(descriptor && descriptor.id || "");
		return [descriptor.tag, descriptor.name, descriptor.label, descriptor.localName, id.substring(id.lastIndexOf(".") + 1)]
			.map(paletteKey).filter(function (key) { return key !== ""; });
	}

	/**
	 * How closely a candidate answers a query, lower first: 0 its name is the query (Form for "Form"), 1 its name is a
	 * word of it (Textarea for "textarea multi-line"), 2 its name starts with the query, 3 contains it, 4 a match in
	 * its category or description only (Input says "a form field"). A limited palette answer keeps the first ones.
	 */
	function descriptorQueryRank(descriptor, query) {
		var key = paletteKey(query);
		if (!key) {
			return 4;
		}
		var names = descriptorIdentityKeys(descriptor);
		if (names.indexOf(key) !== -1) {
			return 0;
		}
		var words = String(query || "").split(/\s+/).map(paletteKey).filter(function (word) { return word.length > 1; });
		if (words.some(function (word) { return names.indexOf(word) !== -1; })) {
			return 1;
		}
		if (names.some(function (name) { return name.indexOf(key) === 0; })) {
			return 2;
		}
		return names.some(function (name) { return name.indexOf(key) !== -1; }) ? 3 : 4;
	}

	function descriptorMatchesQuery(descriptor, query) {
		var rawQuery = String(query || "").trim();
		query = rawQuery.toLowerCase();
		if (!query) {
			return true;
		}
		// a word of the query that is the name of the candidate ("textarea multi-line" names Textarea)
		if (descriptorQueryRank(descriptor, rawQuery) <= 1) {
			return true;
		}
		var text = [
			descriptor.id,
			descriptor.name,
			descriptor.localName,
			descriptor.tag,
			descriptor.label,
			descriptor.category,
			descriptor.description,
			descriptor.kind
		].join(" ").toLowerCase();
		if (text.indexOf(query) !== -1) {
			return true;
		}
		var rawTokens = rawQuery.split(/\s+/).filter(function (token) {
			return token.length > 1;
		});
		var strongTokens = rawTokens.filter(function (token) {
			return /[a-z][A-Z]/.test(token) || /[._:/-]/.test(token);
		});
		if (strongTokens.length) {
			var identity = [
				descriptor.id,
				descriptor.name,
				descriptor.localName,
				descriptor.tag,
				descriptor.label
			].join(" ").toLowerCase().replace(/[^a-z0-9]+/g, "");
			return strongTokens.some(function (token) {
				return identity.indexOf(token.toLowerCase().replace(/[^a-z0-9]+/g, "")) !== -1;
			});
		}
		var ignored = {
			a: true, an: true, and: true, the: true, for: true, from: true, with: true,
			add: true, create: true, use: true, current: true, local: true,
			action: true, actions: true, block: true, blocks: true, component: true, components: true
		};
		var tokens = rawTokens.map(function (token) {
			return token.toLowerCase();
		}).filter(function (token) {
			return !ignored[token];
		});
		if (!tokens.length) {
			return text.indexOf(query) !== -1;
		}
		return tokens.some(function (token) {
			return text.indexOf(token) !== -1;
		});
	}

	function descriptorMutationTargetIssue(descriptor, focus, position, target) {
		var insert = descriptor && descriptor.insert || {};
		if (focus.readOnlyReference || target && target.readOnlyReference) {
			return "readOnlyReference";
		}
		var writable = target && target.sourceWritable !== undefined && target.sourceWritable !== null
			? target.sourceWritable
			: focus.sourceWritable;
		if (insert.__engineMutationPath || insert.__frontendMutationPath) {
			return null;
		}
		if (insert.__frontendCreateSource) {
			return writable === false ? "noWritableSource" : null;
		}
		if (writable === false) {
			return "noWritableSource";
		}
		if (target && target.sourceMutationPath) {
			return null;
		}
		if (position === "before" || position === "after") {
			return focus.sourceMutationPath ? null : "noMutationPath";
		}
		return (focus.insertMutationPath || focus.sourceMutationPath) ? null : "noMutationPath";
	}

	function descriptorMutationTargetPossible(descriptor, focus, position, target) {
		return descriptorMutationTargetIssue(descriptor, focus, position, target) === null;
	}

	function cloneAuthoringInsert(insert) {
		return normalizeTree(insert || {});
	}

	function descriptorPropertyContract(properties, descriptor) {
		// A binding takes a literal, an @source or an expression in braces: free in visual content, composed from the visible
		// sources in actions (the value of an action, If.test), as the description of the property says.
		var out = {};
		Object.keys(properties || {}).sort().forEach(function (name) {
			var definition = properties[name] || {};
			var kind = String(definition.kind || definition.type || "text");
			var item = {
				kind: kind,
				type: String(definition.type || kind || "unknown"),
				intents: kind === "binding" || String(definition.type || "") === "binding"
					? ["literal", "expression", "source"]
					: ["literal"]
			};
			if (definition.default !== undefined) {
				item.default = normalizeTree(definition.default);
			}
			if (Object.prototype.toString.call(definition["enum"]) === "[object Array]" && definition["enum"].length <= 16) {
				item["enum"] = normalizeTree(definition["enum"]);
			}
			if (definition.required === true) {
				item.required = true;
			}
			// a hidden property (a compatibility alias...) still reads in sources, but is neither offered nor
			// documented, as in the Properties of the Studio
			if (definition.hidden === true) {
				item.hidden = true;
			}
			["label", "category", "description", "shortDescription", "longDescription"].forEach(function (key) {
				if (definition[key] !== undefined && definition[key] !== null && String(definition[key]) !== "") {
					item[key] = normalizeTree(definition[key]);
				}
			});
			out[name] = item;
		});
		return out;
	}

	function frontendDefinitionFolder(descriptor) {
		return frontendStructureBlock(descriptor)
			? "structureBlocks"
			: frontendActionBlock(descriptor)
				? "actionBlocks"
				: "uiBlocks";
	}

	function frontendDefinitionPath(descriptor, builder) {
		var provider = frontendCatalogProvider(descriptor);
		var namespace = frontendCatalogNamespace(descriptor);
		var blockId = String(descriptor && (descriptor.id || descriptor.name) || "");
		if (!provider || !blockId) {
			return "";
		}
		return [
			"frontends",
			"builder_" + safeVirtualName("builder", builder || descriptor.builder || "svelte"),
			"catalog",
			"provider_" + safeVirtualName("provider", provider),
			"namespace_" + safeVirtualName("namespace", namespace),
			frontendDefinitionFolder(descriptor),
			"block_" + safeVirtualName("block", blockId)
		].join(".");
	}

	function descriptorItem(descriptor, target, detail) {
		var out = {};
		var compact = String(detail || "") === "compact";
		["id", "name", "localName", "label", "category", "kind", "icon", "description", "provider", "namespace", "file",
			"iconify", "iconUrl", "iconSvg", "iconFile", "iconFile16", "iconFile32",
			"sourceBacked", "descriptorKind", "sourceWritable", "runtime", "sourceRelativePath", "sourceOrigin"].forEach(function (key) {
			if (descriptor[key] !== undefined && descriptor[key] !== null && descriptor[key] !== "") {
				out[key] = descriptor[key];
			}
		});
		var definitionPath = descriptor.definitionPath !== undefined ? descriptor.definitionPath : frontendDefinitionPath(descriptor);
		if (definitionPath) {
			out.definitionPath = definitionPath;
		}
		if (out.icon && !out.iconFile && !out.iconFile16 && !out.iconFile32) {
			var resolvedIcon = virtualIcon(out.icon);
			["iconify", "iconUrl", "iconSvg", "iconFile", "iconFile16", "iconFile32"].forEach(function (key) {
				if (resolvedIcon[key] !== undefined && resolvedIcon[key] !== null && String(resolvedIcon[key]) !== "") {
					out[key] = resolvedIcon[key];
				}
			});
		}
		// the palette offers what a new object sets: a hidden property is neither offered nor documented
		var properties = descriptorPropertyContract(descriptor.properties, descriptor);
		Object.keys(properties).forEach(function (name) {
			if (properties[name].hidden === true) {
				delete properties[name];
			}
		});
		if (Object.keys(properties).length) {
			out.properties = properties;
		}
		// Documentation travels with every palette item, compact or not: the host only
		// renders it. One list of properties with label and description, no editor schema.
		var documentedProperties = [];
		Object.keys(descriptor.properties || {}).forEach(function (key) {
			var property = descriptor.properties[key];
			if (!property || typeof property !== "object" || property.hidden === true) return;
			documentedProperties.push({
				name: key,
				label: String(property.label || key),
				description: String(property.description || property.shortDescription || "")
			});
		});
		if (documentedProperties.length) {
			out.documentation = { properties: documentedProperties };
		}
		// The events the block raises (click, selectionChange...), each with the handler that receives it in the Events of
		// the block: an agent read them in the guide only.
		if (descriptor.events && typeof descriptor.events === "object" && !Array.isArray(descriptor.events) && Object.keys(descriptor.events).length) {
			out.events = {};
			Object.keys(descriptor.events).forEach(function (name) {
				var event = descriptor.events[name] && typeof descriptor.events[name] === "object" ? descriptor.events[name] : {};
				out.events[name] = { handler: "On" + name.charAt(0).toUpperCase() + name.substring(1), label: String(event.label || name),
					description: String(event.description || "") };
			});
		}
		// Traits travel with every item: a block dropped on another node than the one of the
		// palette goes to the slot of that node that accepts them.
		out.traits = frontendArray(descriptor.traits);
		if (!compact) {
			out.slots = descriptor.slots || {};
		}
		out.targetKinds = descriptor.targetKinds || [];
		out.acceptedPositions = descriptor.acceptedPositions || [];
		if (descriptor.virtualPrototype) {
			out.virtualPrototype = normalizeTree(descriptor.virtualPrototype);
		}
		if (target) {
			out.targetSlot = {
				id: target.id,
				label: target.label,
				accepts: target.accepts || [],
				sourceMutationPath: target.sourceMutationPath || "",
				sourcePath: target.sourcePath || "",
				position: target.position || "inside",
				mode: target.mode || "inside"
			};
			if (target.index !== undefined && target.index !== null) {
				out.targetSlot.index = target.index;
			}
		}
		if (descriptor.insert) {
			out.insert = cloneAuthoringInsert(descriptor.insert);
			if (target && target.sourcePath && out.insert.__frontendCreateSource) {
				out.insert.__frontendCreateSource.targetSourcePath = target.sourcePath;
			}
		}
		if (descriptor.insert && descriptor.insert.__frontendCreateSource) {
			out.authoringAction = { id: String(descriptor.id || ""), surface: String(descriptor.authoringSurface || "frontend"),
				builder: String(descriptor.builder || "") };
		} else if (descriptor.virtualPrototype && descriptor.authoringMutation) {
			out.authoringAction = { id: String(descriptor.id || "") };
		} else if (descriptor.authoringMutation) {
			out.authoringMutation = normalizeTree(descriptor.authoringMutation);
		}
		return out;
	}

	function indexedMutationPath(path) {
		path = String(path || "");
		var match = /^(.*)\[(\d+)\]$/.exec(path);
		return match ? { path: match[1], index: Number(match[2]) } : null;
	}

	function siblingInsertionTarget(focus, position, mode) {
		if (position !== "before" && position !== "after") {
			return null;
		}
		var indexed = indexedMutationPath(focus && focus.sourceMutationPath);
		var parentSlot = focus && focus.parentInsertionSlot;
		if (!indexed || !parentSlot || parentSlot.sourceMutationPath !== indexed.path) {
			return null;
		}
		return {
			id: parentSlot.id,
			label: parentSlot.label,
			contractDeclared: true,
			accepts: parentSlot.accepts,
			collection: parentSlot.collection,
			sourceMutationPath: parentSlot.sourceMutationPath,
			sourcePath: parentSlot.sourcePath,
			sourceWritable: parentSlot.sourceWritable,
			readOnlyReference: parentSlot.readOnlyReference === true || focus.readOnlyReference === true,
			position: position,
			mode: mode || "sibling",
			index: position === "before" ? indexed.index : indexed.index + 1
		};
	}

	function authoringPaletteTargets(focus, position, mode) {
		position = position || "inside";
		var siblingTarget = siblingInsertionTarget(focus, position, mode);
		if (siblingTarget) {
			return [siblingTarget];
		}
		if (position === "before" || position === "after") return [];
		var targets = [];
		var slots = focus && focus.slots || {};
		Object.keys(slots).forEach(function (key) {
			var slot = slots[key] || {};
			var accepts = frontendArray(slot.accepts);
			if (!accepts.length) {
				return;
			}
			var mutationPath = String(slot.sourceMutationPath || "");
			if (!mutationPath && String(position || "inside") === "inside") {
				mutationPath = focus.insertMutationPath || focus.sourceMutationPath || "";
			}
			targets.push({
				id: slot.id || key,
				contractDeclared: focus.hasSlotContract,
				label: slot.label || key,
				accepts: accepts,
				sourceMutationPath: mutationPath,
				collection: slot.collection,
				sourcePath: slot.sourcePath || focus.sourcePath || "",
				sourceWritable: inheritedWritable(slot.sourceWritable, focus.sourceWritable),
				readOnlyReference: slot.readOnlyReference === true || focus.readOnlyReference === true,
				position: position,
				mode: mode || "inside"
			});
		});
		return targets;
	}

	// The palette begins with what a person adds most; a category that is not named here follows, in the catalog order.
	var PALETTE_FIRST = ["Flow blocks / Core", "Flow blocks / requestable", "Flow blocks / flow", "Flow blocks / entity", "Flow blocks / sql",
		"Flow blocks / http", "Flow blocks / list", "Flow blocks / object", "Flow blocks / text", "Flow blocks / number", "Flow blocks / value",
		"Flow blocks / compare", "Flow blocks / date", "Flow blocks / json", "Svelte / Events", "Svelte / Widgets", "Svelte / Layout",
		"Svelte / Forms", "Svelte / Data", "Svelte / Actions", "Svelte / Directives", "Project / Components", "Svelte / Display",
		"Svelte / Feedback", "Svelte / Overlays", "Svelte / Navigation", "Svelte / Lists", "Svelte / Media", "Entities"];
	var PALETTE_LAST = ["Svelte / FullSync", "Svelte / Variables", "Svelte / State", "Svelte / Lifecycle", "Svelte / Other browser events"];

	// The events the component of the selected node, or of the selected Events, raises, in the order of its props; null
	// when it raises none.
	function raisedEvents(info, descriptors) {
		var node = info.node && info.node.kind === "frontendEvents" ? info.parent : info.node;
		var tag = String(node && node.type || "");
		var owner = tag && descriptors.filter(function (descriptor) {
			return String(descriptor.tag || "") === tag && frontendArray(descriptor.handlers).length;
		})[0];
		return owner ? frontendArray(owner.handlers) : null;
	}

	function orderedPalette(items, raised) {
		function eventRank(item) {
			if (frontendArray(item.traits).indexOf("ui.event") < 0 || !raised) return -1;
			return raised.indexOf(String((item.insert || {}).tag || item.name || "").toLowerCase());
		}
		return items.map(function (item, index) {
			var event = eventRank(item);
			// an event of the browser the component does not declare still reaches it: apart, after the others
			if (raised && event < 0 && item.category === "Svelte / Events") item.category = "Svelte / Other browser events";
			var category = String(item.category || ""), first = PALETTE_FIRST.indexOf(category), last = PALETTE_LAST.indexOf(category);
			return { item: item, index: index, rank: first >= 0 ? first : PALETTE_FIRST.length + 1 + last, event: event };
		}).sort(function (a, b) {
			return a.rank - b.rank || a.event - b.event || a.index - b.index;
		}).map(function (entry) { return entry.item; });
	}

	function computeAuthoringPalette(request, tree, descriptors, focusInfo) {
		var position = String(request.position || "inside");
		var query = String(request.query || request.q || "");
		var focus = authoringNodeSummary(focusInfo.node, tree);
		var filters = {
			targetKinds: 0,
			acceptedPositions: 0,
			readOnly: 0,
			mutationTarget: 0,
			query: 0,
			noMatchingTrait: 0,
			noWritableSource: 0,
			noMutationPath: 0,
			readOnlyReference: 0,
			queryFiltered: 0
		};
		var targets = authoringPaletteTargets(focus, position, "inside");
		var items = [];
		// the candidates the query names that this node does not take (an action asked for on Events): said with where
		// they go, instead of an empty list. All of them are kept until the closest five are chosen: the first five in catalog
		// order left Text out of query "Text" (Badge, Combobox, EmptyState, Input and SearchField say text).
		var elsewhere = [];
		function noteElsewhere(descriptor) {
			if (query && descriptorMatchesQuery(descriptor, query)) elsewhere.push(descriptor);
		}
		(descriptors || []).forEach(function (descriptor) {
			if (sourceRecipeOccupied(descriptor, focusInfo, request) || sourceRecipeBeforeModel(descriptor, focusInfo.node)) return;
			if (descriptorExcludedByFocusChildren(descriptor, focusInfo.node)) {
				return;
			}
			if (!descriptorPositionMatch(descriptor, position)) {
				filters.acceptedPositions++;
				return;
			}
			if (!targets.length) {
				if (position === "before" || position === "after") {
					filters.noMutationPath++;
					return;
				}
				if (focus.hasSlotContract) {
					filters.noMatchingTrait++;
					return;
				}
				if (!descriptorTargetMatch(descriptor, focus)) {
					filters.targetKinds++;
					noteElsewhere(descriptor);
					return;
				}
				var legacyIssue = descriptorMutationTargetIssue(descriptor, focus, position, null);
				if (legacyIssue) {
					filters.mutationTarget++;
					if (filters[legacyIssue] !== undefined) {
						filters[legacyIssue]++;
					}
					return;
				}
				if (!descriptorMatchesQuery(descriptor, query)) {
					filters.query++;
					filters.queryFiltered++;
					return;
				}
				items.push(descriptorItem(descriptor, null, request.detail));
				return;
			}
			var matchedTrait = false;
			var matchedMutation = false;
			var lastIssue = "";
			targets.forEach(function (target) {
				if (!descriptorSlotMatch(descriptor, focus, target)) {
					return;
				}
				matchedTrait = true;
				var issue = descriptorMutationTargetIssue(descriptor, focus, position, target);
				if (issue) {
					lastIssue = issue;
					return;
				}
				matchedMutation = true;
				if (!descriptorMatchesQuery(descriptor, query)) {
					return;
				}
				items.push(descriptorItem(descriptor, target, request.detail));
			});
			if (!matchedTrait) {
				filters.noMatchingTrait++;
				filters.targetKinds++;
				noteElsewhere(descriptor);
				return;
			}
			if (!descriptorMatchesQuery(descriptor, query)) {
				filters.query++;
				filters.queryFiltered++;
				return;
			}
			if (!matchedMutation) {
				filters.mutationTarget++;
				if (lastIssue && filters[lastIssue] !== undefined) {
					filters[lastIssue]++;
				}
			}
		});
		var eligibleCount = items.length;
		if (query && items.length > 1) {
			// the closest names first, then the catalog order (a stable sort)
			items = items.map(function (item, index) {
				return { item: item, index: index, rank: descriptorQueryRank(item, query) };
			}).sort(function (a, b) {
				return a.rank - b.rank || a.index - b.index;
			}).map(function (entry) {
				return entry.item;
			});
		} else if (!query) {
			items = orderedPalette(items, raisedEvents(focusInfo, descriptors || []));
		}
		var requestedLimit = Math.floor(Number(request.limit || 0));
		var limit = isFinite(requestedLimit) && requestedLimit > 0 ? Math.min(requestedLimit, 100) : 0;
		if (limit && items.length > limit) {
			items = items.slice(0, limit);
		}
		var result = {
			ok: true,
			target: "authoring.palette",
			surface: String(request.surface || "frontend"),
			builder: String(request.builder || ""),
			focus: focus,
			targets: targets,
			position: position,
			query: query,
			candidateCount: (descriptors || []).length,
			eligibleCount: eligibleCount,
			returnedCount: items.length,
			truncated: items.length < eligibleCount,
			filters: filters,
			items: items
		};
		if (!eligibleCount && elsewhere.length) {
			// the closest names first, then the catalog order (a stable sort), five at most
			elsewhere = elsewhere.map(function (descriptor, index) {
				return { descriptor: descriptor, index: index, rank: descriptorQueryRank(descriptor, query) };
			}).sort(function (a, b) {
				return a.rank - b.rank || a.index - b.index;
			}).slice(0, 5).map(function (entry) {
				return entry.descriptor;
			});
			result.queryElsewhere = elsewhere.map(function (descriptor) {
				return { id: String(descriptor.id || ""), tag: String(descriptor.tag || ""), label: String(descriptor.label || descriptor.name || ""),
					targetKinds: frontendArray(descriptor.targetKinds) };
			});
			result.hint = paletteElsewhereHint(elsewhere[0], focusInfo.node, tree);
		}
		return result;
	}

	// Where a candidate the focused node does not take goes: an action inside an event handler (one of the handlers
	// under the focus when it has some), else the kinds of node it accepts.
	function paletteElsewhereHint(descriptor, node, tree) {
		var name = String(descriptor.tag || descriptor.label || descriptor.id || "");
		var kinds = frontendArray(descriptor.targetKinds);
		if (kinds.indexOf("frontendEventBlock") >= 0) {
			var handlers = (node && node.children || []).map(function (child) {
				return authoringNodeSummary(child, tree);
			}).filter(function (child) {
				return child && child.kind === "frontendEventBlock";
			}).map(function (child) { return child.path; }).slice(0, 3);
			return name + " is an action: it goes inside an event handler (OnClick, OnMount...), not on " + String(node && node.path || "this node") +
				". Call authoring-palette with the path of the handler" + (handlers.length ? " (" + handlers.join(", ") + ")" : ", after adding the handler under Events") + ".";
		}
		return name + " does not go on " + String(node && node.path || "this node") + "; it goes on a node of kind " + kinds.join(" or ") + ".";
	}

	function descriptorExcludedByFocusChildren(descriptor, focusNode) {
		var excludedId = String(descriptor && descriptor.excludedWhenChildId || "");
		if (!excludedId || !focusNode) {
			return false;
		}
		return (focusNode.children || []).some(function (child) {
			return String(nodeValue(child, "id") || "") === excludedId;
		});
	}

	function authoringTargetInfo(tree, path) {
		var exact = findTreeNode(tree, path);
		if (exact || !path || !File || !projectDir) return exact;
		function canonical(value) {
			var file = new File(String(value));
			if (!file.isAbsolute()) file = new File(projectDir(), String(value));
			return String(file.getCanonicalPath());
		}
		var source = canonical(path), found = null, holder = null;
		function visit(node, parent) {
			if (!node || found) return;
			var nodeSource = nodeValue(node, "sourcePath");
			if (nodeSource && canonical(nodeSource) === source) {
				// the builder and its Source model name the file of the first page too: the page itself comes first
				if (node.kind === "frontendBuilder" || node.kind === "frontendSource") holder = holder || {node: node, parent: parent};
				else { found = {node: node, parent: parent}; return; }
			}
			(node.children || []).forEach(function (child) { visit(child, node); });
		}
		visit(tree, null);
		return found || holder;
	}

	function unknownAuthoringTarget(tree, path) {
		var paths = [];
		function visit(node) {
			if (!node) return;
			if (node.path && /frontends.*routes/.test(String(node.path))) paths.push(String(node.path));
			(node.children || []).forEach(visit);
		}
		visit(tree);
		function common(value) { var i=0; while(i<value.length && i<path.length && value.charAt(i)===path.charAt(i)) i++; return i; }
		paths.sort(function(a,b) { return common(b)-common(a) || a.length-b.length || a.localeCompare(b); });
		return {code: "INVALID_AUTHORING_ACTION_TARGET", message: "Unknown authoring target: " + path + ".",
			details: {property: "action.targetPath", targetPath: path, validPaths: paths.slice(0,8)},
			hint: "Use the path or sourcePath returned by authoring-tree, or items[].apply.arguments unchanged. Nearby valid paths: " + paths.slice(0,8).join(", ")};
	}

	function sourceCreationDirectory(node) {
		if (node && node.kind === "frontendBuilder") {
			var routes = (node.children || []).filter(function(child) { return child.kind === "frontendRoutes"; })[0];
			if (routes) return String(nodeValue(routes, "sourcePath") || "");
			// Its model is missing: the source is created in the folder of this model, a Page as the model itself.
			var model = missingBuilderModel(node);
			return model.substring(0, sourceNameIndex(model) - 1);
		}
		return String(nodeValue(node, "sourcePath") || "");
	}

	/** @return where the name of the file starts in a source path, written with the separator of its platform ("\" on Windows) */
	function sourceNameIndex(path) {
		return Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\")) + 1;
	}

	/** @return the path of the model of a builder that shows no routes (its model is missing), else "" */
	function missingBuilderModel(node) {
		if (!node || node.kind !== "frontendBuilder"
				|| (node.children || []).some(function(child) { return child.kind === "frontendRoutes"; })) return "";
		return String(nodeValue(node, "sourcePath") || "");
	}

	// While the model of a builder is missing, the only recipe of its routes offered is the one that creates this model:
	// a layout or a route folder created before it would stay out of the tree.
	function sourceRecipeBeforeModel(descriptor, node) {
		var recipe = descriptor && descriptor.insert && descriptor.insert.__frontendCreateSource;
		var model = missingBuilderModel(node);
		if (!recipe || !model || String(recipe.directory || "").indexOf("${targetDirectory}") !== 0) return false;
		return recipe.directory !== "${targetDirectory}" || recipe.fileName !== model.substring(sourceNameIndex(model));
	}

	function sourceRecipeOccupied(descriptor, focusInfo, request) {
		if (!descriptorTargetMatch(descriptor, focusInfo.node)) return false;
		var recipe = descriptor && descriptor.insert && descriptor.insert.__frontendCreateSource;
		if (!recipe || recipe.directoryOnly || recipe.directory !== "${targetDirectory}" || !recipe.fileName || /\$\{/.test(recipe.fileName)) return false;
		var directory = sourceCreationDirectory(focusInfo.node);
		if (!directory || !env.planSourceCreation) return false;
		try {
			env.planSourceCreation(recipe, {builder: authoringBuilderName(request, authoringEngineDefinition(request)), targetDirectory: directory,
				drafts: request.frontendSourceDrafts || {}, sourceRemovals: request.sourceRemovals || []});
			return false;
		} catch (error) {
			if (String(error.code || "") === "SOURCE_ALREADY_EXISTS") return true;
			throw error;
		}
	}

	function setPagePaletteAddTarget(request, tree, descriptors, focusInfo, result) {
		var focus = focusInfo.node;
		var page = focus.kind === "frontendPage" ? focus : focusInfo.parent;
		if (!page || page.kind !== "frontendPage") return;
		var structures = (page.children || []).filter(function (child) { return child.kind === "frontendStructure"; });
		if (structures.length !== 1 || focus !== page && focus !== structures[0]) return;
		var structure = structures[0];
		if ((structure.children || []).length !== 1) return;
		var container = structure.children[0];
		var summary = authoringNodeSummary(container, tree);
		var content = authoringPaletteTargets(summary, "inside").filter(function (slot) {
			return arrayContains(slot.accepts, "ui.block");
		});
		if (!summary.hasSlotContract || summary.traits.indexOf("ui.block") < 0 || content.length !== 1) return;
		var nested = computeAuthoringPalette(request, tree, descriptors, { node: container, parent: structure });
		var slots = Object.create(null);
		nested.items.forEach(function (item) {
			var slot = item.targetSlot;
			if (slot && slot.id === content[0].id && slot.sourceMutationPath
				&& slot.sourcePath === result.focus.sourcePath) slots[item.id] = slot;
		});
		result.items.forEach(function (item) {
			if (item.insert && !item.authoringAction && !item.authoringMutation
				&& !item.insert.__engineMutationPath && !item.insert.__frontendMutationPath
				&& item.traits.indexOf("ui.block") >= 0 && slots[item.id]) {
				item.addTargetSlot = slots[item.id];
				result.addTargetPath = container.path;
			}
		});
	}

	function authoringPaletteFromTreeRequest(request, blocks, tree) {
		request = request || {};
		var engine = authoringEngineDefinition(request);
		tree = normalizeTree(tree || {});
		var descriptors = authoringDescriptors(request, engine, blocks)
			.concat(tree.descriptors || []);
		var seenDescriptors = {};
		descriptors = descriptors.filter(function (descriptor) {
			var id = String(descriptor && descriptor.id || "");
			if (!id || seenDescriptors[id]) {
				return false;
			}
			seenDescriptors[id] = true;
			return true;
		});
		var focusPath = String(request.focusPath || request.path || "");
		if (!focusPath) {
			var builderNode = findAuthoringBuilderNode(tree, authoringBuilderName(request, engine));
			focusPath = request.target === "flow" ? "nodes" : builderNode ? builderNode.path : "frontends";
		}
		var focusInfo = authoringTargetInfo(tree, focusPath);
		if (!focusInfo) {
			return {
				ok: false,
				target: "authoring.palette",
				error: {
					code: "AUTHORING_FOCUS_NOT_FOUND",
					message: "No authoring tree node matches focusPath: " + focusPath
				},
				focusPath: focusPath,
				candidateCount: descriptors.length,
				eligibleCount: 0,
				filters: {
					targetKinds: 0,
					acceptedPositions: 0,
					readOnly: 0,
					mutationTarget: 0,
					query: 0
				},
				items: []
			};
		}
		// the entries a node creates are named in the definition that holds them: the Flow for a Flow, else the engine
		descriptors = descriptors.concat(focusedVirtualDescriptors(request.target === "flow"
			? request.definition || parseSource(sourceForFlowRequest(request, blocks)) : engine, focusInfo.node, tree));
		request = Object.assign({}, request, {focusPath: focusInfo.node.path});
		var result = computeAuthoringPalette(request, tree, descriptors, focusInfo);
		if (request.pagePaletteAddTarget === true && String(request.position || "inside") === "inside") {
			setPagePaletteAddTarget(request, tree, descriptors, focusInfo, result);
		}
		if (result.eligibleCount === 0 && focusInfo.parent) {
			var cursor = focusInfo.parent;
			var fallbackResult = null;
			while (cursor) {
				var parentRequest = Object.assign({}, request, {
					focusPath: cursor.path
				});
				var parentResult = computeAuthoringPalette(parentRequest, tree, descriptors, {
					node: cursor,
					parent: null
				});
				if (parentResult.eligibleCount > 0) {
					fallbackResult = parentResult;
					break;
				}
				var parentInfo = findTreeNode(tree, cursor.path);
				cursor = parentInfo && parentInfo.parent;
			}
			var applyFallback = request.applyFallback === true && fallbackResult && fallbackResult.eligibleCount > 0;
			result.fallback = {
				applied: applyFallback,
				from: result.focus,
				to: fallbackResult ? fallbackResult.focus : authoringNodeSummary(focusInfo.parent, tree),
				available: !!fallbackResult,
				eligibleCount: fallbackResult ? fallbackResult.eligibleCount : 0,
				items: fallbackResult ? fallbackResult.items : [],
				reason: "No compatible candidate on focused node; using nearest parent insertion slot."
			};
			if (applyFallback) {
				fallbackResult.fallback = result.fallback;
				fallbackResult.fallback.applied = true;
				return fallbackResult;
			}
		}
		return result;
	}

	function authoringPaletteTreeRequest(request) {
		request = request || {};
		var surface = String(request.surface || "frontend");
		var focusPath = String(request.focusPath || request.path || "");
		var catalogFocus = focusPath === "catalog" || focusPath.indexOf(".catalog") >= 0;
		var treeRequest = Object.assign({}, request);
		if (treeRequest.includeFrontendCatalog === undefined || treeRequest.includeFrontendCatalog === null) {
			treeRequest.includeFrontendCatalog = surface === "frontend" && catalogFocus;
		}
		if (treeRequest.includeFlowCatalog === undefined || treeRequest.includeFlowCatalog === null) {
			treeRequest.includeFlowCatalog = surface !== "frontend";
		}
		if (treeRequest.includeBindings === undefined || treeRequest.includeBindings === null) {
			treeRequest.includeBindings = false;
		}
		// A frontend focus names its builder (frontends.<builder>...): the palette then
		// shares the builder tree the Studio projection already described.
		if (surface === "frontend" && !String(treeRequest.builder || "")) {
			var focusSegments = focusPath.split(".");
			if (focusSegments.length > 1 && focusSegments[0] === "frontends") {
				treeRequest.builder = focusSegments[1];
			}
		}
		// An engine-backed palette targets a node of the Studio projection (its
		// focusPath comes from there). Describe the engine with the projection's
		// catalog options so both share one cached tree instead of building two.
		if (surface !== "frontend" && String(treeRequest.target || "") === "engine") {
			if (treeRequest.flowCatalogOrigin === undefined || treeRequest.flowCatalogOrigin === null) {
				treeRequest.flowCatalogOrigin = "project";
			}
			if (treeRequest.includeCatalogLibraries === undefined || treeRequest.includeCatalogLibraries === null) {
				treeRequest.includeCatalogLibraries = false;
			}
		}
		return treeRequest;
	}

	function authoringPaletteRequest(request, blocks) {
		request = request || {};
		var treeRequest = authoringPaletteTreeRequest(request);
		return authoringPaletteFromTreeRequest(request, blocks,
			authoringTreeBaseRequest(treeRequest, blocks));
	}

	// Catalog > Components creates shared components in the project that defines them:
	// <builder root>/components/<namespace>, even for a library without builder settings.
	function catalogComponentsBuilder(request, engine) {
		var focus = String(request && (request.focusPath || request.path) || "");
		if (focus !== "catalog.components" && focus.indexOf("catalog.components.") !== 0) {
			return "";
		}
		var entries = frontbuilderSettings(engine && engine.config || {});
		return String(request.builder || entries.length && entries[0].name || "svelte");
	}

	function catalogComponentTreeFocus(request) {
		var focus = String(request && (request.focusPath || request.path) || "");
		return focus.indexOf("catalog.components.") === 0 && focus.indexOf(".nodes.") > 0;
	}

	function catalogComponentBlockDescriptors(builder, engine, blocks, request) {
		var entry = frontbuilderSettings(engine && engine.config || {}).filter(function (candidate) {
			return candidate.name === builder;
		})[0];
		// The component being authored is not offered inside itself.
		var focus = String(request && (request.focusPath || request.path) || "");
		var ownSegment = focus.substring(0, focus.indexOf(".nodes.")).split(".").pop();
		return (frontendBlocksForSettings(builder, entry ? entry.settings : {}) || []).filter(function (descriptor) {
			return safeVirtualName("block", descriptor.id || descriptor.name) !== ownSegment;
		}).concat(frontendPortableBlockDescriptors(blocks));
	}

	function catalogComponentCreateDescriptors(builder, engine) {
		var entry = frontbuilderSettings(engine && engine.config || {}).filter(function (candidate) {
			return candidate.name === builder;
		})[0];
		var descriptors = frontendCreateDescriptorsForSettings(builder, entry ? entry.settings : {}) || [];
		// A component declares its properties in its Properties folder.
		var propertyDescriptors = descriptors.filter(function (descriptor) {
			return String(descriptor && descriptor.kind || "") === "frontendPropertyDefinition";
		});
		return descriptors.filter(function (descriptor) {
			var recipe = descriptor && descriptor.insert && descriptor.insert.__frontendCreateSource;
			return recipe && String(descriptor.kind || "") === "frontendUiBlockDefinition";
		}).map(function (descriptor) {
			var copy = normalizeTree(descriptor);
			copy.targetKinds = (copy.targetKinds || []).concat(["frontendCatalogComponents"]);
			copy.insert.__frontendCreateSource.directory = "components/${namespacePath}";
			// Created from the Catalog projection: the action resolves its target there.
			copy.authoringSurface = "virtual";
			return copy;
		}).concat(propertyDescriptors);
	}

	// The name an author gives to the folder an action creates (a route segment login, a route group app): name of the
	// action, else its property segment, name or label, in action.properties or in the arguments of the request.
	function requestedSourceName(action, request) {
		var sources = [action || {}, (action || {}).properties || {}, (request || {}).arguments || {}];
		for (var i = 0; i < sources.length; i++) {
			var source = sources[i];
			var keys = i === 0 ? ["name"] : ["segment", "name", "label"];
			for (var k = 0; k < keys.length; k++) {
				var value = source[keys[k]];
				if (value !== undefined && value !== null && String(value).trim() !== "") {
					return String(value).trim();
				}
			}
		}
		return undefined;
	}

	// A step added from the palette of a FlowScript v3 keeps the value it gives: a variable named as its block receives
	// it, which the next step proposes. Its author renames it, or empties Output. A comment begins as an empty one.
	function insertedStep(value, request, blocks) {
		var node = normalizeTree(value), definition = request.definition || parseSource(sourceForFlowRequest(request, blocks));
		if (blockName(node) === "comment" && node.comment === undefined) node.comment = "";
		if (!definition.flow || definition.flow.sourceVersion !== 3 || node.out !== undefined) return node;
		var output = ((blockCatalog(blocks && blocks[blockName(node)]) || {}).outputs || {}).out;
		var name = String(blockName(node)).split(".").pop();
		// a block that declares no output has one of an unknown type, alone
		var declared = Object.keys(output || {}).some(function (key) { return key !== "type" || output.type !== "unknown"; });
		if (!declared || output.hidden === true || output.expert === true || !/^[A-Za-z_$][\w$]*$/.test(name)) return node;
		var text = JSON.stringify([definition.nodes, definition.helpers]), free = name, suffix = 2;
		while (new RegExp("\\blocal\\." + free.replace(/\$/g, "\\$") + "(?![\\w$])").test(text)) free = name + suffix++;
		node.out = "local." + free;
		return node;
	}

	function authoringActionMutationFromTreeRequest(request, blocks, tree) {
		request = request || {};
		var action = request.action || {};
		var resolved = authoringTargetInfo(tree, String(action.targetPath || ""));
		if (resolved) action = Object.assign({}, action, {targetPath: resolved.node.path});
		var actionId = String(action.id || "");
		var paletteRequest = Object.assign({}, request, {
			surface: String(action.surface || request.surface || "virtual"),
			builder: String(action.builder || request.builder || ""),
			focusPath: String(action.targetPath || ""),
			position: String(action.position || "inside"),
			detail: "normal",
			applyFallback: request.applyFallback === true
		});
		delete paletteRequest.action;
		var palette = authoringPaletteFromTreeRequest(paletteRequest, blocks, tree);
		if (!palette || palette.ok !== true) {
			var problem = unknownAuthoringTarget(tree, String(action.targetPath || ""));
			throw Object.assign(new Error(problem.message), problem);
		}
		if (palette.fallback && palette.fallback.applied === true) {
			// Asked with applyFallback, as the palette of this target was: the action goes to the node this palette is of.
			resolved = authoringTargetInfo(tree, String(palette.focus.path));
			action = Object.assign({}, action, {targetPath: resolved.node.path});
			paletteRequest.focusPath = resolved.node.path;
		}
		var candidates = (palette.items || []).filter(function (candidate) {
			return String(candidate && candidate.id || "") === actionId
				&& (!action.targetSlotId || action.targetSlotId === (candidate.targetSlot || {}).id);
		});
		if (!candidates.length) {
			var occupied = resolved && authoringDescriptors(paletteRequest, authoringEngineDefinition(request), blocks).concat(tree.descriptors || []).filter(function(descriptor) {
				return String(descriptor.id || "") === actionId && sourceRecipeOccupied(descriptor, resolved, paletteRequest);
			})[0];
			if (occupied) raise("SOURCE_ALREADY_EXISTS", "The selected route folder already has " + occupied.insert.__frontendCreateSource.fileName + ".", null,
				"Create a route segment with its name first, then use the Page apply returned for that segment; Page does not create a named segment.");
			raise("INVALID_AUTHORING_ACTION", "The virtual authoring action is not valid for the selected target.", null,
				"Read the palette for this target and pass items[].apply.arguments unchanged.");
		}
		if (candidates.length !== 1) raise("AMBIGUOUS_AUTHORING_ACTION_TARGET", "Select a destination slot in the tree.");
		var selected = candidates[0];
		var recipe = selected.insert && selected.insert.__frontendCreateSource;
		if (recipe) {
			var builder = authoringBuilderName(paletteRequest, authoringEngineDefinition(request))
				|| catalogComponentsBuilder(paletteRequest, authoringEngineDefinition(request));
			if (!builder || !/^[a-zA-Z0-9_-]+$/.test(builder)) raise("INVALID_SOURCE_CREATION_TARGET", "Select one source builder.");
			var targetDirectory = String((selected.targetSlot || {}).sourcePath || "");
			if (resolved && resolved.node.kind === "frontendBuilder") targetDirectory = sourceCreationDirectory(resolved.node);
			var namespace = "";
			var cursor = findTreeNode(tree, String(action.targetPath || ""));
			while (cursor) {
				if (!targetDirectory) targetDirectory = String(nodeValue(cursor.node, "sourcePath") || "");
				if (!namespace) namespace = String(nodeValue(cursor.node, "namespace") || "");
				cursor = cursor.parent ? findTreeNode(tree, cursor.parent.path) : null;
			}
			var sourcePlan = env.planSourceCreation(recipe, { builder: builder, targetDirectory: targetDirectory,
				name: requestedSourceName(action, request),
				namespace: namespace, drafts: request.frontendSourceDrafts || {}, sourceRemovals: request.sourceRemovals || [],
				usedIds: authoringDescriptors(paletteRequest, authoringEngineDefinition(request), blocks)
					.map(function (descriptor) { return String(descriptor.id || ""); }) });
			if (!recipe.directoryOnly && requestedSourceName(action, request)) sourcePlan.argumentWarning =
				"Ignored action.name/action.properties: a Page or Layout uses its folder. Create a Route segment with name first, then execute the Page apply returned for that segment.";
			return sourcePlan;
		}
		if (request.target === "flow") {
			if (candidates.length !== 1) raise("AMBIGUOUS_AUTHORING_ACTION_TARGET", "Select a destination slot in the tree.");
			var selectedCandidate = candidates[0];
			if (selectedCandidate.insert === undefined && resolved) {
				// A named entry of the header (an input, a configuration group or setting), created by the descriptor
				// its container declares: it is written at its own path, never over the Flow.
				var entry = focusedVirtualDescriptors(request.definition || parseSource(sourceForFlowRequest(request, blocks)),
					resolved.node, tree).filter(function (descriptor) { return String(descriptor.id || "") === actionId; })[0];
				if (!entry) raise("INVALID_AUTHORING_ACTION", "The virtual authoring action has no mutation capability.");
				var entryPath = parseMutationPath(entry.authoringMutation.__engineMutationPath).join(".");
				return { op: "replace", path: entryPath, value: entry.authoringMutation.value, selectionMutationPath: entryPath };
			}
			return authoringTransferMutationFromTreeRequest(Object.assign({}, request, { transfer: {
				targetPath: action.targetPath, targetSlotId: selectedCandidate.targetSlot.id,
				position: action.position, traits: selectedCandidate.traits, value: insertedStep(selectedCandidate.insert, request, blocks)
			} }), blocks, tree);
		}
		var focusInfo = findTreeNode(tree, String(action.targetPath || ""));
		var engine = authoringEngineDefinition(request);
		var descriptors = authoringDescriptors(request, engine, blocks).concat(tree.descriptors || []);
		if (focusInfo) {
			descriptors = descriptors.concat(focusedVirtualDescriptors(engine, focusInfo.node, tree));
		}
		var mutation = null;
		descriptors.some(function (descriptor) {
			if (String(descriptor && descriptor.id || "") === actionId && descriptor.authoringMutation) {
				mutation = descriptor.authoringMutation;
				return true;
			}
			return false;
		});
		if (!mutation) {
			raise("INVALID_AUTHORING_ACTION", "The virtual authoring action has no mutation capability.");
		}
		return mutation;
	}

	function authoringContractRequest(request, blocks) {
		request = request || {};
		var engine = authoringEngineDefinition(request);
		var descriptors = authoringDescriptors(request, engine, blocks);
		return {
			ok: true,
			target: "authoring.contract",
			surface: String(request.surface || "frontend"),
			builder: authoringBuilderName(request, engine),
			items: descriptors.map(function (descriptor) {
				var insert = descriptor.insert || {};
				return {
					id: String(descriptor.id || ""),
					tag: String(descriptor.tag || insert.tag || ""),
					label: String(descriptor.label || descriptor.name || descriptor.localName || ""),
					category: String(descriptor.category || ""),
					properties: descriptorPropertyContract(descriptor.properties, descriptor),
					slots: descriptor.slots || {},
					// the named snippets of a widget ({cell2: {parameters: [{name: "row"}]}}): child tags of the source too, with
					// the values they receive (EntityTable declares only these: its contract showed no slot, L27F of 13/11)
					snippets: descriptorSnippets(descriptor),
					// the handlers of the events the block raises (OnClick, OnSelectionChange...)
					events: descriptorEventHandlers(descriptor),
					eventDescriptions: descriptorEventDescriptions(descriptor)
				};
			})
		};
	}

	// The named snippets of a widget, each with its description and the values it receives: a parameter whose schema
	// declares fields (the context of the Toolbar of EntityTable, of the Related1 slot of EntityView) gives each field with
	// its description, else its type.
	function descriptorSnippets(descriptor) {
		var snippets = descriptor && descriptor.snippets, out = {};
		if (!snippets || typeof snippets !== "object" || Array.isArray(snippets)) return out;
		Object.keys(snippets).forEach(function (name) {
			var snippet = snippets[name] || {}, parameters = snippet.parameters;
			out[name] = { parameters: Array.isArray(parameters) ? parameters.map(function (p) {
				var parameter = { name: String(p && p.name || p) }, schema = p && p.schema;
				if (schema && schema.description) parameter.description = String(schema.description);
				if (schema && schema.properties && typeof schema.properties === "object") {
					parameter.fields = {};
					Object.keys(schema.properties).forEach(function (field) {
						var definition = schema.properties[field] || {};
						parameter.fields[field] = String(definition.description || [].concat(definition.type || "unknown").join("|"));
					});
				}
				return parameter;
			}) : [] };
			if (snippet.description) out[name].description = String(snippet.description);
		});
		return out;
	}

	function descriptorEventHandlers(descriptor) {
		var events = descriptor && descriptor.events;
		if (!events || typeof events !== "object" || Array.isArray(events)) return [];
		return Object.keys(events).map(function (name) { return "On" + name.charAt(0).toUpperCase() + name.substring(1); });
	}

	// The description of each event that has one, by handler (OnLoaded: what @event.value holds).
	function descriptorEventDescriptions(descriptor) {
		var events = descriptor && descriptor.events, out = {};
		if (!events || typeof events !== "object" || Array.isArray(events)) return out;
		Object.keys(events).forEach(function (name) {
			var event = events[name];
			if (event && typeof event === "object" && event.description) out["On" + name.charAt(0).toUpperCase() + name.substring(1)] = String(event.description);
		});
		return out;
	}

	// Where another step goes next to this one, the default place first: nothing runs after a return.
	function stepPositions(node) {
		return blockName(node) === "return" ? ["before"] : ["after", "before"];
	}

	// The place a host asks next to a step or inside an object: "auto" is the default one, which a step moved after a
	// return takes as well.
	function transferPosition(transfer, target) {
		var position = String(transfer.position || "inside"), positions = frontendArray(target && nodeValue(target.node, "positions"));
		if (position === "auto") return positions[0] || "inside";
		return transfer.move === true && position === "after" && positions.length && positions.indexOf(position) < 0 ? positions[0] : position;
	}

	// A move is read once the step has left its place: what follows it in its list has shifted. Without an index, the
	// step goes at the end of the list, before a return.
	function stepMoveMutation(engine, from, path, index, returned) {
		var source = indexedMutationPath(from), step = source && valueAt(engine, parseMutationPath(from));
		if (!step) raise("INVALID_AUTHORING_TRANSFER", "The step to move is no longer there. Refresh the tree.");
		if (path.indexOf(from + ".") === 0) raise("INVALID_AUTHORING_TRANSFER_TARGET", "A step does not move into itself.");
		if (index === undefined) {
			var parts = parseMutationPath(path), list = valueAt(engine, parts) || [];
			index = appendIndex(parts, list.filter(function (item) { return item !== step; }), step, returned);
		} else if (path === source.path && source.index < index) {
			index--;
		}
		if (path === source.path && index === source.index) raise("STEP_ALREADY_THERE", "The object is already at this place.");
		if (path.indexOf(source.path + "[") === 0) {
			var end = path.indexOf("]", source.path.length), at = Number(path.substring(source.path.length + 1, end));
			if (at > source.index) path = source.path + "[" + (at - 1) + path.substring(end);
		}
		return { op: "move", from: from, path: path, index: index, selectionMutationPath: path + "[" + index + "]" };
	}

	// One place up or down in its list, as the menu of a tree asks: null at an end, a return staying the last one.
	function stepSiblingMutation(request, blocks, from, up) {
		var engine = parseSource(sourceForFlowRequest(request, blocks)), at = indexedMutationPath(from);
		var list = at && valueAt(engine, parseMutationPath(at.path));
		if (!Array.isArray(list)) raise("INVALID_AUTHORING_TRANSFER", "This object cannot move.");
		var step = list[at.index], to = at.index + (up ? -1 : 1);
		var end = up && blockName(step) !== "return" ? list.length : up ? 0
			: appendIndex(parseMutationPath(at.path), list, step, returnStatementIndex(request, blocks));
		if (to < 0 || to >= end) return null;
		return { op: "move", from: from, path: at.path, index: to, selectionMutationPath: at.path + "[" + to + "]" };
	}

	// The step a clipboard names, in the source it was copied from: the tree gives its branches apart.
	function copiedStep(transfer, blocks) {
		var step = valueAt(parseSource(sourceForFlowRequest({ flowSource: transfer.flowSource }, blocks)),
			parseMutationPath(String(transfer.sourcePath)));
		return step && JSON.parse(JSON.stringify(step, function (key, value) {
			return String(key).indexOf("__flow") === 0 && key !== "__flowImplicitId" ? undefined : value;
		}));
	}

	function authoringTransferMutationFromTreeRequest(request, blocks, tree) {
		var engine = request.target === "flow" ? (request.definition || parseSource(sourceForFlowRequest(request, blocks)))
			: authoringEngineDefinition(request);
		var transfer = request.transfer || {};
		var sourceNode = findTreeNode(tree, String(transfer.sourcePath || ""));
		var traits = frontendArray(transfer.traits || sourceNode && nodeValue(sourceNode.node, "traits"));
		if (!traits.length) {
			raise("INVALID_AUTHORING_TRANSFER", "Copied object has no traits. Copy it again from an up-to-date tree.");
		}
		var targetNode = findTreeNode(tree, String(transfer.targetPath || ""));
		if (!transfer.targetPath) {
			var roots = (tree.children || []).filter(function (node) {
				var summary = authoringNodeSummary(node, tree);
				return authoringPaletteTargets(summary, "inside").some(function (slot) {
					return descriptorSlotMatch({ traits: traits }, summary, slot);
				});
			});
			if (roots.length !== 1) raise("AMBIGUOUS_AUTHORING_TRANSFER_TARGET", "Select a destination slot in the tree.");
			targetNode = findTreeNode(tree, roots[0].path);
		}
		var targetSlot = null, position = transferPosition(transfer, targetNode);
		while (targetNode) {
			var summary = targetNode && authoringNodeSummary(targetNode.node, tree);
			var slots = summary ? authoringPaletteTargets(summary, position).filter(function (slot) {
				return descriptorSlotMatch({ traits: traits, targetSlotId: transfer.targetSlotId }, summary, slot)
					&& !descriptorMutationTargetIssue({}, summary, position, slot);
			}) : [];
			// a step dropped on an if goes in its first branch
			if (slots.length > 1 && transfer.move !== true) {
				raise("AMBIGUOUS_AUTHORING_TRANSFER_TARGET", "Several slots accept this object. Select the destination slot.");
			}
			if (slots.length) {
				targetSlot = slots[0];
				break;
			}
			if (transfer.targetSlotId) break;
			// next to the target or inside one of its parents, never next to a parent
			position = "inside";
			targetNode = targetNode.parent ? findTreeNode(tree, targetNode.parent.path) : null;
		}
		if (!targetSlot) {
			raise("INVALID_AUTHORING_TRANSFER_TARGET", "Neither this object nor its parents accept the copied object's traits.");
		}
		// the return of a FlowScript is one statement with its fields: before it is the end of the steps
		var ending = valueAt(engine, parseMutationPath(targetSlot.sourceMutationPath));
		if (targetSlot.index !== undefined && Array.isArray(ending) && targetSlot.index === ending.length - 1
				&& blockName(ending[targetSlot.index]) === "return") delete targetSlot.index;
		if (transfer.move === true) {
			return stepMoveMutation(engine, String(transfer.sourcePath), targetSlot.sourceMutationPath, targetSlot.index,
				returnStatementIndex(request, blocks));
		}
		var targetParts = parseMutationPath(targetSlot.sourceMutationPath);
		var targetValue = valueAt(engine, targetParts);
		if (targetValue == null && targetSlot.collection === "array") targetValue = [];
		if (Array.isArray(targetValue)) {
			var copied = transfer.flowSource && copiedStep(transfer, blocks) || normalizeTree(transfer.value);
			if (request.target === "flow") {
				var allocated = {}, v3 = !!engine.flow && engine.flow.sourceVersion === 3;
				// An implicit name stays one: written as a label, the v3 reader would read it back implicit. A palette
				// value says it is one; a copied value is the definition the tree shows, without this mark, and the
				// node it was copied from says it.
				function renewIds(node, origin) {
					if (node.id) {
						var base = String(node.id), id = base, suffix = 2;
						while (allocated[id] || collectNodeLocations(engine, blocks, id).length) id = base + suffix++;
						if (v3 && (node.__flowImplicitId === base || origin && origin.id === base && origin.__flowImplicitId === base)) node.__flowImplicitId = id;
						node.id = id;
						allocated[id] = true;
					}
					childSlotNamesForMutation(blocks, node).forEach(function (slot) {
						if (Array.isArray(node[slot])) node[slot].forEach(function (child, at) {
							renewIds(child, origin && Array.isArray(origin[slot]) ? origin[slot][at] : null);
						});
					});
				}
				renewIds(copied, transfer.sourcePath && !transfer.flowSource
					? valueAt(engine, parseMutationPath(String(transfer.sourcePath))) : null);
			}
			var index = targetSlot.index !== undefined ? targetSlot.index
				: request.target === "flow" ? appendIndex(targetParts, targetValue, copied, returnStatementIndex(request, blocks))
				: targetValue.length;
			return { op: "insert", path: pointerPath(targetParts),
				__engineMutationPath: request.target === "flow" ? undefined : pointerPath(targetParts),
				index: index, value: copied,
				selectionMutationPath: targetSlot.sourceMutationPath + "[" + index + "]" };
		}
		if (targetValue != null && (typeof targetValue !== "object" || Array.isArray(targetValue))) {
			raise("INVALID_AUTHORING_TRANSFER_TARGET", "Named insertion requires an object collection.");
		}
		var sourceParts = parseMutationPath(String(transfer.sourcePath || ""));
		var name = nextVirtualChildName(targetValue, String(transfer.name || sourceParts[sourceParts.length - 1] || "item"));
		// a named entry of a Flow is written in the Flow, at its path; without a path the mutation replaced the Flow
		if (request.target === "flow") {
			// named as a renamed entry is: a dot would write the entry one level below
			if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name) || name === "__proto__" || name === "constructor" || name === "prototype") {
				raise("INVALID_MUTATION_NAME", "Use a name beginning with a letter or underscore, followed by letters, digits or underscores.");
			}
			var namedPath = targetParts.concat([name]).join(".");
			return { op: "replace", path: namedPath, value: normalizeTree(transfer.value), selectionMutationPath: namedPath };
		}
		return { op: "replace", __engineMutationPath: pointerPath(targetParts.concat([name])),
			value: normalizeTree(transfer.value) };
	}

	function authoringMutateRequest(request, blocks) {
		request = request || {};
		if (request.action) {
			request = Object.assign({}, request, {
				surface: request.action.surface || request.surface,
				builder: request.action.builder || request.builder
			});
			// The action target decides the tree to describe (a Catalog target needs the Catalog).
			var treeRequest = authoringPaletteTreeRequest(Object.assign({}, request, {
				focusPath: String(request.action.targetPath || request.focusPath || "")
			}));
			var tree = authoringTreeBaseRequest(treeRequest, blocks);
			if (request.target === "flow") {
				return applyMutationRequest(Object.assign({}, request, { mutation:
					authoringActionMutationFromTreeRequest(request, blocks, tree) }), blocks);
			}
			var actionResult = authoringActionMutationFromTreeRequest(request, blocks, tree);
			if (actionResult.sourceChanges) {
				var selectionRequest = Object.assign({}, treeRequest, {frontendSourceDrafts: Object.assign({}, request.frontendSourceDrafts || {}, actionResult.sourceChanges)});
				var selectionTree = authoringTreeBaseRequest(selectionRequest, blocks);
				var created = authoringTargetInfo(selectionTree, actionResult.selectionSourcePath);
				if (created) {
					actionResult.path = created.node.path;
					actionResult.selectionPath = created.node.path;
					actionResult.parentPath = created.node.path;
				}
				return actionResult;
			}
			return applyEngineMutationRequest(request, blocks, [actionResult]);
		}
		if (request.transfer) {
			if (request.target === "flow") {
				var flowTree = describeTreeRequest(request, blocks);
				return applyMutationRequest(Object.assign({}, request, { mutation:
					authoringTransferMutationFromTreeRequest(request, blocks, flowTree) }), blocks);
			}
			var engine = authoringEngineDefinition(request);
			var transferTree = describeTreeRequest({ target: "engine", definition: engine, includeFlowCatalog: false,
				projectionPaths: [String(request.transfer.targetPath || "")] }, blocks);
			return applyEngineMutationRequest(request, blocks,
				[authoringTransferMutationFromTreeRequest(request, blocks, transferTree)]);
		}
		var mutations = request.mutations || (request.mutation ? [request.mutation] : []);
		var engineMutations = mutations.filter(function (mutation) {
			return !!engineMutationSpec(mutation);
		});
		if (engineMutations.length > 0) {
			if (engineMutations.length !== mutations.length) {
				raise("MIXED_AUTHORING_MUTATIONS", "Engine config mutations cannot be batched with source mutations.");
			}
			return applyEngineMutationRequest(request, blocks, engineMutations);
		}
		return applyMutationRequest(request, blocks);
	}

	function intOption(value, fallback, min, max) {
		var number = Number(value);
		if (isNaN(number)) {
			number = fallback;
		}
		number = Math.floor(number);
		if (min !== undefined && number < min) {
			number = min;
		}
		if (max !== undefined && number > max) {
			number = max;
		}
		return number;
	}

	function searchKinds(request) {
		var kinds = request.kinds;
		if (!kinds) {
			return { sample: true, flow: true, node: true, block: true, type: true, schema: true };
		}
		if (typeof kinds === "string") {
			kinds = String(kinds).split(",");
		}
		var out = {};
		(kinds || []).forEach(function (kind) {
			out[String(kind).trim()] = true;
		});
		return out;
	}

	function isSampleFlowName(flowName) {
		return String(flowName || "").indexOf("sample_") === 0;
	}

	function collectFlowBlockUses(definition, blocks) {
		var uses = [];
		function add(name) {
			name = String(name || "");
			if (name && uses.indexOf(name) === -1) {
				uses.push(name);
			}
		}
		function walk(nodes) {
			(nodes || []).forEach(function (node) {
				var name = blockName(node);
				add(name);
				activeSlots(node, blockCatalog(blocks && blocks[name])).forEach(function (slot) {
					walk(slot.nodes || []);
				});
			});
		}
		walk(definition && definition.nodes || []);
		uses.sort();
		return uses;
	}

	function searchNeedle(request) {
		return String(request.query || request.q || "").trim().toLowerCase();
	}

	function searchTokens(needle) {
		var tokens = [];
		String(needle || "").toLowerCase().split(/[^a-z0-9_]+/).forEach(function (part) {
			if (part) {
				tokens.push(part);
			}
		});
		return tokens;
	}

	function searchMatches(text, needle) {
		if (!needle) {
			return true;
		}
		var haystack = String(text || "").toLowerCase();
		if (haystack.indexOf(needle) !== -1) {
			return true;
		}
		var tokens = searchTokens(needle);
		if (!tokens.length) {
			return true;
		}
		return tokens.every(function (token) {
			return haystack.indexOf(token) !== -1;
		});
	}

	function searchSnippet(text, needle) {
		text = String(text || "").replace(/\s+/g, " ").trim();
		if (!text) {
			return "";
		}
		var max = 180;
		var lower = text.toLowerCase();
		var index = needle ? lower.indexOf(needle) : -1;
		var matchLength = String(needle || "").length;
		if (index < 0 && needle) {
			searchTokens(needle).some(function (token) {
				index = lower.indexOf(token);
				if (index >= 0) {
					matchLength = token.length;
					return true;
				}
				return false;
			});
		}
		if (index < 0) {
			return summaryText(text, max);
		}
		var start = Math.max(0, index - 60);
		var end = Math.min(text.length, index + matchLength + 80);
		return (start > 0 ? "..." : "") + text.substring(start, end) + (end < text.length ? "..." : "");
	}

	function pointerEscape(part) {
		return String(part).replace(/~/g, "~0").replace(/\//g, "~1");
	}

	function pointerPath(parts) {
		return "/" + (parts || []).map(pointerEscape).join("/");
	}

	function flowQNameForSearch(request, flowName) {
		var project = currentProjectName(request);
		return project ? project + "." + flowName : String(flowName || "");
	}

	function searchTokenScore(text, needle) {
		if (!needle) {
			return 1;
		}
		var haystack = String(text || "").toLowerCase();
		if (haystack.indexOf(needle) !== -1) {
			return 100;
		}
		var tokens = searchTokens(needle);
		var score = 0;
		tokens.forEach(function (token) {
			if (haystack.indexOf(token) !== -1) {
				score += 10;
			}
		});
		return score;
	}

		function shallowNodeDefinition(node) {
			var shallow = {};
			Object.keys(node || {}).forEach(function (key) {
				if (key.indexOf("__") !== 0 && ["nodes", "do", "then", "else", "catch", "finally"].indexOf(key) === -1) {
					shallow[key] = node[key];
				}
		});
		return shallow;
	}

	function searchNodeContext(nodes, index, node, parentSummary, blocks, contextCount) {
		if (contextCount <= 0) {
			return undefined;
		}
		var context = {
			parent: parentSummary || "",
			previous: [],
			children: [],
			next: []
		};
		for (var previous = Math.max(0, index - contextCount); previous < index; previous++) {
			context.previous.push(searchNodeSummary(nodes[previous], blocks));
		}
		var slots = activeSlots(node, blockCatalog(blocks[blockName(node)]));
		slots.forEach(function (slot) {
			(slot.nodes || []).slice(0, contextCount).forEach(function (child) {
				context.children.push(searchNodeSummary(child, blocks));
			});
		});
		for (var next = index + 1; next < Math.min(nodes.length, index + 1 + contextCount); next++) {
			context.next.push(searchNodeSummary(nodes[next], blocks));
		}
		return context;
	}

	function searchNodeSummary(node, blocks) {
		node = node || {};
		var name = blockName(node);
		var block = blocks && blocks[name];
		var catalog = blockCatalog(block);
		return nodeSummary(block, catalog, node, nodePath(node), name || "unknown");
	}

	function searchFlowNodes(request, blocks, flowName, definition, matches) {
		var needle = searchNeedle(request);
		var contextCount = intOption(request.context || request.around, 0, 0, 5);
		var includeDefinition = request.includeDefinition === true;
		var flowQName = flowQNameForSearch(request, flowName);

		function walk(nodes, parts, parentSummary) {
			nodes = nodes || [];
			for (var i = 0; i < nodes.length; i++) {
				var node = nodes[i] || {};
				var name = blockName(node);
				var block = blocks && blocks[name];
				var catalog = blockCatalog(block);
				var id = nodePath(node);
				var path = pointerPath(parts.concat([String(i)]));
				var summary = nodeSummary(block, catalog, node, id, name || "unknown");
				var shallow = shallowNodeDefinition(node);
				var text = [flowName, flowQName, id, name, summary, JSON.stringify(normalizeTree(shallow))].join(" ");
				if (searchMatches(text, needle)) {
					var match = {
						kind: "node",
						project: currentProjectName(request),
						flow: flowName,
						flowQName: flowQName,
						nodeId: id,
						path: path,
						block: name,
						summary: summary,
						snippet: searchSnippet(text, needle),
						next: "flow-context name=" + flowName + " node=" + id
					};
					var context = searchNodeContext(nodes, i, node, parentSummary, blocks, contextCount);
					if (context) {
						match.context = context;
					}
					if (includeDefinition) {
						match.definition = normalizeTree(node);
					}
					matches.push(match);
				}
				activeSlots(node, catalog).forEach(function (slot) {
					walk(slot.nodes || [], parts.concat([String(i), slot.name]), summary);
				});
			}
		}

		walk(definition.nodes || [], ["nodes"], "");
	}

	function searchCatalogEntries(request, blocks, matches) {
		var needle = searchNeedle(request);
		var kinds = searchKinds(request);
		var catalog = catalogDefinition(blocks);
		if (kinds.block) {
			(catalog.blocks || []).forEach(function (block) {
				var text = JSON.stringify(block);
				if (!searchMatches(text, needle)) {
					return;
				}
				matches.push({
					kind: "block",
					name: block.blockId || block.name,
					label: block.name,
					provider: block.provider,
					origin: block.origin,
					namespace: block.namespace,
					summary: "[" + (block.namespace ? block.namespace + "." : "") + block.name + "] " + summaryText(block.description || ""),
					snippet: searchSnippet(text, needle),
					next: "flow-block-get name=" + (block.blockId || block.name)
				});
			});
		}
		if (kinds.type) {
			(catalog.types || []).forEach(function (type) {
				var text = JSON.stringify(type);
				if (!searchMatches(text, needle)) {
					return;
				}
				matches.push({
					kind: "type",
					name: type.name,
					origin: type.origin,
					summary: "[" + type.name + "] " + summaryText(type.description || ""),
					snippet: searchSnippet(text, needle),
					next: "flow-type-get name=" + type.name
				});
			});
		}
	}

	function searchSchemaFiles(request, matches) {
		var kinds = searchKinds(request);
		if (!kinds.schema) {
			return;
		}
		var dir = projectSchemasDir();
		if (!dir || !dir.isDirectory()) {
			return;
		}
		var needle = searchNeedle(request);
		function walk(file) {
			var files = file.listFiles();
			if (!files) {
				return;
			}
			Arrays.asList(files).toArray().forEach(function (child) {
				if (child.isDirectory()) {
					walk(child);
					return;
				}
				if (!String(child.getName()).endsWith(".schema.json")) {
					return;
				}
				var text = String(FileUtils.readFileToString(child, "UTF-8"));
				if (!searchMatches(text, needle)) {
					return;
				}
				matches.push({
					kind: "schema",
					file: String(child.getAbsolutePath()),
					summary: "[schema] " + String(child.getName()),
					snippet: searchSnippet(text, needle)
				});
			});
		}
		walk(dir);
	}

	function searchFlowRequest(request, blocks) {
		request = request || {};
		var budgetFlows = request.name ? [{ name: String(request.name), source: sourceForFlowRequest(request) }] :
			visibleSearchFlows(request);
		var budgetSignature = {
			service: "flow.search",
			project: currentProjectName(request),
			revision: env.sha256Hex(JSON.stringify({
				flows: budgetFlows.map(function (flow) { return [flow.project || "", flow.name, flow.source]; }),
				blocks: Object.keys(blocks || {}).sort()
			})),
			query: String(request.query || request.q || ""),
			kinds: request.kinds || null,
			context: request.context || request.around || 0,
			includeDefinition: request.includeDefinition === true,
			includeLibrarySamples: request.includeLibrarySamples === true
		};
		var budget = env.responseBudget(request, { key: env.sha256Hex(JSON.stringify(budgetSignature)) });
		if (budget.enabled || String(request.cursor || "").indexOf("rb1.") === 0) {
			return budgetedSearchFlowRequest(request, blocks, budget, budgetFlows);
		}
		var needle = searchNeedle(request);
		var kinds = searchKinds(request);
		var matches = [];
		var includeSampleMatches = kinds.sample || request.includeLibrarySamples === true;
		var flows = request.name ? [{ name: String(request.name), source: sourceForFlowRequest(request) }] :
			visibleSearchFlows(request);
		flows.forEach(function (flow) {
			var flowProject = flow.project || currentProjectName(request);
			var flowQName = flowQNameForSearch(request, flow.name);
			if (flowProject && flowProject !== currentProjectName(request)) {
				flowQName = flowQNameForSearch(Object.assign({}, request, { project: flowProject }), flow.name);
			}
			var definition = expandFlowDefinition(blocks, parseSource(flow.source));
			var sample = isSampleFlowName(flow.name);
			var uses = sample ? collectFlowBlockUses(definition, blocks) : [];
			var flowText = [flow.name, flowQName, flow.source, uses.join(" "), sample ? "sample example tutorial usage pattern" : ""].join(" ");
			if (sample && includeSampleMatches) {
				var sampleScore = searchTokenScore(flowText, needle);
				if (sampleScore <= 0) {
					return;
				}
				matches.push({
					kind: "sample",
					score: 90 + sampleScore,
					project: flowProject || currentProjectName(request),
					flow: flow.name,
					flowQName: flowQName,
					file: flow.file || "",
					uses: uses,
					summary: "[sample] " + flowQName + (uses.length ? " uses " + uses.join(", ") : ""),
					snippet: searchSnippet(flow.source, needle),
					next: "code-get qname=" + (flowProject || currentProjectName(request)) + "." + flow.name +
						", flow-test project=" + (flowProject || currentProjectName(request)) + " name=" + flow.name +
						", then copy the pattern into a new Flow"
				});
			}
			if (kinds.flow && !sample && searchMatches(flowText, needle)) {
				matches.push({
					kind: "flow",
					score: 50,
					project: flowProject || currentProjectName(request),
					flow: flow.name,
					flowQName: flowQName,
					file: flow.file || "",
					summary: "[flow] " + flowQName,
					snippet: searchSnippet(flow.source, needle),
					next: "code-get qname=" + (flowProject || currentProjectName(request)) + "." + flow.name
				});
			}
			if (kinds.node) {
				searchFlowNodes(request, blocks, flow.name, definition, matches);
			}
		});
		searchCatalogEntries(request, blocks, matches);
		searchSchemaFiles(request, matches);
		matches.sort(function (a, b) {
			var scoreDiff = Number(b.score || 0) - Number(a.score || 0);
			if (scoreDiff !== 0) {
				return scoreDiff;
			}
			return String(a.summary || a.name || "").localeCompare(String(b.summary || b.name || ""));
		});

		var offset = intOption(request.cursor, 0, 0);
		var limit = intOption(request.limit, 50, 1, 500);
		var page = matches.slice(offset, offset + limit);
		var out = {
			ok: true,
			query: String(request.query || request.q || ""),
			scope: String(request.scope || "project"),
			project: currentProjectName(request),
			count: page.length,
			total: matches.length,
			matches: page,
			nextCursor: offset + limit < matches.length ? String(offset + limit) : null
		};
		if (request.doc !== false) {
			out.doc = "Search Flows, nodes, catalog entries and learned schemas. Use code-get on a matching Flow for its source, then code-patch with its revision.";
		}
		if (request.hints !== false) {
			out.hints = [
				"If you understood, call with hints=false.",
				"Use kinds=['node'] to search executable Flow nodes only.",
				"Use context=1 or 2 to get nearby parent/previous/children/next summaries.",
				"Pass doc=false on repeated calls when the short tool contract is already known."
			];
		}
		return out;
	}

	function budgetedSearchFlowRequest(request, blocks, budget, flows) {
		var needle = searchNeedle(request);
		var kinds = searchKinds(request);
		var includeSampleMatches = kinds.sample || request.includeLibrarySamples === true;
		flows = flows || [];
		var definitions = {};
		var phases = [];
		if (includeSampleMatches) phases.push("sample");
		if (kinds.flow) phases.push("flow");
		if (kinds.node) phases.push("node");
		if (kinds.block) phases.push("block");
		if (kinds.type) phases.push("type");
		if (kinds.schema) phases.push("schema");
		var catalogMatches = {};
		var schemaMatches = null;

		function definitionFor(flow, index) {
			if (!definitions[index]) {
				definitions[index] = expandFlowDefinition(blocks, parseSource(flow.source));
			}
			return definitions[index];
		}

		function flowMatch(phase, flow, index) {
			var found = [];
			var sample = isSampleFlowName(flow.name);
			if (phase === "node") {
				searchFlowNodes(request, blocks, flow.name, definitionFor(flow, index), found);
				return found;
			}
			var flowProject = flow.project || currentProjectName(request);
			var flowQName = flowQNameForSearch(request, flow.name);
			if (flowProject && flowProject !== currentProjectName(request)) {
				flowQName = flowQNameForSearch(Object.assign({}, request, { project: flowProject }), flow.name);
			}
			var uses = sample ? collectFlowBlockUses(definitionFor(flow, index), blocks) : [];
			var flowText = [flow.name, flowQName, flow.source, uses.join(" "), sample ? "sample example tutorial usage pattern" : ""].join(" ");
			if (phase === "sample" && sample) {
				var score = searchTokenScore(flowText, needle);
				if (score > 0) {
					found.push({
						kind: "sample", score: 90 + score, project: flowProject || currentProjectName(request),
						flow: flow.name, flowQName: flowQName, file: flow.file || "", uses: uses,
						summary: "[sample] " + flowQName + (uses.length ? " uses " + uses.join(", ") : ""),
						snippet: searchSnippet(flow.source, needle),
						next: "code-get qname=" + (flowProject || currentProjectName(request)) + "." + flow.name +
							", flow-test project=" + (flowProject || currentProjectName(request)) + " name=" + flow.name +
							", then copy the pattern into a new Flow"
					});
				}
			} else if (phase === "flow" && !sample && searchMatches(flowText, needle)) {
				found.push({
					kind: "flow", score: 50, project: flowProject || currentProjectName(request), flow: flow.name,
					flowQName: flowQName, file: flow.file || "", summary: "[flow] " + flowQName,
					snippet: searchSnippet(flow.source, needle), next: "code-get qname=" + (flowProject || currentProjectName(request)) + "." + flow.name
				});
			}
			return found;
		}

		function matchesFor(phase, unit) {
			if (phase === "sample" || phase === "flow" || phase === "node") {
				return flowMatch(phase, flows[unit], unit);
			}
			if (phase === "block" || phase === "type") {
				if (!catalogMatches[phase]) {
					catalogMatches[phase] = [];
					searchCatalogEntries(Object.assign({}, request, { kinds: [phase] }), blocks, catalogMatches[phase]);
				}
				return catalogMatches[phase];
			}
			if (!schemaMatches) {
				schemaMatches = [];
				searchSchemaFiles(Object.assign({}, request, { kinds: ["schema"] }), schemaMatches);
			}
			return schemaMatches;
		}

		function unitCount(phase) {
			return phase === "sample" || phase === "flow" || phase === "node" ? flows.length : 1;
		}

		var state = budget.cursor({ phase: 0, unit: 0, item: 0 });
		var phaseIndex = intOption(state.phase, 0, 0);
		var unitIndex = intOption(state.unit, 0, 0);
		var itemIndex = intOption(state.item, 0, 0);
		var limit = intOption(request.limit, 50, 1, 500);
		var page = [];
		var workCount = 0;
		for (; phaseIndex < phases.length; phaseIndex++, unitIndex = 0, itemIndex = 0) {
			var phase = phases[phaseIndex];
			for (; unitIndex < unitCount(phase); unitIndex++, itemIndex = 0) {
				var resumeState = { phase: phaseIndex, unit: unitIndex, item: itemIndex };
				if (!budget.shouldContinue(page.length, resumeState, workCount)) {
					return finishBudgetedSearch(request, budget, page, true, resumeState);
				}
				var unitMatches = matchesFor(phase, unitIndex);
				unitMatches.sort(function (a, b) {
					var scoreDiff = Number(b.score || 0) - Number(a.score || 0);
					return scoreDiff || String(a.summary || a.name || "").localeCompare(String(b.summary || b.name || ""));
				});
				workCount += 1;
				for (; itemIndex < unitMatches.length; itemIndex++) {
					resumeState = { phase: phaseIndex, unit: unitIndex, item: itemIndex };
					if (!budget.shouldContinue(page.length, resumeState, workCount) ||
							!budget.tryAdd(page, unitMatches[itemIndex], resumeState)) {
						return finishBudgetedSearch(request, budget, page, true, resumeState);
					}
					if (page.length >= limit) {
						return finishBudgetedSearch(request, budget, page, true,
							{ phase: phaseIndex, unit: unitIndex, item: itemIndex + 1 });
					}
				}
			}
		}
		return finishBudgetedSearch(request, budget, page, false, null);
	}

	function finishBudgetedSearch(request, budget, page, hasMore, nextState) {
		var out = budget.finish({
			ok: true,
			query: String(request.query || request.q || ""),
			scope: String(request.scope || "project"),
			project: currentProjectName(request),
			count: page.length,
			total: null,
			matches: page,
			nextCursor: null
		}, hasMore, nextState);
		if (request.doc !== false) {
			out.doc = "Search Flows, nodes, catalog entries and learned schemas. Continue partial results with nextCursor.";
		}
		if (request.hints !== false) {
			out.hints = ["Use focused kinds and query terms. Continue with nextCursor only when the first results are insufficient."];
		}
		return out;
	}

	function toYamlSource(value) {
		var json = JSON.stringify(normalizeTree(value || {}));
		var root = jsonMapper.readTree(json);
		return String(yamlMapper.writeValueAsString(root)).replace(/^---\s*\r?\n/, "");
	}

	function parseMutationPath(path) {
		if (Object.prototype.toString.call(path) === "[object Array]") {
			return path.map(function (part) { return String(part); });
		}
		var text = String(path === undefined || path === null ? "" : path);
		if (text === "") {
			return [];
		}
		if (text.charAt(0) === "/") {
			if (text === "/") {
				return [""];
			}
			return text.substring(1).split("/").map(function (part) {
				return part.replace(/~1/g, "/").replace(/~0/g, "~");
			});
		}
		var parts = [];
		text.replace(/([^\.\[\]]+)|\[(\d+)\]/g, function (_, name, index) {
			parts.push(name !== undefined ? name : String(index));
			return "";
		});
		return parts;
	}

	function asArrayIndex(container, key, allowEnd) {
		if (allowEnd && key === "-") {
			return container.length;
		}
		var index = Number(key);
		if (String(index) !== String(key) || index < 0 || Math.floor(index) !== index) {
			raise("INVALID_MUTATION_PATH", "Expected array index, got: " + key);
		}
		return index;
	}

	function containerAt(root, parts, create) {
		var current = root;
		for (var i = 0; i < parts.length - 1; i++) {
			var key = parts[i];
			if (Object.prototype.toString.call(current) === "[object Array]") {
				current = current[asArrayIndex(current, key, false)];
			} else {
				if ((current[key] === undefined || current[key] === null) && create) {
					var next = parts[i + 1];
					current[key] = String(Number(next)) === String(next) ? [] : {};
				}
				current = current[key];
			}
			if (current === undefined || current === null) {
				raise("INVALID_MUTATION_PATH", "Mutation path does not exist: " + parts.join("/"));
			}
		}
		return current;
	}

	function valueAt(root, parts) {
		var current = root;
		for (var i = 0; i < parts.length; i++) {
			if (current === undefined || current === null) {
				return undefined;
			}
			if (Object.prototype.toString.call(current) === "[object Array]") {
				current = current[asArrayIndex(current, parts[i], false)];
			} else {
				current = current[parts[i]];
			}
		}
		return current;
	}

	function arrayAt(root, parts, create) {
		var array = valueAt(root, parts);
		if (array === undefined && create && parts.length > 0) {
			var parent = containerAt(root, parts, true);
			var key = parts[parts.length - 1];
			parent[key] = [];
			array = parent[key];
		}
		return array;
	}

	function cloneMutationValue(value) {
		return normalizeTree(value);
	}

	// A node read from a source carries its business properties under props, and an expression as its text. Both
	// writers accept a node handed flat (the palette value, older clients) and write the same call, but the v3 one
	// refuses a text that reads back another definition (flowscript-v3-renderer.js, renderGuarded): a node entering a
	// list of nodes of a v3 definition takes the read shape, with its child nodes. A v2 definition keeps the value as
	// given, and so does what is not a node whatever its keys: a header (flow.config.rows), a value under props.
	function insertedValue(root, parts, value, blocks) {
		value = cloneMutationValue(value);
		if (root.flow && root.flow.sourceVersion === 3 && nodeListParts(parts)) {
			toReadShape(value, blocksWithFlowHelpers ? blocksWithFlowHelpers(blocks, root) : blocks);
		}
		return value;
	}

	// The nodes of the Flow, of a helper or of a slot of a node.
	function nodeListParts(parts) {
		return (parts[0] === "nodes" || parts[0] === "helpers") && parts.indexOf("props") < 0;
	}

	// A node appended to a list that ends with a return takes its place before it, where it runs. A return is
	// appended after it, and an index says the place. The statement return { … } of a FlowScript v3 text is several
	// nodes (returnStatementIndex): the node goes before the statement, which stays as its author wrote it.
	function appendIndex(parts, array, value, returned) {
		if (!nodeListParts(parts) || !value || value.block === undefined || blockName(value) === "return") return array.length;
		var end = array.length;
		while (returned && end && blockName(array[end - 1]) === "comment") end--;
		if (!end || blockName(array[end - 1]) !== "return") return array.length;
		return returned ? returned(parts, array, value, end) : end - 1;
	}

	// The FlowScript text a request on a Flow holds, when its definition is read from it.
	function requestFlowScript(request) {
		return typeof request.flowSource === "string" && (request.definition === undefined || request.definition === null)
			&& env.isFlowScriptSource(request.flowSource) ? request.flowSource : "";
	}

	// A FlowScript v3 return and its fields share one statement. Insert before that statement, leaving footer comments
	// after it. A result field goes immediately before the return so it can become another field of the object.
	function returnStatementIndex(request, blocks) {
		var places;
		function path(node) { return String((node.props || node).path || ""); }
		return function (parts, array, value, end) {
			if (places === undefined) {
				var text = env.flowScriptPlaces ? requestFlowScript(request) : "";
				places = text ? env.flowScriptPlaces(blocks, text) : null;
			}
			var read = places ? valueAt(places, parts) : null, size = 1;
			if (!Array.isArray(read)) return end === array.length ? end - 1 : array.length;
			if (blockName(value) === "set" && path(value).indexOf("result.") === 0) return end - 1;
			var readEnd = read.length;
			while (readEnd && blockName(read[readEnd - 1]) === "comment") readEnd--;
			if (!readEnd || blockName(read[readEnd - 1]) !== "return") return end - 1;
			function span(back) {
				var node = read[readEnd - back];
				return node && node.__flowScriptAt && node.__flowScriptAt.span || null;
			}
			var statement = span(1);
			while (statement && span(size + 1) && span(size + 1)[0] === statement[0] && span(size + 1)[1] === statement[1]) size++;
			if (size === 1) return end - 1;
			var field = read[readEnd - 2];
			var sites = (field.__flowScriptAt || {}).props || {};
			if (!(sites.path && sites.path.key || sites.$$out && sites.$$out.key)) return end - 1;
			for (var back = 1; back <= size; back++) {
				var node = array[end - back], placed = read[readEnd - back];
				if (!node || blockName(node) !== blockName(placed) || path(node) !== path(placed) || node.out !== placed.out) return end - 1;
			}
			return end - size;
		};
	}

	function toReadShape(node, blocks) {
		if (!node || typeof node !== "object" || Array.isArray(node) || node.block === undefined) return;
		var declared = (blockCatalog(blocks && blocks[blockName(node)]) || {}).props || {};
		var owned = childSlotNamesForMutation(blocks, node);
		// a key the catalog declares as a property and not as a slot is one, even named as a generic slot (fields)
		var named = ["nodes", "then", "else", "fields"].filter(function (key) {
			return declared[key] && owned.indexOf(key) < 0 && node[key] !== undefined;
		});
		var slots = env.flowScriptSlotNames(blocks, node).filter(function (slot) { return named.indexOf(slot) < 0; });
		var props = {};
		// with the keys the writers put among the properties of the call
		env.flowScriptArgKeys(node, slots).concat(named).forEach(function (key) {
			if (["id", "comment", "out"].indexOf(key) >= 0) return;
			props[key] = node[key];
			delete node[key];
		});
		node.props = Object.assign(props, node.props);
		Object.keys(node.props).forEach(function (key) {
			var value = node.props[key];
			// a value such as true, 60000 or null is written as the expression true, 60000 or null
			if ((value === null || typeof value === "boolean" || typeof value === "number")
					&& env.flowScriptPropKind(blocks, blockName(node), key) === "expression") node.props[key] = String(value);
		});
		slots.forEach(function (slot) {
			if (Array.isArray(node[slot])) node[slot].forEach(function (child) { toReadShape(child, blocks); });
		});
	}

	// return { orders: …, count: 3 } of a v3 text is read as one field of result per key: an object given to a return in
	// its properties is written result.orders = …, result.count = 3, return result. Refused where other steps fill result, which such a return leaves out.
	function returnedFields(definition, blocks) {
		var filled = "";
		function eachList(nodes, visit) {
			(nodes || []).slice().forEach(function (node) {
				if (!node || typeof node !== "object") return;
				childSlotNamesForMutation(blocks, node).forEach(function (slot) { if (Array.isArray(node[slot])) eachList(node[slot], visit); });
				visit(nodes, node);
			});
		}
		function fieldsOf(node) {
			var value = blockName(node) === "return" && node.props && node.props.value;
			var names = value && typeof value === "object" && !Array.isArray(value) ? Object.keys(value) : [];
			return names.length && names.every(function (name) { return /^[A-Za-z_$][\w$]*$/.test(name); }) ? names : [];
		}
		eachList(definition.nodes, function (_nodes, node) {
			[node.out, blockName(node) === "set" && node.props && node.props.path].forEach(function (path) { if (/^result\./.test(String(path || ""))) filled = String(path); });
		});
		eachList(definition.nodes, function (nodes, node) {
			var names = fieldsOf(node), value = node.props && node.props.value;
			if (!names.length) return;
			// the steps that fill result would run, though the Return is off
			if (node.disabled) raise("FLOW_RETURN_DISABLED", "This Return is not active: it takes no object.", null, "Check Is active first, then give it its object.");
			if (filled) {
				raise("FLOW_RESULT_MIXED", "This Flow already fills " + filled + " in another step: this object would leave it out.", null,
					"Keep Return on result, and give each value to result in a step (set result." + names[0] + "), or remove the steps that fill result first.");
			}
			var steps = names.map(function (name) { return { block: "set", props: { path: "result." + name, value: value[name] } }; });
			steps.forEach(function (step) { toReadShape(step, blocks); });
			node.props.value = "${result}";
			nodes.splice.apply(nodes, [nodes.indexOf(node), 0].concat(steps));
		});
	}

	function childSlotNamesForMutation(blocks, node) {
		return childSlotNames(blocks, node, blockName, blockCatalog);
	}

	function collectNodeLocations(root, blocks, wantedId) {
		var matches = [];
		var wanted = String(wantedId || "");
		function walk(nodes, arrayParts) {
			if (Object.prototype.toString.call(nodes) !== "[object Array]") {
				return;
			}
			for (var i = 0; i < nodes.length; i++) {
				var node = nodes[i] || {};
				var nodeParts = arrayParts.concat([String(i)]);
				if (nodePath(node) === wanted) {
					matches.push({
						node: node,
						parts: nodeParts,
						arrayParts: arrayParts,
						index: i
					});
				}
				childSlotNamesForMutation(blocks, node).forEach(function (slot) {
					if (Object.prototype.toString.call(node[slot]) === "[object Array]") {
						walk(node[slot], nodeParts.concat([slot]));
					}
				});
			}
		}
		walk(root.nodes || [], ["nodes"]);
		return matches;
	}

	function locateSingleNode(root, blocks, nodeId, role) {
		var id = String(nodeId || "");
		if (!id) {
			raise("MISSING_NODE_ID", "Mutation requires " + role + ".");
		}
		var matches = collectNodeLocations(root, blocks, id);
		if (matches.length === 0) {
			raise("UNKNOWN_NODE_ID", "No Flow node found for " + role + ": " + id);
		}
		if (matches.length > 1) {
			raise("AMBIGUOUS_NODE_ID", "More than one Flow node matches " + role + ": " + id);
		}
		return matches[0];
	}

	function mutationNodeId(mutation) {
		return mutation.nodeId || mutation.node || "";
	}

	function mutationPropertyName(mutation) {
		return mutation.property || mutation.prop || mutation.field || "";
	}

	function resolveMutationValueParts(root, mutation, blocks) {
		if (mutation.path !== undefined && mutation.path !== null) {
			return parseMutationPath(mutation.path);
		}
		var nodeId = mutationNodeId(mutation);
		if (nodeId) {
			var location = locateSingleNode(root, blocks, nodeId, "nodeId");
			var property = mutationPropertyName(mutation);
			if (!property) return location.parts;
			var attribute = env.sourceAttributeNameCodec().resolve(String(property), ["id", "disabled", "comment", "out"]);
			return location.parts.concat(attribute.namespace === "engine" ? [attribute.name] : ["props", attribute.name]);
		}
		return [];
	}

	function resolveMutationArrayParts(root, mutation, blocks) {
		if (mutation.beforeNodeId || mutation.before) {
			var before = locateSingleNode(root, blocks, mutation.beforeNodeId || mutation.before, "beforeNodeId");
			if (mutation.index === undefined || mutation.index === null) {
				mutation.index = String(before.index);
			}
			return before.arrayParts;
		}
		if (mutation.afterNodeId || mutation.after) {
			var after = locateSingleNode(root, blocks, mutation.afterNodeId || mutation.after, "afterNodeId");
			if (mutation.index === undefined || mutation.index === null) {
				mutation.index = String(after.index + 1);
			}
			return after.arrayParts;
		}
		if (mutation.parentNodeId || mutation.parentNode) {
			var parent = locateSingleNode(root, blocks, mutation.parentNodeId || mutation.parentNode, "parentNodeId");
			var slot = String(mutation.slot || "nodes");
			if (parent.node[slot] === undefined || parent.node[slot] === null) {
				parent.node[slot] = [];
			}
			if (Object.prototype.toString.call(parent.node[slot]) !== "[object Array]") {
				raise("INVALID_MUTATION_TARGET", "Node slot is not an array: " + slot);
			}
			return parent.parts.concat([slot]);
		}
		if (mutation.path !== undefined && mutation.path !== null) {
			return parseMutationPath(mutation.path);
		}
		return ["nodes"];
	}

	function mergeObjects(target, patch) {
		if (!patch || typeof patch !== "object" || Object.prototype.toString.call(patch) === "[object Array]") {
			return cloneMutationValue(patch);
		}
		if (!target || typeof target !== "object" || Object.prototype.toString.call(target) === "[object Array]") {
			target = {};
		}
		Object.keys(patch).forEach(function (key) {
			var value = patch[key];
			if (value && typeof value === "object" && Object.prototype.toString.call(value) !== "[object Array]") {
				target[key] = mergeObjects(target[key], value);
			} else {
				target[key] = cloneMutationValue(value);
			}
		});
		return target;
	}

	// The steps of a chain, input.items.filter(…).map(…), hand their value over in a local no author names.
	var CHAINED = /\blocal\.__chain\d+\b/g;

	function outputOf(node) {
		return String(node && (node.out !== undefined ? node.out : blockName(node) === "set" && node.props && node.props.path) || "");
	}

	// a.b(c)[0] or (a || b), which another call follows as it is; not a || b
	function followed(text) {
		var left = text.replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/g, "s"), before;
		do { before = left; left = left.replace(/\([^()[\]{}]*\)|\[[^()[\]{}]*\]|\{[^()[\]{}]*\}/g, ""); } while (left !== before);
		return /^[\w$.]*$/.test(left);
	}

	function isChained(path) { return path.replace(CHAINED, "") === "" && path !== ""; }

	function chainedReads(value, name) {
		return (JSON.stringify(value === undefined ? null : value).match(CHAINED) || []).filter(function (read) { return !name || read === name; });
	}

	// A step removed from a chain leaves the others joined: the next one reads what it read, and when it was the last one,
	// the one before gives its value under its name. True when what it worked on took its place, input.items.filter(…).slice(0, 1).
	function leaveChain(root, list, index) {
		var node = list[index], props = node && node.props || {}, out = outputOf(node), next = list[index + 1], before = list[index - 1];
		var source = /^list\./.test(blockName(node)) && typeof props.items === "string" ? props.items.replace(/^\$\{([\s\S]*)\}$/, "$1")
			: blockName(node) === "set" ? (/^(?:\$\{)?(local\.__chain\d+)\b/.exec(String(props.value)) || [])[1] : undefined;
		var written = !source && /^list\./.test(blockName(node)) && Array.isArray(props.items) ? props.items : null;
		if (!source && !written) return false;
		if (isChained(out)) {
			var key = Object.keys(next && next.props || {}).filter(function (name) { return chainedReads(next.props[name], out).length; })[0], read = key && next.props[key];
			if (typeof read !== "string" || chainedReads(read, out).length !== 1 || chainedReads(root, out).length !== 2) return false;
			if (written && read !== out && read !== "${" + out + "}") return false;
			// the comment above the statement is the one of its first step
			["comment", "__flowBlankBefore"].forEach(function (name) { if (node[name] !== undefined && next[name] === undefined) next[name] = node[name]; });
			if (written) { next.props[key] = written; return false; }
			// (local.__chain1).length > 1, as a condition reads it: the brackets are those of a value of a chain
			var alone = followed(source), at = read.indexOf("(" + out + ")");
			if (alone && !isChained(source) && at >= 0 && !/[\w$\])]\s*$/.test(read.substring(0, at))) next.props[key] = read.replace("(" + out + ")", function () { return source; });
			else next.props[key] = read.replace(out, function () { return alone ? source : "(" + source + ")"; });
		} else if (out && source && before && isChained(source) && outputOf(before) === source && chainedReads(root, source).length === 2) {
			if (before.out === undefined) before.props.path = out;
			else before.out = out;
			if (before.id === before.__flowImplicitId) { before.id = node.id; before.__flowImplicitId = node.__flowImplicitId; }
		} else if (out && source && chainedReads(source).length) {
			node = list[index] = Object.assign({}, node, { block: "set", props: { path: out, value: "${" + source + "}" } });
			delete node.out;
			return true;
		}
		return false;
	}

	// The names handed over in a chain that a step reads while no step gives them
	function brokenChains(definition) {
		var given = {}, broken = [];
		(function walk(value) {
			if (!value || typeof value !== "object") return;
			if (value.block !== undefined) given[outputOf(value)] = true;
			Object.keys(value).forEach(function (key) { walk(value[key]); });
		})(definition);
		chainedReads(definition).forEach(function (name) { if (!given[name] && broken.indexOf(name) < 0) broken.push(name); });
		return broken;
	}

	// Whether some of the mutations of a request remove, and whether they do only that; those of a batch count one by one.
	function removals(mutations) {
		var some = false, others = false;
		(function each(list) {
			(list || []).forEach(function (mutation) {
				if (mutation && mutation.op === "batch") each(mutation.mutations);
				else if (mutation && /^(delete|remove)$/.test(mutation.op)) some = true;
				else others = true;
			});
		})(mutations);
		return { some: some, only: some && !others };
	}

	// The steps a definition holds, in one order for it and its copy.
	function stepsOf(value) {
		if (!value || typeof value !== "object") return [];
		return Object.keys(value).reduce(function (steps, key) { return steps.concat(stepsOf(value[key])); }, value.block !== undefined ? [value] : []);
	}

	function applyOneMutation(root, mutation, blocks, returned) {
		mutation = mutation || {};
		var op = String(mutation.op || "replace");
		if (op === "set") {
			op = "replace";
		}
		if (op === "remove") {
			op = "delete";
		}
		if (op === "renameKey") {
			var renameParts = resolveMutationValueParts(root, mutation, blocks);
			var renameParent = containerAt(root, renameParts, false);
			var oldKey = renameParts[renameParts.length - 1];
			var newKey = String(mutation.value || "").trim();
			if (!renameParts.length || !renameParent || Array.isArray(renameParent)
					|| !Object.prototype.hasOwnProperty.call(renameParent, oldKey)) {
				raise("INVALID_MUTATION_TARGET", "Rename requires an existing named object entry.");
			}
			if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(newKey)
					|| newKey === "__proto__" || newKey === "constructor" || newKey === "prototype") {
				raise("INVALID_MUTATION_NAME", "Use a name beginning with a letter or underscore, followed by letters, digits or underscores.");
			}
			if (newKey !== oldKey) {
				if (Object.prototype.hasOwnProperty.call(renameParent, newKey)) {
					raise("MUTATION_NAME_CONFLICT", "An entry named " + newKey + " already exists.");
				}
				renameParent[newKey] = renameParent[oldKey];
				if (renameParts[0] === "config" && root.configVisibility) {
					var oldPrefix = renameParts.slice(1).join(".");
					var newPrefix = renameParts.slice(1, -1).concat([newKey]).join(".");
					var visibility = flattenConfigVisibility(root.configVisibility);
					var migrated = {};
					Object.keys(visibility).forEach(function (key) {
						var moved = key === oldPrefix || key.indexOf(oldPrefix + ".") === 0;
						var destination = moved ? newPrefix + key.substring(oldPrefix.length) : key;
						if (moved && Object.prototype.hasOwnProperty.call(visibility, destination)) {
							raise("MUTATION_NAME_CONFLICT", "Visibility rules already exist for " + destination);
						}
						migrated[destination] = visibility[key];
					});
					root.configVisibility = migrated;
				}
				delete renameParent[oldKey];
			}
			renameParts[renameParts.length - 1] = newKey;
			mutation.selectionMutationPath = renameParts.join(".");
			return;
		}
		if (op === "setInputProperty") {
			setFlowInputProperty(root, mutation, blocks);
			return;
		}
		if (op === "replaceVisibleConfig") {
			var visibleParts = resolveMutationValueParts(root, mutation, blocks);
			var visibilityMap = flattenConfigVisibility(root.configVisibility || {});
			var currentConfig = replaceVisibleConfigObject(valueAt(root, visibleParts), mutation.value,
					visibleParts.join("."), visibilityMap);
			var visibleParent = containerAt(root, visibleParts, true);
			visibleParent[visibleParts[visibleParts.length - 1]] = currentConfig;
			return;
		}
		if (op === "batch") {
			(mutation.mutations || []).forEach(function (child) {
				applyOneMutation(root, child, blocks, returned);
			});
			return;
		}
		if (op === "setEnabled") {
			var enabledParts = resolveMutationValueParts(root, mutation, blocks);
			var enabledNode = valueAt(root, enabledParts);
			if (!enabledNode || typeof enabledNode !== "object" || Object.prototype.toString.call(enabledNode) === "[object Array]") {
				raise("INVALID_MUTATION_TARGET", "setEnabled must target one Flow node.");
			}
			if (mutation.enabled === false) {
				enabledNode.disabled = true;
			} else {
				delete enabledNode.disabled;
			}
			return;
		}

		var parts = (op === "insert" || op === "append" || op === "move" || op === "copy")
			? resolveMutationArrayParts(root, mutation, blocks)
			: resolveMutationValueParts(root, mutation, blocks);
		if (op === "move" || op === "copy") {
			var fromPath = mutation.from || mutation.source;
			if (!fromPath && (mutation.fromNodeId || mutation.sourceNodeId || mutationNodeId(mutation))) {
				fromPath = pointerPath(locateSingleNode(root, blocks,
					mutation.fromNodeId || mutation.sourceNodeId || mutationNodeId(mutation), "fromNodeId").parts);
			}
			if (!fromPath) {
				raise("INVALID_MUTATION_PATH", "Move/copy mutation requires a source path.");
			}
			var moved = cloneMutationValue(valueAt(root, parseMutationPath(fromPath)));
			if (op === "copy") {
				var patch = mutation.patch || mutation.properties || mutation.props;
				if (patch !== undefined && patch !== null) {
					moved = mergeObjects(moved, patch);
				}
				if (mutation.newId || mutation.newNodeId) {
					moved.id = String(mutation.newId || mutation.newNodeId);
				}
			}
			if (op === "move") {
				applyOneMutation(root, { op: "delete", path: fromPath, moved: true }, blocks);
			}
			var moveArray = op === "move" ? arrayAt(root, parts, true) : valueAt(root, parts);
			if (Object.prototype.toString.call(moveArray) !== "[object Array]") {
				raise("INVALID_MUTATION_TARGET", "Move target is not an array: " + pointerPath(parts));
			}
			var moveIndex = mutation.index === undefined || mutation.index === null || mutation.index === "end"
				? moveArray.length : asArrayIndex(moveArray, String(mutation.index), true);
			moveArray.splice(moveIndex, 0, moved);
			return;
		}
		if (op === "append") {
			var array = arrayAt(root, parts, true);
			if (Object.prototype.toString.call(array) !== "[object Array]") {
				raise("INVALID_MUTATION_TARGET", "Append target is not an array: " + pointerPath(parts));
			}
			array.splice(appendIndex(parts, array, mutation.value, returned), 0, insertedValue(root, parts, mutation.value, blocks));
			return;
		}
		if (op === "insert") {
			var targetArray = arrayAt(root, parts, true);
			if (Object.prototype.toString.call(targetArray) !== "[object Array]") {
				raise("INVALID_MUTATION_TARGET", "Insert target is not an array: " + pointerPath(parts));
			}
			var index = mutation.index === undefined || mutation.index === null || mutation.index === "end"
				? appendIndex(parts, targetArray, mutation.value, returned) : asArrayIndex(targetArray, String(mutation.index), true);
			targetArray.splice(index, 0, insertedValue(root, parts, mutation.value, blocks));
			return;
		}
		if (parts.length === 0) {
			if (op !== "replace" && op !== "merge") {
				raise("INVALID_MUTATION_PATH", "Only replace or merge can target the root.");
			}
			var replacement = op === "merge" ? mergeObjects(root, mutation.value) : cloneMutationValue(mutation.value);
			Object.keys(root).forEach(function (key) {
				delete root[key];
			});
			Object.keys(replacement || {}).forEach(function (key) {
				root[key] = replacement[key];
			});
			return;
		}

		var parent = containerAt(root, parts, op === "replace" || op === "merge");
		var key = parts[parts.length - 1];
		if (Object.prototype.toString.call(parent) === "[object Array]") {
			var arrayIndex = asArrayIndex(parent, key, false);
			if (op === "delete") {
				if (mutation.moved || !leaveChain(root, parent, arrayIndex)) parent.splice(arrayIndex, 1);
			} else if (op === "merge") {
				parent[arrayIndex] = mergeObjects(parent[arrayIndex], mutation.value);
			} else if (op === "replace") {
				parent[arrayIndex] = cloneMutationValue(mutation.value);
			} else {
				raise("UNKNOWN_MUTATION_OP", "Unknown Flow mutation operation: " + op);
			}
			return;
		}
		if (op === "delete") {
			delete parent[key];
		} else if (op === "merge") {
			parent[key] = mergeObjects(parent[key], mutation.value);
		} else if (op === "replace" && defaultedNodeProperty(root, parts, mutation.value, blocks)) {
			delete parent[key];
		} else if (op === "replace") {
			parent[key] = cloneMutationValue(mutation.value);
		} else {
			raise("UNKNOWN_MUTATION_OP", "Unknown Flow mutation operation: " + op);
		}
	}

	// One property of an input as its form gives it (the Properties of an input, its renaming in the tree), at
	// flow.inputs.<input>.<property>: name renames the input where it stands, an emptied default value or description
	// is removed, a default value is written in the type of the input, and a type the default value cannot take is
	// refused. The header contract (native-property-contract.js) validates the result as any other.
	function setFlowInputProperty(root, mutation, blocks) {
		var parts = resolveMutationValueParts(root, mutation, blocks);
		// nowhere else: one segment less reads the header as the inputs, and renames or empties one of its entries
		if (parts.length !== 4 || parts[0] !== "flow" && parts[0] !== "_flow" || parts[1] !== "inputs" || parts[3] === "__proto__") {
			raise("INVALID_MUTATION_TARGET", "A property of an input is set at flow.inputs.<input>.<property>: "
				+ parts.join(".") + " is not the property of an input.");
		}
		var property = parts[3], name = parts[2], inputs = valueAt(root, parts.slice(0, 2));
		// an input is an entry the header declares, by its own name
		var input = inputs && typeof inputs === "object" && !Array.isArray(inputs) && Object.prototype.hasOwnProperty.call(inputs, name)
			? inputs[name] : null;
		if (!input || typeof input !== "object" || Array.isArray(input)) {
			raise("INVALID_MUTATION_TARGET", "This Flow declares no input at " + parts.slice(0, -1).join(".") + ".");
		}
		var value = mutation.value, empty = value === "" || value === null || value === undefined;
		function symbols(candidate) { return typeof candidate === "string" && candidate.indexOf("${") >= 0; }
		// the default value in a type, or the refusal that names the input and what its type takes
		function typed(candidate, declaration, advice) {
			if (candidate === null || symbols(candidate)) return candidate;
			var converted = env.inputConversion().convert(candidate, declaration);
			// a request truncates a decimal number to an integer; a header says the value itself
			if (converted.ok && typeof converted.value === "number" && Number(candidate) !== converted.value) {
				converted = { ok: false, message: "Expected an integer, received the decimal number " + String(candidate).trim() + "." };
			}
			if (!converted.ok) {
				raise("FLOW_INPUT_DEFAULT_INVALID", "The default value of input " + name + " does not fit its type: "
					+ converted.message + (advice ? " " + advice : ""));
			}
			return converted.value;
		}
		if (property === "name") {
			var renamed = String(empty ? "" : value).trim();
			if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(renamed) || /^__/.test(renamed)) {
				raise("INVALID_MUTATION_NAME", "The name of an input begins with a letter or one underscore, followed by letters, digits or underscores.");
			}
			if (renamed !== name) {
				if (Object.prototype.hasOwnProperty.call(inputs, renamed)) {
					raise("MUTATION_NAME_CONFLICT", "This Flow already has an input named " + renamed + ".");
				}
				// in place: the input keeps its rank in the header, and the former name is gone
				var entries = Object.keys(inputs).map(function (key) { return [key === name ? renamed : key, inputs[key]]; });
				Object.keys(inputs).forEach(function (key) { delete inputs[key]; });
				entries.forEach(function (entry) { inputs[entry[0]] = entry[1]; });
			}
			mutation.selectionMutationPath = parts.slice(0, -2).concat([renamed]).join(".");
		} else if (property === "default") {
			if (empty) delete input["default"];
			else input["default"] = typed(cloneMutationValue(value), input);
		} else if (property === "type") {
			if (input["default"] !== undefined) {
				input["default"] = typed(input["default"], Object.assign({}, input, { type: value }),
					"Change or clear the default value before changing the type.");
			}
			input.type = cloneMutationValue(value);
		} else if (property === "description" && empty) {
			delete input.description;
		} else {
			input[property] = cloneMutationValue(value);
		}
	}

	// Shrink: a node property set to the default declared by its block is not written,
	// as Convertigo project YAML omits default bean values; the runtime gives it back.
	function defaultedNodeProperty(root, parts, value, blocks) {
		if (parts.length < 3 || parts[parts.length - 2] !== "props") {
			return false;
		}
		var node = valueAt(root, parts.slice(0, parts.length - 2));
		var name = node && typeof node === "object" ? blockName(node) : "";
		var catalog = name && blocks ? catalogWithHistory(blockDescriptor(blocks[name]), blocks, name) : null;
		var declared = catalog && catalog.props && catalog.props[parts[parts.length - 1]];
		if (!declared || declared["default"] === undefined) {
			return false;
		}
		return JSON.stringify(normalizeTree(value)) === JSON.stringify(normalizeTree(declared["default"]));
	}

	// Node ids by position: nodes[0], nodes[0].props.$$nodes[1]... (slots are child arrays).
	function definitionNodeIds(definition) {
		var ids = {};
		function visit(value, pointer) {
			if (Object.prototype.toString.call(value) === "[object Array]") {
				value.forEach(function (item, index) { visit(item, pointer + "[" + index + "]"); });
				return;
			}
			if (!value || typeof value !== "object") return;
			if (value.block !== undefined && typeof value.id === "string") ids[pointer] = value.id;
			Object.keys(value).forEach(function (key) {
				if (key !== "id") visit(value[key], pointer + "." + key);
			});
		}
		visit(definition && definition.nodes, "nodes");
		return ids;
	}

	// Mutations of the inputs alone write the inputs entry of the header and nothing else: the rest of the FlowScript,
	// which they did not touch, stays as its author wrote it. Kept only when the header read back is the one the
	// mutations gave beside the entries it had; any other case renders the Flow.
	function flowInputsHeaderSource(request, definition, mutations, blocks) {
		var code = request.flowSource, meta = definition.flow;
		if (request.definition !== undefined && request.definition !== null || typeof code !== "string" || !meta
				|| !env.flowScriptHeaderEntry || !env.isFlowScriptSource(code)
				|| !mutations.every(function (mutation) { return /^flow\.inputs\./.test(String(mutation && mutation.path || "")); })) {
			return null;
		}
		var written = env.flowScriptHeaderEntry(code, "inputs", meta.inputs || {});
		if (written === null) return null;
		var places = meta.sourceVersion === 3 && env.flowScriptPlaces ? env.flowScriptPlaces(blocks, code) : null;
		if (places && places.__flowScriptLabelledDeclaration) return null;
		function others(header) {
			header = normalizeTree(header || {});
			delete header.inputs;
			return JSON.stringify(header);
		}
		var before = env.flowScriptHeader(code), after = env.flowScriptHeader(written);
		return after && JSON.stringify(normalizeTree(after.inputs)) === JSON.stringify(normalizeTree(meta.inputs || {}))
			&& others(after) === others(before) ? written : null;
	}

	// The code of a Flow whose inputs are renamed reads them under their new names, input.id as input["id"].
	function renamedInputReads(request, mutations) {
		var code = request.flowSource, renamed = {};
		mutations.forEach(function (mutation) {
			var name = mutation && mutation.op === "setInputProperty" && /^flow\.inputs\.([^.]+)\.name$/.exec(String(mutation.path));
			if (name) renamed["input." + name[1]] = "input." + String(mutation.value).trim();
		});
		if (!Object.keys(renamed).length || request.definition !== undefined && request.definition !== null
				|| typeof code !== "string" || !env.isFlowScriptSource(code)) return request;
		return Object.assign({}, request, { flowSource: renamedBracketReads(env.rewriteExpressionReferences(code, renamed), renamed) });
	}

	// input["id"] in the code and in the ${ } of a template, neither in a text or a comment nor on another object
	function renamedBracketReads(code, renamed) {
		return code.replace(/\binput\s*\[\s*(["'])([\w$]+)\1\s*\]|"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|`(?:\\[\s\S]|[^`\\])*`|\/\*[\s\S]*?\*\/|\/\/[^\r\n]*/g,
			function (token, quote, name, offset) {
				if (token.charAt(0) === "`") {
					return token.replace(/\\[\s\S]|\$\{((?:"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|[^{}`"'])*)\}/g, function (part, expression) {
						return part.charAt(0) === "$" ? "${" + renamedBracketReads(expression, renamed) + "}" : part;
					});
				}
				var next = quote && renamed["input." + name];
				if (!next || /(?:[\w$]|\.\s*)$/.test(code.substring(0, offset))) return token;
				return token.replace(quote + name + quote, quote + next.substring(6) + quote);
			});
	}

	// The comments of a FlowScript text that another one, written from its tree, no longer holds
	function lostComments(before, after) {
		function comments(code) {
			return (String(code).match(/"(?:\\.|[^"\\\r\n])*"|'(?:\\.|[^'\\\r\n])*'|`(?:\\[\s\S]|[^`\\])*`|\/\*[\s\S]*?\*\/|\/\/[^\r\n]*/g) || []).filter(function (token) {
				return token.charAt(0) === "/";
			}).map(function (token) { return token.replace(/^\/[*\/]+|\*+\/$/g, "").replace(/\s*[\r\n]\s*\*?\s*/g, " ").trim(); }).filter(Boolean);
		}
		var kept = comments(after);
		return comments(before).filter(function (comment) {
			var at = kept.indexOf(comment);
			if (at >= 0) kept.splice(at, 1);
			return at < 0;
		});
	}

	function applyMutationRequest(request, blocks) {
		request = request || {};
		var target = String(request.target || "flow");
		var mutations = request.mutations || (request.mutation ? [request.mutation] : []);
		if (target === "flow") request = renamedInputReads(request, mutations);
		if (target === "engine" && entityModelMutations(mutations)) return entityModelMutationRequest(request, blocks, mutations);
		var definition = target === "engine"
			? parseYamlSource(request.engineSource, "version: 1\n")
			: request.definition !== undefined && request.definition !== null
				? canonicalFlowDefinition(normalizeTree(request.definition))
				: parseSource(sourceForFlowRequest(request, blocks));
		if (mutations.length === 0) {
			raise("MISSING_MUTATION", "Flow mutation request requires mutation or mutations.");
		}
		// Node renames are reported so the host can move what is keyed by a node id
		// (learned output schemas). Only pure id replacements keep node positions.
		var renamesOnly = mutations.every(function (mutation) {
			return mutation && (!mutation.op || mutation.op === "replace" || mutation.op === "set") && /\.id$/.test(String(mutation.path || ""));
		});
		var idsBefore = renamesOnly ? definitionNodeIds(definition) : null;
		var configNamesBefore = target === "engine" ? configurationNameSet(definition) : null;
		// the definition of the FlowScript text the request holds, before the mutations: what they change is written there
		var written = target === "flow" && renderFlowScript && env.flowScriptLocalEdit && requestFlowScript(request)
			? JSON.parse(JSON.stringify(definition)) : null;
		var steps = written ? stepsOf(definition) : [];
		var returned = target === "flow" ? returnStatementIndex(request, blocks) : null;
		var broken = target === "flow" ? brokenChains(definition) : [];
		mutations.forEach(function (mutation) {
			if (target === "engine") refuseEntityModelMutation(mutation);
			var value = mutation.value;
			if (target === "flow" && value && value.block && value.__flowImplicitId === value.id && /^(append|insert)$/.test(mutation.op)) {
				var ids=definitionNodeIds(definition), used={}, base=String(value.block).split(".").pop(), highest=0;
				var path=(value.props || value).path;
				if (value.block === "set" && path) base=String(path).split(".").pop();
				Object.keys(ids).forEach(function(pointer){var id=ids[pointer];used[id]=true;if(id.indexOf(base)===0 && /^\d*$/.test(id.substring(base.length)))highest=Math.max(highest,Number(id.substring(base.length)||1));});
				var candidate;
				do { highest++;candidate=base+(highest>1?highest:""); } while(used[candidate]);
				value=normalizeTree(value);value.id=candidate;value.__flowImplicitId=candidate;
				mutation=Object.assign({},mutation,{value:value});
			}
			applyOneMutation(definition, mutation, blocks, returned);
		});
		if (target === "flow" && definition.flow && definition.flow.sourceVersion === 3) returnedFields(definition, blocks);
		if (target === "flow" && removals(mutations).some
				&& brokenChains(definition).some(function (name) { return broken.indexOf(name) < 0; })) {
			raise("FLOW_STEP_READ", "The next step works on the value of this one: it would have none.", null, "Remove the next step first, or change what it reads.");
		}
		var native = target === "flow" && env.nativeFlowMetadata ? env.nativeFlowMetadata(definition.flow || {}) : null;
		if (native) definition.flow = native.value;
		if (target === "engine" && env.validateConfigurations) env.validateConfigurations(definition, request, configNamesBefore);
		else if (target === "engine" && env.configurationDefinitions) env.configurationDefinitions(definition);
		var renamedNodes = [];
		if (idsBefore) {
			var idsAfter = definitionNodeIds(definition);
			Object.keys(idsBefore).forEach(function (pointer) {
				if (idsAfter[pointer] !== undefined && idsBefore[pointer] && idsAfter[pointer] !== idsBefore[pointer]) {
					renamedNodes.push({ from: idsBefore[pointer], to: idsAfter[pointer] });
				}
			});
		}
		if (definition.version === undefined || definition.version === null) {
			definition.version = 1;
		}
		var engineEdit = target === "engine" ? engineSourceFor(request.engineSource, definition) : null;
		if (target === "flow" && env.rememberImplicitNames) env.rememberImplicitNames(String(request.name || request.flowName || "Flow"),definition);
		var yamlSource = engineEdit ? engineEdit.source : toYamlSource(definition);
		// The FlowScript of the request keeps all that the mutations did not touch: the header entry of the inputs, the text
		// of a property or of a statement ("local"), or the statement written again ("statement"); else the whole source
		// is written from the definition ("whole").
		var headerSource = target === "flow" && renderFlowScript ? flowInputsHeaderSource(request, definition, mutations, blocks) : null;
		var staying = written ? stepsOf(definition) : [];
		var localEdit = !headerSource && written ? env.flowScriptLocalEdit(blocks, request.flowSource, written, definition,
			stepsOf(written).filter(function (step, at) { return staying.indexOf(steps[at]) < 0; }),
			removals(mutations).only) : null;
		// a const or a let renamed with its reads: the local has the new name in the tree as in the text
		if (localEdit && localEdit.definition) {
			definition = localEdit.definition;
			if (env.rememberImplicitNames) env.rememberImplicitNames(String(request.name || request.flowName || "Flow"), definition);
		}
		var source = target === "flow" && renderFlowScript
			? headerSource || localEdit && localEdit.code
				|| renderFlowScript(blocks, String(request.name || request.flowName || "Flow"), yamlSource, { includeHeader: false })
			: yamlSource;
		// a move keeps all the author wrote, or is refused
		if (written && !headerSource && !localEdit && mutations.some(function (mutation) { return mutation && mutation.op === "move"; })) {
			var lost = lostComments(request.flowSource, source);
			if (lost.length) {
				raise("INVALID_AUTHORING_TRANSFER_TARGET", "This step does not move there: the whole Flow would be written again and lose "
					+ (lost.length > 1 ? lost.length + " comments, the first one " : "the comment ") + "\"" + lost[0].substring(0, 60) + "\".", null,
					"Move it in the Code tab, or keep these comments in the Comment of a step.");
			}
		}
		// the whole source written again keeps the line ends of the text it replaces
		if (written && !headerSource && !localEdit && request.flowSource.indexOf("\r\n") >= 0) source = String(source).replace(/\r?\n/g, "\r\n");
		var tree = request.includeTree === false ? { children: [] } : describeTreeRequest({
			target: target,
			definition: target === "flow" ? definition : undefined,
			projectionPaths: request.projectionPaths,
			flowSource: source,
			engineSource: source,
			flowQName: request.flowQName || "",
			flowName: request.flowName || request.name || "",
			name: request.name || request.flowName || "",
			engineQName: request.engineQName || definition.engineQName || "",
			sourceFile: request.sourceFile || request.sourcePath || ""
		}, blocks);
		var out = {
			ok: true,
			target: target,
			source: source,
			selectionMutationPath: mutations[mutations.length - 1].selectionMutationPath || "",
			children: tree.children
		};
		if (native && native.normalizations.length) out.normalizations = native.normalizations;
		if (engineEdit) out.sourceEdit = engineEdit.sourceEdit;
		if (target === "flow" && renderFlowScript) out.sourceEdit = headerSource ? "local" : localEdit ? localEdit.kind : "whole";
		if (renamedNodes.length) out.renamedNodes = renamedNodes;
		if (target === "flow") {
			out.analysis = analyzeFlowSource(blocks, source);
		}
		return out;
	}

	// Mutations of the entity model (_flow/data/model.yaml), which the Entities node of the engine tree shows: each targets one
	// entity, one of its fields, or something they hold.
	function entityModelMutations(mutations) {
		var all = mutations.length > 0 && !!entityModelFile() && mutations.every(function (mutation) {
			return mutation && /^(set|replace|merge|delete|remove|renameKey|addFieldLike)$/.test(String(mutation.op || "replace"))
				&& typeof mutation.path === "string" && /^(entities\.|\/entities\/)./.test(mutation.path)
				|| mutation && mutation.op === "restoreTexts" && mutations.length === 1;
		});
		return all;
	}

	// An object with one key renamed where it stands
	function withRenamedKey(object, from, to) {
		var out = {};
		Object.keys(object).forEach(function (key) { out[key === from ? to : key] = object[key]; });
		return out;
	}

	// The keys that name an entity or a field elsewhere in the model follow its new name
	function renameInEntityModel(entities, entityName, fieldName, name) {
		if (!fieldName) {
			Object.keys(entities).forEach(function (other) {
				var fields = entities[other] && entities[other].fields || {};
				Object.keys(fields).forEach(function (key) {
					var relation = fields[key] && fields[key].relation;
					if (relation && relation.entity === entityName) relation.entity = name;
				});
			});
			return;
		}
		var entity = entities[entityName];
		if (Array.isArray(entity.identity)) entity.identity = entity.identity.map(function (key) { return key === fieldName ? name : key; });
		// display, gateway.aggregate and the parameters of the traits name fields by their values, storage.columns by its keys
		function followed(value) {
			if (value === fieldName) return name;
			if (value && typeof value === "object") Object.keys(value).forEach(function (key) { value[key] = followed(value[key]); });
			return value;
		}
		["display", "gateway"].forEach(function (key) { followed(entity[key]); });
		(Array.isArray(entity.traits) ? entity.traits : []).forEach(function (trait) { if (typeof trait === "object") followed(trait); });
		if (entity.storage && entity.storage.columns && Object.prototype.hasOwnProperty.call(entity.storage.columns, fieldName)) {
			entity.storage.columns = withRenamedKey(entity.storage.columns, fieldName, name);
		}
		Object.keys(entities).forEach(function (other) {
			var fields = entities[other] && entities[other].fields || {};
			Object.keys(fields).forEach(function (key) {
				var relation = fields[key] && fields[key].relation;
				if (!relation || relation.entity !== entityName) return;
				if (relation.labelField === fieldName) relation.labelField = name;
				if (relation.where && Object.prototype.hasOwnProperty.call(relation.where, fieldName)) relation.where = withRenamedKey(relation.where, fieldName, name);
			});
		});
	}

	// Each source of the project, with its working copy when it has one, the data model excepted: visit(path, text, file)
	function visitProjectSources(visit) {
		var root = projectDirFile(), sources = env.sources, model = String(entityModelFile().getCanonicalPath());
		function read(folder) {
			(sources ? sources.files(folder) : Arrays.asList(folder.listFiles() || []).toArray()).forEach(function (file) {
				var fileName = String(file.getName());
				if (sources ? sources.isDirectory(file) : file.isDirectory()) {
					if (!/^(node_modules|schemas|resources|\..*)$/.test(fileName)) read(file);
				} else if (/\.(js|ts|svelte|yaml|json)$/.test(fileName) && String(file.getCanonicalPath()) !== model) {
					visit(String(root.toPath().relativize(file.toPath())).replace(/\\/g, "/"), sourceText(file), file);
				}
			});
		}
		read(new File(root, "_flow"));
	}
	function sourceText(file) {
		return env.sources ? env.sources.read(file) : String(FileUtils.readFileToString(file, "UTF-8"));
	}

	// The sources of the project that hold this name as a word: pages, Flows, configuration, access rules
	function filesNaming(name) {
		var word = new RegExp("(^|[^A-Za-z0-9_$])" + name + "(?![A-Za-z0-9_$])"), found = [];
		visitProjectSources(function (path, text) { if (word.test(text)) found.push(path); });
		return found.sort();
	}

	// The usages of a field in the sources of the project (entity-field-usages.js), those of the demonstration data included,
	// and with a new name the sources written with it: the working copies, which are what is read, and the saved files
	// under them, so that a project loaded again without its working copies agrees with its model.
	// texts: the sources an earlier mutation of the same request changed, { <path>: { file, path, saved, savedAfter, draft } }
	function entityFieldUsages(model, entityName, field, name, texts) {
		var reader = env.entityFieldUsages(), entities = {}, out = { change: [], unsure: [], other: [], texts: {} };
		Object.keys(model.entities).forEach(function (key) { entities[key] = Object.keys(model.entities[key] && model.entities[key].fields || {}); });
		function read(path, file, data) {
			var absolute = String(file.getCanonicalPath()), known = texts[absolute], next = known ? Object.assign({}, known) : { file: file, path: path };
			if (!known) {
				next.draft = env.sources ? env.sources.draft(file) : null;
				next.saved = next.savedAfter = file.isFile() ? String(FileUtils.readFileToString(file, "UTF-8")) : null;
			}
			function usages(text) {
				return reader.analyze({ text: text, path: path, project: String(projectDirFile().getName()), entity: entityName, field: field, name: name || field, entities: entities, data: data });
			}
			var effective = usages(next.draft !== null ? next.draft : next.savedAfter);
			effective.forEach(function (usage) { out[usage.kind].push({ file: usage.file, line: usage.line, text: usage.text }); });
			var under = next.draft !== null && next.savedAfter !== null ? usages(next.savedAfter) : null;
			// the saved file is written too: what its working copy no longer shows is told as the rest
			if (under) under.forEach(function (usage) {
				if (!effective.some(function (shown) { return shown.kind === usage.kind && shown.text === usage.text; })) {
					out[usage.kind].push({ file: usage.file, line: usage.line, text: usage.text });
				}
			});
			if (!name) return;
			if (next.savedAfter !== null) next.savedAfter = reader.rename(next.savedAfter, under || effective);
			if (next.draft !== null) next.draft = reader.rename(next.draft, effective);
			out.texts[absolute] = next;
		}
		visitProjectSources(function (path, text, file) { if (!/\.json$/.test(path)) read(path, file, false); });
		var dataPath = model.demo && model.demo.dataFile || "_flow/resources/entities/demo.json", demo = new File(projectDirFile(), dataPath);
		if (env.sources ? env.sources.isFile(demo) : demo.isFile()) read(dataPath, demo, true);
		return out;
	}

	// The places a field of an entity goes through, from the data model to the answers of the Flows (entity-field-places.js),
	// there or missing, each with its file, its line and whether it is sure. A field the model does not have yet is told
	// the places it would go to. The pages are not read. request: entity, field
	function entityFieldPlaces(request) {
		var file = entityModelFile(), entity = String(request.entity || ""), field = String(request.field || "");
		if (!file) raise("ENTITY_MODEL_NOT_FOUND", "This project has no data model.", null, "Add an entity first.");
		var text = sourceText(file), entities = {}, declared = entitiesOfModel(parseYamlSource(text, "{}"));
		Object.keys(declared).forEach(function (name) { entities[name] = Object.keys(declared[name] && declared[name].fields || {}); });
		if (!Object.prototype.hasOwnProperty.call(entities, entity)) {
			raise("ENTITY_NOT_FOUND", "Unknown entity: " + entity + ".", null, "Use one of: " + Object.keys(entities).sort().join(", ") + ".");
		}
		if (!/^[A-Za-z_$][\w$]*$/.test(field)) raise("INVALID_ENTITY_FIELD", "Not the name of a field: " + field + ".");
		var reader = env.entityFieldPlaces(), usages = env.entityFieldUsages(), at = reader.modelLine(text, entity, field);
		var known = entities[entity].indexOf(field) >= 0, out = [];
		var place = { place: "entity", state: known ? "present" : "missing", sure: at.exact === known, file: entityModelRelativePath(), line: at.line, text: at.text };
		if (!place.sure) place.reason = "The line of the field is not found in the model.";
		visitProjectSources(function (path, source) {
			out = out.concat(reader.analyze({ text: source, path: path, project: String(projectDirFile().getName()), entity: entity, field: field, entities: entities }, usages));
		});
		return { ok: true, entity: entity, field: field, places: [place].concat(out.sort(function (a, b) { return a.file < b.file ? -1 : a.file > b.file ? 1 : a.line - b.line; })) };
	}

	// What uses an object of the tree in the sources of its project, as the References view of the Studio lists it. Known for an
	// entity and for a field; for any other object searched is false: nothing is said of what uses it. request: targetObject
	// usages: the lines, sure or not, and the objects of the model (path); others: what only has the same name; requires: the objects of the model it names
	function objectUsages(request) {
		var target = request.targetObject || {}, parts = String(target.path || "").split("."), entity = parts[1], file = entityModelFile();
		var field = target.kind === "entityField" && parts.length === 4 && parts[3], model = file && (field || target.kind === "entity" && parts.length === 2) ? parseYamlSource(sourceText(file), "{}") : {};
		var entities = entitiesOfModel(model), own = entities[entity], fields = {}, out = { ok: true, searched: true, usages: [], others: [], requires: [] };
		if (!own || field && !(own.fields || {})[field]) return { ok: true, searched: false };
		function named(value) { return value === field || !!value && typeof value === "object" && Object.keys(value).some(function (key) { return named(value[key]); }); }
		var inside = field ? ["identity", "display", "gateway", "traits"].filter(function (key) { return named(own[key]); }) : [];
		if (inside.length) out.usages.push({ file: entityModelRelativePath(), path: "entities." + entity, text: entity + ": " + inside.join(", "), sure: true });
		Object.keys(entities).forEach(function (other) {
			var described = entities[other] && entities[other].fields || {};
			fields[other] = Object.keys(described);
			fields[other].forEach(function (key) {
				var relation = described[key] && described[key].relation;
				if (!relation) return;
				if (other === entity && (!field || key === field) && entities[relation.entity]) out.requires.push({ path: "entities." + relation.entity, text: key });
				if (relation.entity === entity && (!field || relation.labelField === field || relation.where && relation.where[field] !== undefined)) {
					out.usages.push({ file: entityModelRelativePath(), path: "entities." + other + ".fields." + key, text: other + "." + key + ": relation", sure: true });
				}
			});
		});
		var reader = env.entityFieldUsages(), data = model.demo && model.demo.dataFile || "_flow/resources/entities/demo.json", demo = new File(projectDirFile(), data);
		function read(path, text, isData) {
			var asked = { text: text, path: path, project: String(projectDirFile().getName()), entity: entity, field: field, entities: fields, data: isData }, lines = {};
			(field ? reader.analyze(asked) : reader.entity(asked)).forEach(function (usage) {
				var other = usage.kind === "other", key = (other ? "other" : "") + (isData ? "data" : usage.line);
				if (other && isData) return;
				// a line once, and the demonstration data by its first record
				if (!lines[key]) (other ? out.others : out.usages).push(lines[key] = { file: path, line: usage.line, text: usage.text, sure: false });
				lines[key].sure = lines[key].sure || usage.kind === "change";
			});
		}
		visitProjectSources(function (path, text) { if (!/\.json$/.test(path)) read(path, text, false); });
		if (env.sources ? env.sources.isFile(demo) : demo.isFile()) read(data, sourceText(demo), true);
		// the model, the Flows, then the pages
		function rank(usage) { return usage.path ? 0 : /\.flow\.js$/.test(usage.file) ? 1 : /\.svelte$/.test(usage.file) ? 2 : 3; }
		[out.usages, out.others].forEach(function (list) {
			list.sort(function (a, b) { return rank(a) - rank(b) || (a.file < b.file ? -1 : a.file > b.file ? 1 : (a.line || 0) - (b.line || 0)); });
		});
		return out;
	}

	// The lines that would add a field to the Flows (entity-field-additions.js), then to the pages that use them
	// (entity-field-page-additions.js), beside another field of its entity, told before anything is written. request: entity, field, like (else the field that goes through the most Flows)
	function entityFieldAdditions(request) {
		var entity = String(request.entity || ""), field = String(request.field || ""), like = String(request.like || ""), model = readEntityModel(entityModelFile());
		var fields = model[entity] && model[entity].fields || {}, sources = [], pages = [], flows = {}, usage = {}, out = { entity: entity, field: field, changes: [], whole: [], rules: [] };
		if (!fields[field]) raise("INVALID_ENTITY_FIELD", "Unknown field: " + entity + "." + field + ".");
		visitProjectSources(function (path, text) { if (/\.(flow|block)\.js$/.test(path) && /\bentity\b/.test(text)) sources.push({ path: path, text: text });
			else if (/\.flow\.svelte$/.test(path)) pages.push({ path: path, text: text }); });
		function typeOf(name) { return String(fields[name] && fields[name].type || fields[name] || "string"); }
		function asText(name) { return /^(string|text|date|timestamp|enum)$/.test(typeOf(name)); }
		Object.keys(fields).forEach(function (name) {
			var word = new RegExp("[.\\s{,\"']" + name.replace(/\$/g, "\\$") + "(?![\\w$])");
			if (name !== field) usage[name] = sources.filter(function (source) { return source.text.indexOf(entity) >= 0 && word.test(source.text); }).length;
		});
		var names = Object.keys(usage), computed = function (name) { return !!(fields[name] && (fields[name].computed || fields[name].relation)); };
		names.sort(function (a, b) {
			return usage[b] - usage[a] || (computed(a) ? 1 : 0) - (computed(b) ? 1 : 0) || (asText(b) === asText(field) ? 1 : 0) - (asText(a) === asText(field) ? 1 : 0) || Object.keys(fields).indexOf(a) - Object.keys(fields).indexOf(b);
		});
		out.fields = names;
		out.like = names.indexOf(like) >= 0 ? like : names[0] || "";
		if (!out.like) return out;
		sources.forEach(function (source) {
			keep(fieldAdditions(model, entity, field, out.like, source.path, source.text, flows));
		});
		pages.forEach(function (page) { keep(pageFieldAdditions(model, entity, field, out.like, page.path, page.text, flows)); });
		function keep(found) { ["changes", "whole", "rules"].forEach(function (key) { out[key] = out[key].concat(found[key]); }); }
		// what the model asks of the other field
		var rule = fields[out.like], told = rule && typeof rule === "object" ? Object.keys(rule).filter(function (key) { return /^(required|notFuture|unique|maxLength|precision|scale)$/.test(key); })
			.map(function (key) { return key + ": " + JSON.stringify(rule[key]); }) : [];
		if (told.length) out.rules.unshift({ file: entityModelRelativePath(), line: env.entityFieldPlaces().modelLine(sourceText(entityModelFile()), entity, out.like).line, text: out.like + " { " + told.join(", ") + " }" });
		out.changes = out.changes.map(function (change) { return { id: change.id, file: change.file, line: change.line, place: change.place, name: change.name, like: change.like, sure: change.sure, reason: change.reason, lines: change.lines, needs: change.needs }; });
		return out;
	}
	// flows: takes what this Flow gives to the pages, by its name
	function fieldAdditions(entities, entity, field, like, path, text, flows) {
		var names = {}, known = entities[entity].fields[field], name = (/^_flow\/flows\/([^\/]+)\.flow\.js$/.exec(path) || [])[1], found;
		Object.keys(entities).forEach(function (name) { names[name] = Object.keys(entities[name] && entities[name].fields || {}); });
		found = env.entityFieldAdditions().propose({ text: text, path: path, project: String(projectDirFile().getName()), entity: entity, entities: names, field: field, like: like,
			type: String(known.type || known), hidden: !!(known.visibleTo || known.secret), given: !!(known.computed || known.readOnly || known.auto) }, env.entityFieldPlaces(), env.entityFieldUsages());
		if (flows && name) flows[name] = found.carried;
		return found;
	}
	function pageFieldAdditions(entities, entity, field, like, path, text, flows) {
		var known = entities[entity].fields[field], words = field.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/([A-Z])([A-Z][a-z])/g, "$1 $2").replace(/[_-]+/g, " ").trim().toLowerCase();
		return env.entityFieldPageAdditions().propose({ text: text, path: path, project: String(projectDirFile().getName()), entity: entity, field: field, like: like, flows: flows, type: String(known.type || (typeof known === "string" ? known : "string")),
			// the label the components of the entity show
			label: String(known.label || words.charAt(0).toUpperCase() + words.substring(1)), values: known.values, relation: known.relation, hidden: !!(known.visibleTo || known.secret), given: !!(known.computed || known.readOnly || known.auto) }, env.entityFieldUsages());
	}
	// The chosen lines, written in the texts of the request: an unsaved Flow keeps them unsaved. All of them, or none.
	function addFieldLike(model, entity, field, value, texts) {
		var asked = Array.isArray(value.changes) ? value.changes.map(String) : [], done = {}, flows = {}, sources = [], like = String(value.like || "");
		if (!model.entities[entity].fields[like] || !asked.length) raise("INVALID_MUTATION", "Name another field of " + entity + " and the lines to add.");
		function askedIn(path) { return asked.some(function (id) { return id.indexOf(path + "|") === 0; }); }
		visitProjectSources(function (path, text, file) {
			// a page follows the Flows it calls, those left as they are included
			var page = /\.flow\.svelte$/.test(path);
			if (askedIn(path) || /\.flow\.js$/.test(path) && /\bentity\b/.test(text)) sources[page ? "push" : "unshift"]({ path: path, text: text, file: file, page: page });
		});
		sources.forEach(function (source) {
			var path = source.path, text = source.text, file = source.file, found = (source.page ? pageFieldAdditions : fieldAdditions)(model.entities, entity, field, like, path, text, flows);
			var chosen = found.changes.filter(function (change) { return change.lines.length && asked.indexOf(change.id) >= 0; });
			if (!chosen.length) return;
			chosen.forEach(function (change) {
				if ((change.needs || []).some(function (id) { return asked.indexOf(id) < 0; })) raise("INVALID_MUTATION", path + " needs lines of a Flow that are not chosen.", null, "Choose the lines of its Flow too.");
				done[change.id] = true;
			});
			var draft = env.sources ? env.sources.draft(file) : null, saved = draft === null ? text : file.isFile() ? String(FileUtils.readFileToString(file, "UTF-8")) : null, after = env.entityFieldAdditions().write(text, chosen);
			texts[String(file.getCanonicalPath())] = { file: file, path: path, saved: saved, savedAfter: draft === null || draft === saved ? after : saved, draft: draft === null ? null : after };
		});
		if (asked.some(function (id) { return !done[id]; })) raise("ENTITY_FIELD_PLACES_CHANGED", "A Flow or a page changed since these lines were shown: nothing is added.", null, "Open the list again.");
	}

	function usagePlaces(usages) {
		var places = [];
		usages.forEach(function (usage) { var place = usage.file + ":" + usage.line; if (places.indexOf(place) < 0) places.push(place); });
		return places.slice(0, 5).join(", ") + (places.length > 5 ? " and " + (places.length - 5) + " more" : "");
	}

	// The column that keeps the values of a field: a renamed field stays in it. "" when nothing is stored, or when the
	// database, whose tables were written, has no such column yet.
	function entityFieldColumn(model, entityName, field) {
		if (!env.flowLibrary) return "";
		try {
			var store = env.flowLibrary("lib_flow_entity.entity-store"), root = String(projectDirFile());
			var context = { lib: function (name) { return env.flowLibrary(name); }, parseYaml: function (text) { return parseYamlSource(text, "{}"); } };
			var entity = env.flowLibrary("lib_flow_entity.entity-model").resolve(model, env.flowLibrary("lib_flow_entity.entity-traits"),
				store.imports(context, root, model).entities).entities[entityName];
			var stored = entity.fields[field], applied = new File(root, "_private/flow/entity-schema-applied.json");
			if (entity.source || stored.computed) return "";
			// a table mapped by storage is the application's: it is not among those the project wrote
			if (entity.managed && applied.isFile()) {
				var tables = JSON.parse(String(FileUtils.readFileToString(applied, "UTF-8"))).document.tables;
				if (!tables.some(function (table) {
					return table.name === entity.storage.table && table.columns.some(function (column) { return column.name === stored.column; });
				})) return "";
			}
			return stored.column;
		} catch (unresolved) {
			// a model the library cannot read keeps the column it declares
			return "";
		}
	}

	// work: what the mutations of a request change beside the model, { usages, texts }
	function applyEntityModelMutation(model, mutation, blocks, work) {
		var parts = parseMutationPath(mutation.path), op = String(mutation.op || "replace"), entities = model.entities;
		if (parts[0] === "") parts = parts.slice(1);
		var entity = entities && entities[parts[1]], field = parts[2] === "fields" && parts.length > 3 && entity && entity.fields ? entity.fields[parts[3]] : undefined;
		if (parts.length > 2 && !entity) raise("INVALID_MUTATION_TARGET", "Unknown entity: " + parts[1]);
		if (op === "renameKey") {
			var name = String(mutation.value || "").trim();
			var holder = parts.length === 2 ? entities : parts.length === 4 && parts[2] === "fields" ? entity.fields : null, from = parts[parts.length - 1];
			if (!holder || !Object.prototype.hasOwnProperty.call(holder, from)) raise("INVALID_MUTATION_TARGET", "Rename requires an entity or a field.");
			if (!/^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(name) || name === "__proto__" || name === "constructor" || name === "prototype") {
				raise("INVALID_MUTATION_NAME", "Use a name beginning with a letter or underscore, followed by letters, digits or underscores.");
			}
			if (name === from) return;
			if (Object.prototype.hasOwnProperty.call(holder, name)) raise("MUTATION_NAME_CONFLICT", "An entry named " + name + " already exists.");
			if (parts.length === 2) {
				var named = filesNaming(from);
				if (named.length) raise("ENTITY_NAMED_ELSEWHERE", from + " is named in " + named.length + " other file(s): " + named.slice(0, 5).join(", ")
					+ (named.length > 5 ? "…" : "") + ". Renaming it here would leave them with the former name.", null,
					"Search " + from + " in the files, and change its name there and in " + entityModelRelativePath() + ".");
			}
			if (parts.length === 4) {
				var usages = work.usages = entityFieldUsages(model, parts[1], from, name, work.texts), column = entityFieldColumn(model, parts[1], from);
				if (usages.unsure.length && !work.dryRun) raise("ENTITY_FIELD_USAGE_UNSURE", parts[1] + "." + from + " cannot be renamed safely: nothing says whether "
					+ usagePlaces(usages.unsure) + " names this field.", null, "Change the name there first, then rename the field.");
				Object.assign(work.texts, usages.texts);
			}
			renameInEntityModel(entities, parts[1], parts[3], name);
			if (column && !(entity.storage && entity.storage.columns && entity.storage.columns[name])) {
				// on the field: a declared storage would tell a table the application no longer manages
				var kept = entity.fields[from];
				entity.fields[from] = Object.assign({}, typeof kept === "string" ? { type: kept } : kept, { column: column });
			}
			if (parts.length === 2) model.entities = withRenamedKey(entities, from, name);
			else entity.fields = withRenamedKey(entity.fields, from, name);
			mutation.selectionMutationPath = parts.slice(0, -1).concat([name]).join(".");
			return;
		}
		if (op === "addFieldLike") {
			if (parts.length !== 4 || field === undefined) raise("INVALID_MUTATION_TARGET", "Only a field is added to the Flows and the pages.");
			addFieldLike(model, parts[1], parts[3], mutation.value || {}, work.texts);
			return;
		}
		if (/^(delete|remove)$/.test(op)) refuseUsedEntityRemoval(model, parts, field, work);
		if (parts.length > 4 && typeof field === "string") field = entity.fields[parts[3]] = { type: field };
		var last = parts[parts.length - 1], value = mutation.value;
		// a value added to a list; an emptied property is removed from the model
		if (field && parts[4] === "values" && parts.length === 6 && Array.isArray(field.values) && Number(last) === field.values.length && op === "replace") {
			var known = entityFieldValues(field).map(function (item) { return String(item.value); }), added = normalizeTree(value), base = String(added.value), rank = 1;
			while (known.indexOf(added.value) >= 0) added.value = base + "_" + (++rank);
			field.values = field.values.concat([added]);
			return;
		}
		if (field && parts[4] === "values" && parts.length > 6 && field.values && typeof field.values[parts[5]] === "string") {
			// the short form of a value has no property of its own
			field.values[parts[5]] = { value: field.values[parts[5]], label: field.values[parts[5]] };
		}
		var emptied = op === "replace" && parts.length > 4 && (value === null || value === undefined || value === "");
		if (field && parts[4] === "relation" && parts[5] === "entity" && op === "replace") {
			if (emptied) delete field.relation;
			else if (!field.relation || field.relation.entity !== value) field.relation = { entity: value };
			return;
		}
		if (field && parts.length === 5 && last === "type" && value !== field.type) {
			// what belongs to the former type goes with it, and a list starts with one value
			["maxLength", "precision", "scale", "currency", "values", "notFuture", "default"].forEach(function (key) { delete field[key]; });
			if (value === "enum") field.values = [{ value: "VALUE" }];
		}
		if (field && parts.length === 7 && parts[4] === "values" && last === "value" && field["default"] === field.values[Number(parts[5])].value) field["default"] = value;
		if (emptied && containerAt(model, parts, false) === undefined) return;
		applyOneMutation(model, { op: emptied ? "delete" : op, path: parts.join("."), value: value }, blocks);
		if (parts.length === 4 && op !== "replace" && !entity.fields[parts[3]]) {
			Object.keys(entity.display || {}).forEach(function (key) { if (entity.display[key] === parts[3]) delete entity.display[key]; });
		}
	}

	// An entity or a field the sources still name is not deleted: the pages and the Flows would fail when they run
	function refuseUsedEntityRemoval(model, parts, field, work) {
		if (parts.length === 4 && field !== undefined) {
			var usages = work.usages = entityFieldUsages(model, parts[1], parts[3], null, work.texts), used = usages.change.concat(usages.unsure);
			if (used.length && !work.dryRun) raise("ENTITY_FIELD_USED", parts[1] + "." + parts[3] + " is still used: " + usagePlaces(used) + ".",
				null, "Remove it from these places first, then delete the field.");
		} else if (parts.length === 2 && model.entities[parts[1]]) {
			var named = filesNaming(parts[1]);
			if (named.length) raise("ENTITY_NAMED_ELSEWHERE", parts[1] + " is still named in " + named.slice(0, 5).join(", ")
				+ (named.length > 5 ? " and " + (named.length - 5) + " more" : "") + ".", null, "Remove it from these files first, then delete the entity.");
		}
	}

	// The entity, the field or the value a path of the model belongs to: a property is not a node of the tree
	function entityNodePath(path) {
		var parts = parseMutationPath(path).filter(Boolean), field = parts[2] === "fields" && parts.length > 3;
		return parts.slice(0, field && parts[4] === "values" && parts.length > 5 ? 6 : field ? 4 : 2).join(".");
	}

	// The model is written at once, as the Code view of the Studio writes it: it has no working copy. What the entity
	// library refuses is not written, and engine.yaml does not change.
	function entityModelMutationRequest(request, blocks, mutations) {
		// one change at a time on the server: each reads what the one before wrote
		var lock = env.sharedLock ? env.sharedLock("entityModel:" + entityModelFile().getAbsolutePath()) : null;
		if (lock) lock.lock();
		try { return writeEntityModel(request, blocks, mutations); }
		finally { if (lock) lock.unlock(); }
	}

	function writeEntityModel(request, blocks, mutations) {
		var file = entityModelFile(), oldText = String(FileUtils.readFileToString(file, "UTF-8"));
		var model = parseYamlSource(oldText, "{}"), before = entityModelDiagnostics(model, oldText).map(function (problem) { return problem.message; });
		var selection = "", restored = null, work = { texts: {}, usages: null, dryRun: request.dryRun === true };
		mutations.forEach(function (mutation) {
			mutation = Object.assign({}, mutation);
			if (mutation.op === "restoreTexts") {
				restored = restoredText(mutation.value, oldText, work);
				model = parseYamlSource(restored, "{}");
				return;
			}
			applyEntityModelMutation(model, mutation, blocks, work);
			selection = /^(delete|remove)$/.test(String(mutation.op)) ? "" : entityNodePath(mutation.selectionMutationPath || mutation.path);
		});
		var refused = entityModelDiagnostics(model, oldText).filter(function (problem) { return before.indexOf(problem.message) < 0; });
		if (refused.length) raise(refused[0].code, refused[0].message, refused[0].path, refused[0].hint);
		// lines added to the Flows leave the model as it is
		var kept = mutations.every(function (mutation) { return mutation.op === "addFieldLike"; });
		var edited = restored !== null || kept ? { source: kept ? oldText : restored } : engineSourceFor(oldText, model), text = edited.source;
		if (edited.sourceEdit === "rewritten") {
			if (/^\s*\{/.test(oldText)) text = JSON.stringify(model, null, 2) + "\n";
			else if (/(?:^|\s)#/.test(oldText)) raise("ENTITY_MODEL_NOT_EDITABLE", "This change would write the whole model again and lose its comments.",
				null, "Change it in the Code view of " + entityModelRelativePath() + ".");
		}
		var written = [], drafts = {};
		// a file saved since it was read is never overwritten
		function check(target, path, before) {
			if (String(FileUtils.readFileToString(target, "UTF-8")) !== before) raise("ENTITY_MODEL_CHANGED", path + " was saved during this change: nothing is changed.", null, "Make the change again.");
		}
		if (!work.dryRun) {
			Object.keys(work.texts).forEach(function (path) {
				var source = work.texts[path];
				if (source.saved !== source.savedAfter) check(source.file, source.path, source.saved);
			});
			check(file, entityModelRelativePath(), oldText);
		}
		function save(target, path, before, after) {
			if (work.dryRun || before === after) return;
			written.push({ path: path, before: before, after: after });
			try { FileUtils.writeStringToFile(target, after, "UTF-8"); }
			catch (failed) {
				// all the files, or none; a file someone else saved meanwhile is left to them
				var left = written.filter(function (text) {
					var done = new File(projectDirFile(), text.path);
					try {
						var now = String(FileUtils.readFileToString(done, "UTF-8"));
						if (now === text.before) return false;
						if (text.path === path ? text.after.indexOf(now.replace(/\uFFFD+$/, "")) !== 0 : now !== text.after) return true;
						FileUtils.writeStringToFile(done, text.before, "UTF-8");
						return false;
					} catch (locked) { return true; }
				}).map(function (text) { return text.path; });
				raise("ENTITY_MODEL_NOT_WRITTEN", path + " cannot be written: " + (left.length ? "the change stopped there. Look at " + left.join(", ") + ", which could not be given back." : "nothing is changed."),
					null, "Check that this file can be written, then make the change again.");
			}
		}
		Object.keys(work.texts).forEach(function (path) {
			var source = work.texts[path];
			if (source.saved !== null) save(source.file, source.path, source.saved, source.savedAfter);
			if (source.draft !== null && source.draft !== env.sources.draft(source.file)) drafts[path] = source.draft;
		});
		save(file, entityModelRelativePath(), oldText, text);
		var described = request.includeTree === false ? {} : describeTreeRequest({ target: "engine", projectionPaths: ["entities"],
			definition: parseYamlSource(request.engineSource, "version: 1\n") }, blocks);
		return {
			ok: true,
			target: "engine",
			path: entityModelRelativePath(),
			sourceFile: String(file.getAbsolutePath()),
			source: request.engineSource === undefined || request.engineSource === null ? undefined : String(request.engineSource),
			changed: text !== oldText || written.length > 0 || Object.keys(drafts).length > 0,
			written: !work.dryRun && (text !== oldText || written.length > 0),
			// the files as they were and as they are, by which the history of the Studio undoes this change, and the
			// working copies that name the renamed field, which are the host's
			writtenTexts: written.length ? written : undefined,
			sourceChanges: !work.dryRun && Object.keys(drafts).length ? drafts : undefined,
			usages: work.usages ? { change: work.usages.change, unsure: work.usages.unsure, other: work.usages.other } : undefined,
			selectionMutationPath: selection,
			selectionVirtualPath: selection,
			children: described.children || []
		};
	}

	// Former texts of the model and of the sources changed with it, that the history of the Studio gives back: all of
	// them, or none when a file is no more the one the change left. Answers the text of the model.
	function restoredText(files, modelText, work) {
		var root = projectDirFile(), model = modelText;
		(files || []).forEach(function (entry) {
			var file = new File(root, String(entry.path)), inside = String(file.getCanonicalPath()).indexOf(String(new File(root, "_flow").getCanonicalPath()) + File.separator) === 0;
			var saved = inside && file.isFile() ? String(FileUtils.readFileToString(file, "UTF-8")) : null;
			if (saved === null || saved !== entry.expected) raise("ENTITY_MODEL_CHANGED", entry.path + " changed after this change of the data model, which is not undone nor redone.",
				null, "Make the opposite change in the data model.");
			if (entry.path === entityModelRelativePath()) model = String(entry.value);
			else work.texts[String(file.getCanonicalPath())] = { file: file, path: entry.path, draft: null, saved: saved, savedAfter: String(entry.value) };
		});
		return model;
	}

	// Any other mutation that touches entities is refused: it is not written into
	// engine.yaml, whatever the form of its path (dotted, pointer, list, brackets), in a batch or at the root
	function refuseEntityModelMutation(mutation) {
		if (!mutation || typeof mutation !== "object") return;
		var hasValueEntities = !!(mutation.value && typeof mutation.value === "object" && Object.prototype.hasOwnProperty.call(mutation.value, "entities"));
		var paths = [mutation.path, mutation.from, mutation.source, mutation.to];
		// without a path nor a node id, a mutation targets the root
		var atRoot = paths.every(function (path) { return path === undefined || path === null; }) && !mutation.nodeId && !mutation.fromNodeId;
		var touches = atRoot && hasValueEntities || paths.some(function (path) {
			if (path === undefined || path === null) return false;
			var parts = parseMutationPath(path);
			if (parts.length && parts[0] === "") parts = parts.slice(1);
			if (!parts.length) return hasValueEntities;
			// a key of the root renamed entities is an entities section as well
			return parts[0] === "entities" || mutation.op === "renameKey" && parts.length === 1 && String(mutation.value) === "entities";
		});
		if (touches) {
			raise("ENTITY_MODEL_READ_ONLY", "The entities shown by the engine tree are read from _flow/data/model.yaml: change one entity or one field at a time, by its path (entities.<entity>.fields.<field>).",
				null, "Change the entity model in _flow/data/model.yaml.");
		}
		if (Object.prototype.toString.call(mutation.mutations) === "[object Array]") mutation.mutations.forEach(refuseEntityModelMutation);
	}

	function engineMutationSpec(mutation) {
		var hasTopLevelPath = !!(mutation && mutation.__engineMutationPath);
		var value = mutation && mutation.value !== undefined ? mutation.value : {};
		var embedded = value && typeof value === "object" ? value : {};
		var path = embedded.__engineMutationPath || mutation && mutation.__engineMutationPath;
		if (!path) {
			return null;
		}
		var payload = hasTopLevelPath ? cloneMutationValue(value) : {};
		if (!hasTopLevelPath) {
			Object.keys(embedded).forEach(function (key) {
				if (String(key).indexOf("__") !== 0) {
					payload[key] = embedded[key];
				}
			});
		}
		return {
			op: String(embedded.__engineMutationOp || mutation.__engineMutationOp || mutation.op || "merge"),
			path: String(path),
			index: mutation.index,
			selectionMutationPath: mutation.selectionMutationPath,
			value: payload
		};
	}

	// engine.yaml as a mutation leaves it: the lines of what changed, the others kept as they are (yaml-source-edit.js),
	// or, for a text that cannot be edited so, the whole definition written again (sourceEdit "rewritten")
	function engineSourceFor(oldSource, definition) {
		var editor = typeof env.yamlSourceEdit === "function" ? env.yamlSourceEdit() : null;
		var edited = editor && oldSource !== undefined && oldSource !== null
			? editor.minimalEdit(String(oldSource), definition, { parseYamlSource: parseYamlSource, toYamlSource: toYamlSource, normalizeTree: normalizeTree })
			: null;
		return edited !== null && edited !== undefined
			? { source: edited, sourceEdit: "minimal" }
			: { source: toYamlSource(definition), sourceEdit: "rewritten" };
	}

	function applyEngineMutationRequest(request, blocks, mutations) {
		var base = projectDir && projectDir();
		if (!base) {
			raise("PROJECT_RESOURCES_UNAVAILABLE", "Project Flow resources are unavailable.",
				null, "Run through a Flow requestable or set __flowProjectDir in standalone tests.");
		}
		var specs = mutations.map(engineMutationSpec);
		if (specs.every(Boolean) && entityModelMutations(specs)) return entityModelMutationRequest(request, blocks, specs);
		var file = new File(base, env.sourcePaths.path("engine.yaml"));
		var fallback = "version: 1\nengineQName: lib_flow_engine.Engine\nbindings: {}\nconfig: {}\n";
		var oldSource = request.engineSource !== undefined && request.engineSource !== null && String(request.engineSource).trim()
			? String(request.engineSource)
			: (env.sources ? env.sources.isFile(file) : file.isFile())
			? (env.sources ? env.sources.read(file) : String(FileUtils.readFileToString(file, "UTF-8")))
			: fallback;
		var definition = parseYamlSource(oldSource, fallback);
		var configNamesBefore = configurationNameSet(definition);
		var selectionMutationPath = "";
		mutations.forEach(function (mutation) {
			var spec = engineMutationSpec(mutation);
			if (!spec) {
				raise("UNSUPPORTED_AUTHORING_MUTATION", "Engine authoring mutations require a palette payload with __engineMutationPath.");
			}
			refuseEntityModelMutation(spec);
			applyOneMutation(definition, spec, blocks);
			selectionMutationPath = spec.op === "remove" || spec.op === "delete" ? "" : spec.selectionMutationPath || spec.path;
		});
		if (env.validateConfigurations) env.validateConfigurations(definition, request, configNamesBefore);
		else if (env.configurationDefinitions) env.configurationDefinitions(definition);
		if (definition.version === undefined || definition.version === null) {
			definition.version = 1;
		}
		if (!definition.engineQName) {
			definition.engineQName = "lib_flow_engine.Engine";
		}
		var engineEdit = engineSourceFor(oldSource === fallback ? null : oldSource, definition);
		var source = engineEdit.source;
		if (request.dryRun !== true && request.write !== false && request.persist !== false) {
			FileUtils.forceMkdir(file.getParentFile());
			FileUtils.writeStringToFile(file, source, "UTF-8");
		}
		var tree = request.includeTree === false ? {} : Array.isArray(request.projectionPaths)
			? describeTreeRequest({ target: "engine", definition: definition, projectionPaths: request.projectionPaths }, blocks)
			: authoringTreeRequest({
			surface: request.surface || "frontend",
			builder: request.builder || "svelte",
			engineSource: source,
			sourceFile: String(file.getAbsolutePath()),
			detail: request.detail || "compact",
			maxDepth: request.maxDepth || 4
		}, blocks);
		return {
			ok: true,
			target: "engine",
			path: env.sourcePaths.path("engine.yaml"),
			sourceFile: String(file.getAbsolutePath()),
			source: source,
			oldHash: env.sha256Hex ? env.sha256Hex(oldSource) : "",
			newHash: env.sha256Hex ? env.sha256Hex(source) : "",
			changed: oldSource !== source,
			sourceEdit: engineEdit.sourceEdit,
			written: request.dryRun === true || request.write === false || request.persist === false ? false : oldSource !== source,
			selectionMutationPath: selectionMutationPath,
			// Mutations accept JSON pointers; projected engine nodes use dotted paths.
			// Keep storage addressing separate from the identity consumed by Studio.
			selectionVirtualPath: parseMutationPath(selectionMutationPath).join("."),
			children: tree.children || []
		};
	}

	function fullSchemaDetail(request) {
		var detail = String(request && (request.detail || request.mode) || "").toLowerCase();
		return detail === "full" || request && (request.includeSources === true || request.includeDetails === true);
	}

	function schemaDetails(schema) {
		var normalized = objectSchema(schema || {});
		var available = !!schema && schemaScore(normalized) > 0;
		var out = {
			available: available,
			score: schemaScore(normalized),
			schema: normalized
		};
		if (schemaSummary) {
			out.summary = schemaSummary(schema || {});
		}
		return out;
	}

		function schemaQuality(schema) {
			return schemaScore(objectSchema(schema || {}));
		}

		function schemaChoiceScore(schema) {
			var normalized = objectSchema(schema || {});
			if (!schema || schemaQuality(normalized) === 0) {
				return 0;
			}
			return schemaScore(normalized) * 2 - unknownSchemaPaths(normalized, 100000).length * 3;
		}

	function pathRemainder(path, base) {
		if (path === base) {
			return "";
		}
		var next = String(path).charAt(String(base).length);
		return next === "." ? String(path).substring(String(base).length + 1) : String(path).substring(String(base).length);
	}

	function schemaForAnalysisPath(analysis, path) {
		path = String(path || "");
		if (!path) {
			return null;
		}
		var schemas = analysis && analysis.schemas || {};
		var best = "";
		Object.keys(schemas).forEach(function (base) {
			if (path === base || path.indexOf(base + ".") === 0 || path.indexOf(base + "[") === 0) {
				if (base.length > best.length) {
					best = base;
				}
			}
		});
		return best ? schemaAtPath(schemas[best], pathRemainder(path, best)) : null;
	}

	function missingSchemaPaths(base, richer, limit) {
		limit = limit || 12;
		var out = [];
		var normalizedBase = objectSchema(base || {});
		schemaPaths(objectSchema(richer || {}), "").forEach(function (path) {
			if (path && !schemaAtPath(normalizedBase, path) && out.length < limit) {
				out.push(path);
			}
		});
		return out;
	}

	function unknownSchemaPaths(schema, limit) {
		limit = limit || 12;
		var out = [];
		schemaPaths(objectSchema(schema || {}), "").forEach(function (path) {
			if (path && schemaSimpleType(schemaAtPath(objectSchema(schema || {}), path)) === "unknown" && out.length < limit) {
				out.push(path);
			}
		});
		return out;
	}

	function schemaTypeName(schema) {
		if (schema && typeof schema === "object" && schema.type) {
			return String(schema.type);
		}
		return typeof schema === "string" ? schema : "";
	}

	function mergeSchemaWithoutDowngrade(primary, secondary) {
		if (!primary) {
			return secondary;
		}
		if (!secondary) {
			return primary;
		}
		primary = normalizeTree(primary);
		secondary = normalizeTree(secondary);
		var primaryType = schemaTypeName(primary);
		var secondaryType = schemaTypeName(secondary);
		if (primaryType === "unknown") {
			return secondary;
		}
		if (secondaryType === "unknown") {
			return primary;
		}
		if (primaryType && secondaryType && primaryType !== secondaryType) {
			return primary;
		}
		if ((primaryType === "object" || primary.properties) && (secondaryType === "object" || secondary.properties)) {
			var properties = {};
			Object.keys(primary.properties || {}).forEach(function (key) {
				properties[key] = primary.properties[key];
			});
			Object.keys(secondary.properties || {}).forEach(function (key) {
				properties[key] = mergeSchemaWithoutDowngrade(properties[key], secondary.properties[key]);
			});
			// a map (keys that are data) stays one: its values keep their schema, and no key is listed for it
			var values = primary.additionalProperties || secondary.additionalProperties;
			if (values && typeof values === "object" && Object.keys(properties).length === 0) {
				return { type: "object", additionalProperties: values };
			}
			return { type: "object", properties: properties };
		}
		if (primaryType === "array" && secondaryType === "array") {
			return {
				type: "array",
				items: mergeSchemaWithoutDowngrade(primary.items, secondary.items) || { type: "unknown" }
			};
		}
		return primary;
	}

	function mergedEffectiveSchema(selectedSource, selectedSchema, declaredSchema, staticSchema, learnedSchema, options) {
		if (selectedSource === "declared" && (!options || options.preferDeclared !== false)) {
			return selectedSchema;
		}
		var schema = selectedSchema;
		[
			declaredSchema,
			staticSchema,
			learnedSchema
		].forEach(function (candidate) {
			if (candidate && candidate !== schema && schemaQuality(candidate) > 0) {
				schema = mergeSchemaWithoutDowngrade(schema, candidate);
			}
		});
		return schema;
	}

	function addOutputSchemaWarnings(warnings, selectedSource, selectedSchema, sources) {
		if (schemaQuality(selectedSchema) === 0) {
			warnings.push({
				code: "OUTPUT_SCHEMA_EMPTY",
				message: "No usable output schema is available yet.",
				hint: "Add block output hooks/static schemas, declare _flow.outputs, or explicitly record/adopt a runtime schema."
			});
		}
		var unknown = unknownSchemaPaths(selectedSchema, 8);
		if (unknown.length > 0) {
			warnings.push({
				code: "OUTPUT_SCHEMA_UNKNOWN_PATHS",
				message: "The selected output schema still contains unknown paths.",
				paths: unknown,
				hint: "Add block outputs/hooks or explicitly learn/adopt a richer runtime schema."
			});
		}
		if (selectedSource === "declared") {
			["static", "learned"].forEach(function (name) {
				var other = sources[name];
				if (schemaQuality(other) > 0) {
					var missing = missingSchemaPaths(selectedSchema, other, 12);
					if (missing.length > 0) {
						warnings.push({
							code: "DECLARED_SCHEMA_MISSING_PATHS",
							source: name,
							message: "The explicit output contract is missing paths visible in the " + name + " schema.",
							paths: missing,
							hint: "Review _flow.outputs or adopt the " + name + " schema if the runtime result is correct."
						});
					}
				}
			});
		}
	}

	function selectedSchemaSource(request, declaredSchema, staticSchema, learnedSchema, options) {
		options = options || {};
		var wanted = String(request.source || request.schemaSource || "effective").toLowerCase();
		var wantsEffective = wanted === "effective" || wanted === "selected" || wanted === "best" || wanted === "";
		var schemaSource = "effective";
		var schema = null;
		if (wanted === "declared" || wanted === "contract" || wanted === "explicit") {
			schema = declaredSchema;
			schemaSource = "declared";
		} else if (wanted === "static" || wanted === "inferred") {
			schema = staticSchema;
			schemaSource = "static";
		} else if (wanted === "learned" || wanted === "runtime") {
			schema = learnedSchema;
			schemaSource = "learned";
		} else if (options.preferDeclared === false) {
			var declaredQuality = schemaChoiceScore(declaredSchema);
			var staticQuality = schemaChoiceScore(staticSchema);
			var learnedQuality = schemaChoiceScore(learnedSchema);
			if (learnedQuality > staticQuality && learnedQuality > declaredQuality) {
				schema = learnedSchema;
				schemaSource = "learned";
			} else if (staticQuality > declaredQuality) {
				schema = staticSchema;
				schemaSource = "static";
			} else if (declaredSchema) {
				schema = declaredSchema;
				schemaSource = "declared";
			} else {
				schema = staticSchema || learnedSchema;
				schemaSource = schema === learnedSchema ? "learned" : "static";
			}
		} else if (declaredSchema) {
			schema = declaredSchema;
			schemaSource = "declared";
		} else if (learnedSchema && schemaChoiceScore(learnedSchema) > 0 && schemaChoiceScore(learnedSchema) >= schemaChoiceScore(staticSchema)) {
			// A result learned from a run is given as soon as it tells as much as the code: its types are what a run
			// returned, those of the code are a reading. The code stays the one given while it tells more (a first run
			// without rows, a Flow changed since its last run), or when the runs told nothing ({} or null).
			schema = learnedSchema;
			schemaSource = "learned";
		} else {
			schema = staticSchema || learnedSchema;
			schemaSource = schema === learnedSchema ? "learned" : "static";
		}
		if (wantsEffective) {
			schema = mergedEffectiveSchema(schemaSource, schema, declaredSchema, staticSchema, learnedSchema, options);
		}
		return {
			source: schemaSource,
			schema: schema || {}
		};
	}

	function outputSchemaRequest(request, blocks) {
		request = request || {};
		var definition = request.definition !== undefined && request.definition !== null
			? canonicalFlowDefinition(normalizeTree(request.definition))
			: parseSource(sourceForFlowRequest(request, blocks));
		var declaredSchema = declaredOutputSchema(definition);
		var wantsFull = fullSchemaDetail(request);
		var staticSchema = !declaredSchema || request.ignoreDeclared === true || wantsFull || String(request.source || request.schemaSource || "").match(/^(static|inferred)$/)
			? resultSchemaFromAnalysis(analyzeFlowDefinition(blocks, definition, request))
			: null;
		var learnedSchema = readResultSchema(request, definition);
		var selected = selectedSchemaSource(request, declaredSchema, staticSchema, learnedSchema);
		var warnings = [];
		addOutputSchemaWarnings(warnings, selected.source, selected.schema, {
			declared: declaredSchema,
			static: staticSchema,
			learned: learnedSchema
		});
		var out = {
			ok: true,
			source: selected.source,
			declared: !!declaredSchema,
			// a result learned from a run is stored; it is the schema given when the source says "learned" too
			learned: !!learnedSchema,
			schema: objectSchema(selected.schema),
			warnings: warnings
		};
		if (wantsFull) {
			out.sources = {
				declared: schemaDetails(declaredSchema),
				static: schemaDetails(staticSchema),
				learned: schemaDetails(learnedSchema),
				effective: schemaDetails(selected.schema)
			};
		}
		return out;
	}

	function firstNodeOutput(nodeInfo, property) {
		var outputs = nodeInfo && nodeInfo.outputs || [];
		var fallback = null;
		for (var i = 0; i < outputs.length; i++) {
			var output = outputs[i];
			if (!output || !output.path) {
				continue;
			}
			if (!fallback) {
				fallback = output;
			}
			if (property && output.property === property) {
				return output;
			}
		}
		return fallback;
	}

	function nodeProperty(node, key) {
		return node && node.props && node.props[key] !== undefined ? node.props[key] : node && node[key];
	}

	function firstNodeOutputFromNode(node, catalog, property) {
		if (!property || property === "$$out" || property === "out") {
			var route = env.nodeOutputPath(node);
			return route ? { property: "$$out", path: route } : null;
		}
		var props = catalog && catalog.props || {};
		var writes = catalog && catalog.writes || [];
		var keys = [];
		Object.keys(props || {}).forEach(function (key) {
			var descriptor = props[key] || {};
			if (writes.indexOf(key) !== -1 || descriptor.kind === "path" && descriptor.mode === "write") {
				keys.push(key);
			}
		});
		if (keys.length === 0) {
			["out", "path"].forEach(function (key) {
				if (nodeProperty(node, key) !== undefined) {
					keys.push(key);
				}
			});
		}
		var wanted = property ? [property].concat(keys) : keys;
		for (var i = 0; i < wanted.length; i++) {
			var key = wanted[i];
			var value = nodeProperty(node, key);
			if (typeof value === "string" && value !== "") {
				return {
					property: key,
					path: value
				};
			}
		}
		return null;
	}

	function nodeLocationFromPointer(root, pointer) {
		var text = String(pointer || "");
		if (!text) {
			return null;
		}
		var node = valueAt(root, parseMutationPath(text));
		if (!node || typeof node !== "object" || !blockName(node)) {
			raise("INVALID_NODE_POINTER", "No Flow node found at path: " + text);
		}
		return {
			node: node,
			parts: parseMutationPath(text)
		};
	}

	function nodeOutputSchemaRequest(request, blocks) {
		request = request || {};
		var action = String(request.action || "read").toLowerCase();
		if (request.adopt === true) {
			action = "adopt";
		}
		if (request.remove === true || request.reset === true || request["delete"] === true) {
			action = "remove";
		}
		var definition = request.definition !== undefined && request.definition !== null
			? canonicalFlowDefinition(normalizeTree(request.definition))
			: parseSource(sourceForFlowRequest(request, blocks));
		var expanded = expandFlowDefinition(blocks, definition);
		var nodeId = request.nodeId || request.node || request.id || "";
		var nodePointer = request.nodePointer || request.nodePath || request.pointer || "";
		var location = nodePointer
			? nodeLocationFromPointer(expanded, nodePointer)
			: locateSingleNode(expanded, blocks, nodeId, "nodeId");
		var node = location.node;
		var catalog = blockCatalog(blocks[blockName(node)]);
		var analysis = analyzeFlowDefinition(blocks, definition, request);
		var byId = analysisByNodeId(analysis);
		var effectiveNodeId = nodeId || nodePath(node);
		var nodeInfo = byId[String(effectiveNodeId)] || null;
		var property = String(request.property || request.output || "");
		// This API addresses output schema roles, not business inputs.
		if (property === "out") property = "$$out";
		var output = nodePointer
			? firstNodeOutputFromNode(node, catalog, property)
			: firstNodeOutput(nodeInfo, property);
		output = output || firstNodeOutput(nodeInfo, property) || firstNodeOutputFromNode(node, catalog, property);
		if (!property) {
			property = output && output.property || "out";
		}
		var outputPath = String(request.path || request.outPath || request.scope || output && output.path || "");
		if ((action === "adopt" || action === "remove" || action === "reset") && !outputPath) {
			raise("NODE_OUTPUT_PATH_UNKNOWN", "The node output path could not be inferred.",
				null, "Pass path/outPath or select a node property that writes to a scope path.");
		}
		var schemaProperty = property === "$$out" ? "out" : property;
		var declaredSchema = declaredPropertyOutputSchema(catalog, schemaProperty);
		var staticSchema = outputPath ? schemaForAnalysisPath(analysis, outputPath) : null;
		var learnedSchema = readOutputSchema(request, definition, node, schemaProperty, outputPath);
		var selected = selectedSchemaSource(request, declaredSchema, staticSchema, learnedSchema, { preferDeclared: false });
		if (action === "adopt") {
			var adoptedSchema = request.schema !== undefined && request.schema !== null
				? normalizeTree(request.schema)
				: selected.schema;
			if (schemaQuality(adoptedSchema) === 0) {
				raise("NODE_OUTPUT_SCHEMA_EMPTY", "No usable node output schema is available to adopt.",
					null, "Run the Flow first, choose source:\"static\" or source:\"learned\", or pass schema:{...}.");
			}
			var written = writeOutputSchema(request, definition, node, schemaProperty, outputPath, objectSchema(adoptedSchema));
			return {
				ok: true,
				action: "adopt",
				source: request.schema !== undefined && request.schema !== null ? "schema" : selected.source,
				schema: objectSchema(adoptedSchema),
				target: {
					nodeId: String(effectiveNodeId),
					nodePointer: nodePointer || pointerPath(location.parts || []),
					block: blockName(node),
					property: property,
					path: outputPath
				},
				written: {
					ok: written.ok !== false,
					file: written.file
				}
			};
		}
		if (action === "remove" || action === "reset") {
			var removed = deleteOutputSchema(request, definition, node, schemaProperty, outputPath);
			return {
				ok: true,
				action: action === "reset" ? "reset" : "remove",
				deleted: removed.deleted === true,
				target: {
					nodeId: String(effectiveNodeId),
					nodePointer: nodePointer || pointerPath(location.parts || []),
					block: blockName(node),
					property: property,
					path: outputPath
				},
				file: removed.file
			};
		}
		if (action !== "read" && action !== "") {
			raise("NODE_OUTPUT_SCHEMA_ACTION", "Unsupported node output schema action: " + action,
				null, "Use read, adopt, remove or reset.");
		}
		var warnings = [];
		addOutputSchemaWarnings(warnings, selected.source, selected.schema, {
			declared: declaredSchema,
			static: staticSchema,
			learned: learnedSchema
		});
		if (!outputPath) {
			warnings.push({
				code: "NODE_OUTPUT_PATH_UNKNOWN",
				message: "The node output path could not be inferred.",
				hint: "Pass path/outPath or select a node property that writes to a scope path."
			});
		}
		var out = {
			ok: true,
			source: selected.source,
			schema: objectSchema(selected.schema),
			target: {
				nodeId: String(effectiveNodeId),
				nodePointer: nodePointer || pointerPath(location.parts || []),
				block: blockName(node),
				property: property,
				path: outputPath
			},
			warnings: warnings
		};
		if (fullSchemaDetail(request)) {
			out.sources = {
				declared: schemaDetails(declaredSchema),
				static: schemaDetails(staticSchema),
				learned: schemaDetails(learnedSchema),
				effective: schemaDetails(selected.schema)
			};
			out.analysis = nodeInfo && (!nodePointer || firstNodeOutput(nodeInfo, property) && firstNodeOutput(nodeInfo, property).path === outputPath)
				? nodeInfo
				: {
					id: nodePath(node),
					block: blockName(node),
					outputs: output ? [output] : []
				};
		}
		return out;
	}


		return {
			embeddedFlowSvelteDocument: function (sourcePath, source) {
				var root = flowSvelteLiteComponentRoot(sourcePath, source);
				return { root: root, diagnostics: root ? mergeFrontendDiagnostics(
					flowSvelteLiteBindingDiagnostics(root, source), flowSvelteCallContractDiagnostics(root, {})) : [] };
			},
			slotDefinitions: slotDefinitions,
			activeSlots: activeSlots,
			toYamlSource: toYamlSource,
			describeTreeRequest: describeTreeRequest,
			authoringTreeBaseFromEngineTree: authoringTreeBaseFromEngineTree,
			authoringTreeBaseRequest: authoringTreeBaseRequest,
			projectAuthoringTreeResponse: projectAuthoringTreeResponse,
			authoringTreeRequest: authoringTreeRequest,
			authoringSourceTreeRequest: authoringSourceTreeRequest,
			authoringContractRequest: authoringContractRequest,
			authoringPaletteTreeRequest: authoringPaletteTreeRequest,
			authoringPaletteFromTreeRequest: authoringPaletteFromTreeRequest,
			authoringPaletteRequest: authoringPaletteRequest,
			authoringActionMutationFromTreeRequest: authoringActionMutationFromTreeRequest,
			authoringTransferMutationFromTreeRequest: authoringTransferMutationFromTreeRequest,
			stepSiblingMutation: stepSiblingMutation,
			entityFieldPlaces: entityFieldPlaces,
			objectUsages: objectUsages,
			entityFieldAdditions: entityFieldAdditions,
			authoringMoveFromTreeRequest: authoringMoveFromTreeRequest,
			authoringInsertTargetFromTreeRequest: authoringInsertTargetFromTreeRequest,
			frontendPrivateCallDiagnostics: frontendPrivateCallDiagnostics,
			frontendPrivateCalls: frontendPrivateCalls,
			flowSvelteCallContractDiagnostics: flowSvelteCallContractDiagnostics,
			authoringReplaceSelectionTargetFromTreeRequest: authoringReplaceSelectionTargetFromTreeRequest,
			authoringProposedSubtreeFromTreeRequest: authoringProposedSubtreeFromTreeRequest,
			authoringMutateRequest: authoringMutateRequest,
			searchFlowRequest: searchFlowRequest,
			stepText: searchNodeSummary,
			applyMutationRequest: applyMutationRequest,
			outputSchemaRequest: outputSchemaRequest,
			nodeOutputSchemaRequest: nodeOutputSchemaRequest,
			searchNeedle: searchNeedle,
			searchMatches: searchMatches,
			searchSnippet: searchSnippet,
			descriptorItem: descriptorItem,
			childSlotNamesForMutation: childSlotNamesForMutation
		};
	}

	return {
		embeddedFlowSvelteDocument: function (sourcePath, source, env) {
			return create(env || { normalizeTree: function (value) { return value; } })
				.embeddedFlowSvelteDocument(sourcePath, source);
		},
		slotDefinitions: function (catalog) {
			return slotDefinitions(catalog);
		},
		activeSlots: function (node, catalog) {
			return activeSlots(node, catalog);
		},
		toYamlSource: function (value, env) {
			return create(env).toYamlSource(value);
		},
		describeTreeRequest: function (request, blocks, env) {
			return create(env).describeTreeRequest(request, blocks);
		},
		authoringTreeBaseFromEngineTree: function (request, tree, env) {
			return create(env).authoringTreeBaseFromEngineTree(request, tree, true);
		},
		authoringTreeBaseRequest: function (request, blocks, env) {
			return create(env).authoringTreeBaseRequest(request, blocks);
		},
		projectAuthoringTreeResponse: function (base, request, env) {
			return create(env).projectAuthoringTreeResponse(base, request);
		},
		authoringTreeRequest: function (request, blocks, env) {
			return create(env).authoringTreeRequest(request, blocks);
		},
		authoringSourceTreeRequest: function (request, env) {
			return create(env).authoringSourceTreeRequest(request);
		},
		authoringContractRequest: function (request, blocks, env) {
			return create(env).authoringContractRequest(request, blocks);
		},
		authoringPaletteTreeRequest: function (request, env) {
			return create(env).authoringPaletteTreeRequest(request);
		},
		authoringPaletteFromTreeRequest: function (request, blocks, tree, env) {
			return create(env).authoringPaletteFromTreeRequest(request, blocks, tree);
		},
		authoringPaletteRequest: function (request, blocks, env) {
			return create(env).authoringPaletteRequest(request, blocks);
		},
		authoringActionMutationFromTreeRequest: function (request, blocks, tree, env) {
			return create(env).authoringActionMutationFromTreeRequest(request, blocks, tree);
		},
		authoringMutateRequest: function (request, blocks, env) {
			return create(env).authoringMutateRequest(request, blocks);
		},
		authoringTransferMutationFromTreeRequest: function (request, blocks, tree, env) {
			return create(env).authoringTransferMutationFromTreeRequest(request, blocks, tree);
		},
		entityFieldAdditions: function (request, env) {
			return create(env).entityFieldAdditions(request);
		},
		entityFieldPlaces: function (request, env) {
			return create(env).entityFieldPlaces(request);
		},
		objectUsages: function (request, env) {
			return create(env).objectUsages(request);
		},
		stepSiblingMutation: function (request, blocks, from, up, env) {
			return create(env).stepSiblingMutation(request, blocks, from, up);
		},
		authoringMoveFromTreeRequest: function (request, tree, env) {
			return create(env).authoringMoveFromTreeRequest(request, tree);
		},
		authoringInsertTargetFromTreeRequest: function (request, tree, env) {
			return create(env).authoringInsertTargetFromTreeRequest(request, tree);
		},
		authoringReplaceSelectionTargetFromTreeRequest: function (request, tree, env) {
			return create(env).authoringReplaceSelectionTargetFromTreeRequest(request, tree);
		},
		authoringProposedSubtreeFromTreeRequest: function (request, tree, env) {
			return create(env).authoringProposedSubtreeFromTreeRequest(request, tree);
		},
		// the text of a step, as the tree shows it
		stepText: function (node, blocks, env) {
			return create(env).stepText(node, blocks);
		},
		searchFlowRequest: function (request, blocks, env) {
			return create(env).searchFlowRequest(request, blocks);
		},
		applyMutationRequest: function (request, blocks, env) {
			return create(env).applyMutationRequest(request, blocks);
		},
		outputSchemaRequest: function (request, blocks, env) {
			return create(env).outputSchemaRequest(request, blocks);
		},
		nodeOutputSchemaRequest: function (request, blocks, env) {
			return create(env).nodeOutputSchemaRequest(request, blocks);
		},
		searchNeedle: function (request, env) {
			return create(env).searchNeedle(request);
		},
		searchMatches: function (text, needle, env) {
			return create(env).searchMatches(text, needle);
		},
		descriptorItem: function (descriptor, target, detail, env) {
			return create(env || { normalizeTree: function (value) { return value; } })
				.descriptorItem(descriptor, target, detail);
		},
		searchSnippet: function (text, needle, env) {
			return create(env).searchSnippet(text, needle);
		},
		frontendPrivateCallDiagnostics: function (calls, request, sourcePath, env) {
			return create(env).frontendPrivateCallDiagnostics(calls, request, sourcePath, {});
		},
		frontendPrivateCalls: function (request, settings, env) {
			return create(env).frontendPrivateCalls(request, settings);
		},
		callTargetKey: callTargetKey,
		frontendCallContractDiagnostics: function (root, request, env) {
			return create(env).flowSvelteCallContractDiagnostics(root, request);
		},
		childSlotNamesForMutation: function (blocks, node, env) {
			return childSlotNames(blocks, node, env.blockName, env.blockCatalog);
		}
	};
}())
